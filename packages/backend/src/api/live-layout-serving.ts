import {mayLoadEditor} from './frontend-editor.js';
import {approvedLists,offlineSite,readApprovedLists,permittedList,offlineRows,offlineDelta} from './offline-list-policy.js';
import {measureWait,servingObserver,type LiveServingSample} from './live-serving-work.js';
import {savedFormChoices,requestFormChoices,recordFormChoices} from './form-view-choices.js';
import {routeBindings} from './published-route-bindings.js';
import {compileDisplaySurfacePlan,displayPlanInterpolations} from '@frontbase/edge-core/localization';
import type {DbRunner} from '@frontbase/edge-infra';
import {HYDRATE_VERSION,renderOfflineInquiry,renderResolvedPageDocument,audienceConditionUser,type PageLayoutData} from '@frontbase/edge-core';
import type {VerifiedMenuAudience} from '@frontbase/edge-core/menus';
import {LIVE_LAYOUT_ACTIVE,LiveLayoutPublicationStore,liveDisplayPlan} from './live-layout-publication.js';
import type {LiveLayoutIndex,LoadLiveLayout,LiveLayoutPointer} from './live-layout-publication.js';
import {liveLayoutReader,requestLiveLayoutHost,type LiveLayoutHost} from './live-layout-reader.js';
import {resolveLiveLayoutPage,LivePageRequestError} from './live-layout-runtime.js';
import {liveListRequestSchema,type PublishedLiveQuery,type LiveListRequest} from './publication-list-source.js';
import {applyBlockVersion,selectBlockVersion} from '@frontbase/edge-core/block-versions';
import {contextReader,evaluateCondition} from '@frontbase/edge-core/conditions';
import {templatePolicyPresentation,localizedPolicyRecord} from './template-policy-runtime.js';
import {resolveAppMenuLayout} from './menus-runtime.js';
import {configuredTranslationStorage} from './translation-storage.js';
import {localizeLiveLayout,requestTranslationReader,type LiveDisplayField} from './live-translation.js';
import {captureMenuFields} from './translation-homepage.js';
import {addHomepageLanguageLinks} from './translation-homepage-serving.js';
import {projectFrontendCopy} from './frontend-copy.js';
import {reportReadFailure} from './read-failure.js';
import {liveLayoutSitemap} from './live-layout-sitemap.js';
import {liveAlternates,resolveLiveDocumentSeo} from './live-document-seo.js';
import {livePageSettings} from './live-page-settings.js';
import {siteMedia,projectBrand} from './site-media.js';
import {readProjectSettings} from './assets.js';
import {BOOKING_PALETTE_KEY} from './booking-site-palette.js';
import {directorySources,type BookingPalette} from '@frontbase/edge-core/directory/configuration';

const identity = (value:unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : null;
import {publicationHash} from './publication-hash.js';
import {trackLayout,type TrafficOptions,type PageInfo} from './visitor-traffic.js';
// Per immutable owner revision, retain digests and setting names only.
const settingsHints=new WeakMap<LiveLayoutIndex,Map<string,string[]>>();
export interface LiveLayoutServingOptions{
    traffic?: TrafficOptions;
    /** Optional server-side observer. Receives successful public documents only. */
    observeServing?:(sample:LiveServingSample)=>void;
    hideBranding?: () => Promise<boolean>;
    offlineLists?:string;
    host:LiveLayoutHost;liveQuery:PublishedLiveQuery;swBundle?:string;frontendEditing?:boolean;
    /** Supplied only by the authenticated private preview route, never visitor input. */
    prepared?:{pointer:LiveLayoutPointer;layout:LiveLayoutIndex;loadLayout?:LoadLiveLayout};
    previewPalette?:BookingPalette;
    inquiry?: import('./inquiries.js').PublishedInquiryIssuer;
    /** Private Builder projection. The live route must belong to this page. */
    previewDraft?:{pageId:string;layout:PageLayoutData};
    /** Checked against the current record behind the preview URL. */
    previewSeoIdentity?:string;
    /** Internal discovery lookup. Uses the same localized rules without rendering the document. */
    indexingOnly?:boolean;
    /** Server-internal projection of indexable, anonymous metadata only. */
    discoveryOnly?:boolean;
    auditMetadata?:boolean;
    /** Only the authenticated inline layout draft needs unbound sample values. */
    bindingEditor?:boolean;
    resolveAudience?(owner:string,request:Request):Promise<VerifiedMenuAudience>;
}
export interface LiveLayoutSurface{layout:PageLayoutData;pageId:string;locale:string;sourceLocale:string;version:string;lists?:Record<string,{count:number}>;
    authored?:PageLayoutData;
    detailColumns?:import('@frontbase/edge-core').DetailBindingColumns;
    detailRole?:import('@frontbase/edge-core').DetailBindingRole;detailValues?:Record<string,unknown>}
export async function resolveLiveLayoutSurface(db:DbRunner,owner:string,request:Request,options:LiveLayoutServingOptions):Promise<LiveLayoutSurface|null>{
    let surface:LiveLayoutSurface|undefined;
    const response=await serveLiveLayout(db,owner,request,options,value=>{surface=value;return new Response(null,{status:204});});
    if(!response)return null;
    if(!surface)throw Error('live_page_unavailable');
    return surface;
}

/** null means no live layout has been published. Once selected, failures are terminal:
 * callers must not fall back to a historical capture or pre-rendered record HTML. */
// The live renderer also owns ordinary, static publication pages. Be conservative:
// only a positive list of inert content can produce an offline representation.
function offlineArticle(layout: PageLayoutData, url?: URL, inquiry?: (id:string, value:unknown)=>boolean) {
    // Presentation adds public site metadata to otherwise empty authored roots.
    const root=layout.root ?? {};
    if (Object.keys(root).length) {
        if (!url || Object.keys(root).some(key=>key!=='publicationRecordContext' && key!=='siteNavigationOrigin')) return false;
        const metadata=root as {siteNavigationOrigin?:unknown;publicationRecordContext?:Record<string,unknown>};
        const context=metadata.publicationRecordContext;
        if (metadata.siteNavigationOrigin!==url.origin || !context || context.path!==url.pathname ||
            typeof context.locale!=='string' || typeof context.siteName!=='string' ||
            !context.settings || typeof context.settings!=='object' || Object.keys(context.settings).length ||
            Object.keys(context).some(key=>!['path','locale','siteName','settings'].includes(key))) return false;
    }
    const blocks = (nodes: PageLayoutData['content']): boolean => nodes.every(node => {
        if (Object.keys(node).some(k=>!['id','type','props','styles','children'].includes(k))) return false;
        if (node.type==='Form') return !!inquiry && !node.children?.length &&
            Object.keys(node.props??{}).every(key=>key==='publicFormDraft') && inquiry(node.id,node.props?.publicFormDraft);
        if (!['Heading','Text','Paragraph','Section','Container','Columns','Column','Divider','Spacer'].includes(node.type)) return false;
        if (Object.entries(node.props ?? {}).some(([key,value])=>
            !['text','level','tag','align'].includes(key) || !['number','string'].includes(typeof value) ||
            (typeof value==='string' && /[<>{}]/.test(value)))) return false;
        return !node.children || blocks(node.children);
    });
    return layout.content.length>0 &&
        !Object.keys(layout).some(key=>!['root','content'].includes(key)) && blocks(layout.content);
}

// Only identical, literal, public editors can cross the snapshot boundary.
function offlineInquiryPage(authored:PageLayoutData, layout:PageLayoutData, url:URL, locale:string) {
    function project(source:PageLayoutData, presentation?:URL) {
        let editor:string|undefined;
        const allowed=offlineArticle(source,presentation,(id,value)=>{
            if (editor) return false;
            editor=renderOfflineInquiry(id,value,locale);
            return !!editor;
        });
        return allowed ? editor : undefined;
    }
    const editor=project(authored);
    if (!editor || editor!==project(layout,url)) return;
    const ar=locale.startsWith('ar');
    return `<!doctype html><html lang="${ar?'ar':'en'}" dir="${ar?'rtl':'ltr'}"><head>
        <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${ar?'مسودة الاستفسار':'Inquiry draft'}</title>
        <style>body{font:1rem/1.5 system-ui;max-width:38rem;margin:2rem auto;padding-inline:1rem;color-scheme:light dark}
        label{display:block;margin-block:1rem .25rem}input,textarea,select,button{font:inherit;min-height:3rem}
        input,textarea,select{box-sizing:border-box;width:100%;padding:.5rem}fieldset{margin:1rem 0;min-width:0}button{cursor:pointer}</style>
        </head><body><main>${editor}</main><script type="module" src="/static/react/hydrate.js?v=${HYDRATE_VERSION}"></script></body></html>`;
}

export async function renderLiveLayoutPublication(db:DbRunner,owner:string,request:Request,options:LiveLayoutServingOptions):Promise<Response|null>{
    if(options.traffic && !options.prepared && !options.previewDraft && !options.bindingEditor && !options.indexingOnly){
        const pointer:{key:string;value?:string|null}={key:LIVE_LAYOUT_ACTIVE};
        return trackLayout(db,owner,request,{...options.traffic,
            checkTarget:r=>serveLiveLayout(db,owner,r,{...options,traffic:undefined,discoveryOnly:true})},
            info=>serveLiveLayout(db,owner,request,options,undefined,info,pointer.value),pointer);
    }
    return serveLiveLayout(db,owner,request,options);
}
async function serveLiveLayout(db:DbRunner,owner:string,request:Request,options:LiveLayoutServingOptions,surface?:(value:LiveLayoutSurface)=>Response, visit?:PageInfo,pointer?:string|null):Promise<Response|null>{
    const start=Date.now();
    const observer=options.observeServing&&servingObserver(options.host.externalFetch,options.observeServing);
    const work=observer?.work;
    const host=requestLiveLayoutHost(options.host);
    if(observer)host.externalFetch=observer.externalFetch;
    const headers=new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    let close:(()=>void|Promise<void>)|undefined;
    try{
        const active=options.prepared??await new LiveLayoutPublicationStore(db,owner).activeForServing(pointer);if(!active)return null;
        if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers});
        headers.set('X-Frontbase-Data','live');headers.set('X-Site-Version',active.pointer.hash);
        const publication=active.layout,url=new URL(request.url),sourceLocale=publication.configuration.site.locale;
        const checkpoint=request.headers.get('X-Frontbase-Checkpoint')
        if(checkpoint!==null&&(request.headers.get('X-Frontbase-Offline')!=='records-v1'||
            checkpoint.length>1536||!request.headers.has('X-Frontbase-List')))return new Response(null,{status:400,headers})
        const offlineEligible=!!options.offlineLists && request.method==='GET' && !options.prepared && !options.previewDraft &&
            !options.bindingEditor && !options.previewPalette && !options.indexingOnly && !options.previewSeoIdentity &&
            !['Cookie','Authorization','X-Project-Id','Range','X-Preview-Token'].some(h=>request.headers.has(h));
        // Establish the deployment before a reconnecting browser sends any saved IDs.
        // This probe grants no access to rows. The list handler still checks all permissions.
        if(request.headers.get('X-Frontbase-Offline')==='records-scope-v1'){
            const config=offlineEligible&&!request.headers.has('X-Frontbase-List')&&approvedLists(options.offlineLists,url);
            if(!config)return new Response(null,{status:403,headers});
            headers.set('X-Frontbase-Offline-Site',await offlineSite(owner,url.origin,config.deployment));
            return new Response(null,{status:204,headers});
        }
        const prefix=url.pathname.split('/')[1]??'';
        const locale=publication.locales.includes(prefix)&&prefix!==sourceLocale?prefix:sourceLocale;
        const sourceUrl=new URL(url);if(locale!==sourceLocale)sourceUrl.pathname=url.pathname.slice(prefix.length+1)||'/';
        const sourceRequest=new Request(sourceUrl,{method:request.method,headers:request.headers});
        let list:LiveListRequest|undefined;
        const listHeader=request.headers.get('X-Frontbase-List');
        if(listHeader){try{if(listHeader.length>8192)throw Error();list=liveListRequestSchema.parse(JSON.parse(decodeURIComponent(listHeader)));}catch{throw new LivePageRequestError('invalid_list_request');}}
        const documentRequest=request.method==='GET' && !url.search && !options.prepared && !options.previewDraft &&
            !options.bindingEditor && !options.indexingOnly && !options.discoveryOnly && !options.previewPalette &&
            !options.previewSeoIdentity && !surface &&
            !['Cookie','Authorization','X-Frontbase-List','X-Project-Id','Range','X-Preview-Token','X-Frontbase-Offline'].some(h=>request.headers.has(h));
        const baseKeys=['project','frontend_copy:active:v1'];
        const setup=Date.now();
        const digest=documentRequest && (visit||observer) && url.pathname.length<=512 && Object.isFrozen(publication)
            ? await publicationHash([owner,locale,url.pathname]) : undefined;
        const prior=digest && settingsHints.get(publication)?.get(digest);
        const policyKeys=prior||baseKeys;
        const [reader,audience]=await Promise.all([
            liveLayoutReader(host,owner,publication,options.liveQuery,options.previewDraft?.layout,locale===sourceLocale?undefined:{db,locale,pageKeys:documentRequest?policyKeys:undefined},work),
            options.resolveAudience?.(owner,request)??Promise.resolve<VerifiedMenuAudience>({authenticated:false}),
        ]);
        close=reader.close;
        const lookup=Date.now();
        let storageRead:ReturnType<typeof configuredTranslationStorage>|undefined;
        if(locale!==sourceLocale)reader.titleMatches=async (collection,q,match)=>
            (await (storageRead??=configuredTranslationStorage(host,reader.translationSettings??db,owner))).titleMatches(collection,locale,sourceLocale,q,match);
        if(!options.indexingOnly){
            const sitemap=await liveLayoutSitemap(publication,reader,owner,request,active.loadLayout,async path=>{
                const probe=await serveLiveLayout(db,owner,new Request(new URL(path,url.origin)),{
                    host,liveQuery:options.liveQuery,prepared:active,indexingOnly:true});
                if(!probe||probe.status===404||probe.status===301)return false;
                if(!probe.ok)throw Error('discovery_policy_unavailable');
                return probe.headers.get('X-Robots-Tag')==='index, follow';
            });
            if(sitemap)return sitemap;
        }
        const routes=routeBindings(publication);
        const redirect=routes?routes.redirects.get(sourceUrl.pathname):publication.redirects.find(item=>item.from===sourceUrl.pathname)?.to;
        if(redirect){
            const target=new URL(redirect,sourceUrl);
            const exists=await resolveLiveLayoutPage(publication,active.pointer.hash,owner,db,new Request(target),reader,locale,audienceConditionUser(audience),undefined,active.loadLayout);
            if(!exists)return new Response('Not found',{status:404,headers});
            headers.set('Location',(locale===sourceLocale?'':'/'+locale)+redirect+url.search);
            return new Response(null,{status:301,headers});
        }
        // Always recheck hinted keys against the selected and projected layout.
        const keysFor=(layout:PageLayoutData)=>{
            const menuHash=(layout.root?.appMenus as {hash?:unknown}|undefined)?.hash;
            return [...baseKeys,...(locale!==sourceLocale&&!reader.translationSettings?['translation_storage:v1']:[]),
                ...(layout.root?.bookingForX?[BOOKING_PALETTE_KEY]:[]),
                ...(typeof menuHash==='string'&&/^[a-f0-9]{64}$/.test(menuHash)?['app_menus:publication:v1:'+menuHash]:[])];
        };
        const brandingCheck=options.hideBranding;
        const eagerBranding=brandingCheck && !surface && !options.indexingOnly && !list && !request.headers.has('X-Frontbase-Offline');
        let brandingRead:Promise<boolean>|undefined;
        const loadSettings=(keys:string[])=>{
            // Reuse only keys freshly read with this request's localization policy.
            const shared=documentRequest && reader.translationSettings;
            const extra=shared?keys.filter(key=>!policyKeys.includes(key)):keys;
            if(work&&extra.length)work.settingsBatches++;
            return Promise.all([
                extra.length?measureWait(work,'settings',livePageSettings(shared||db,owner,extra)):shared||db,
                eagerBranding ? (brandingRead??=brandingCheck()) : undefined,
            ]);
        };
        let pending:{keys:string[];result:ReturnType<typeof loadSettings>}|undefined;
        const load=active.loadLayout;
        const eager=load && !options.prepared && !options.previewDraft && !surface &&
            !options.indexingOnly && !list && !request.headers.has('X-Frontbase-Offline');
        const anonymous=documentRequest && !audience.authenticated && !audience.userId && !audience.contactType && !audience.permissionLevel;
        const publicTiming=(visit||observer) && anonymous;
        const hint=eager && publicTiming && digest;
        const matches=(a:string[],b:string[])=>a.length===b.length && a.every((key,i)=>key===b[i]);
        function startRead(keys:string[]){
            if(pending && matches(keys,pending.keys))return;
            pending={keys,result:loadSettings(keys)};
            // An unavailable or reclassified route can discard this read.
            void pending.result.catch(()=>{});
        }
        const predicted=hint && prior;
        if(predicted)startRead(predicted);
        const readLayout:LoadLiveLayout|undefined=eager ? async page=>{
            // Overlap storage with layout loading on matched public routes.
            if(anonymous && reader.translationSettings && !storageRead){
                storageRead=measureWait(work,'storage',configuredTranslationStorage(host,reader.translationSettings,owner));
                void storageRead.catch(()=>{});
            }
            const artifact=await load(page);
            startRead(keysFor(artifact.layout));
            return artifact;
        } : load;
        const resolved=await resolveLiveLayoutPage(publication,active.pointer.hash,owner,db,sourceRequest,reader,locale,audienceConditionUser(audience),list,readLayout,options.previewDraft);
        const presentation=Date.now();
        if(!resolved)return new Response(request.method==='HEAD'?null:'Not found',{status:404,headers});
        const template = { layout: resolved.authored };
        const displayPlan = options.previewDraft ? compileDisplaySurfacePlan(resolved.authored)
            : resolved.displayPlan ?? liveDisplayPlan(publication as Parameters<typeof liveDisplayPlan>[0], resolved.sourcePageId);
        const keys=keysFor(resolved.page.layout);
        const [settings,hidden]=await (pending && matches(keys,pending.keys)
            ? pending.result : loadSettings(keys));
        let layout=await resolveAppMenuLayout(settings,owner,resolved.page.layout,sourceUrl.pathname,audience,publication.configuration.site.name,resolved.sourcePageId,options.previewPalette);
        layout=(await projectFrontendCopy(settings,owner,resolved.sourcePageId,layout,locale,false,displayPlan)).layout;
        const translation=Date.now();
        let localizedFields:LiveDisplayField[]|undefined;
        let translationStorage:{scope:Awaited<ReturnType<typeof configuredTranslationStorage>>['scope'];
            persistence:ReturnType<typeof requestTranslationReader>}|undefined;
        const institutionFields=locale!==sourceLocale?directorySources(publication.configuration).institution.fieldMapping:undefined;
        const preferInstitutionTagline=!!institutionFields?.tagline&&institutionFields.tagline===institutionFields.summary;
        if(locale!==sourceLocale){
            const [storage,menuFields]=await Promise.all([
                storageRead??measureWait(work,'storage',configuredTranslationStorage(host,reader.translationSettings??settings,owner)),
                measureWait(work,'menu',captureMenuFields(settings,owner,template,layout)),
            ]);
            translationStorage={scope:storage.scope,persistence:anonymous
                ?requestTranslationReader(storage.persistence,storage.scope,locale,work):storage.persistence};
            layout=await localizeLiveLayout(layout,{scope:storage.scope,pageId:resolved.sourcePageId,sourceLocale,locale,reader:translationStorage.persistence,work,menuFields,plan:displayPlan,identityPlan:resolved.translationIds,preferInstitutionTagline,recordTranslation:reader.recordTranslation,resolvedFields:fields=>{localizedFields=fields;}});
        }
        const translated=Date.now();
        layout=addHomepageLanguageLinks(layout,sourceLocale,publication.locales.filter(code=>code!==sourceLocale),locale,sourceUrl.pathname+url.search,[publication.configuration.site.origin,url.origin]);
        if(surface){
            const detailRole=resolved.context.collection==='institutions'?'institution':resolved.context.collection==='programs'?'program':undefined;
            return surface({layout,pageId:resolved.sourcePageId,locale,sourceLocale,version:active.pointer.hash,lists:resolved.lists,
                ...(options.bindingEditor&&{authored:resolved.authored,detailColumns:reader.detailColumns,detailRole,
                    detailValues:detailRole?resolved.record.columns as Record<string,unknown>|undefined:undefined})});
        }
        const recordsRequest=request.headers.get('X-Frontbase-Offline')==='records-v1';
        const rules=offlineEligible && !audience.authenticated && !audience.userId && !audience.contactType && !audience.permissionLevel
            ? await readApprovedLists(db,owner,options.offlineLists,url) : undefined;
        if(recordsRequest && rules===null)return new Response(null,{status:503,headers});
        if(recordsRequest && (!rules || !list))return new Response(null,{status:403,headers});
        let result:{rows:unknown[];total:number}|undefined;
        let checkpointBinding:{dataSourceId:string;viewId:string;tableName:string}|undefined
        const offlineHints:NonNullable<ReturnType<typeof permittedList>>[]=[];
        if(list || rules){
            const read=contextReader({url:Object.fromEntries(sourceUrl.searchParams),user:audienceConditionUser(audience),page:resolved.context});
            const visit=(nodes:PageLayoutData['content'])=>{for(const node of nodes){
                if(node.visibilityCondition&&!evaluateCondition(node.visibilityCondition,read))continue;
                const version=selectBlockVersion(node,read),effective=applyBlockVersion(node,version);
                if(Array.isArray(effective.props?.initialRows)&&Number.isSafeInteger(effective.props.initialTotal)){
                    if(rules && ['Grid','DataTable','Repeater','Card'].includes(node.type)){
                        const grant=permittedList(rules,node.id,version,(effective.props.binding??effective.binding) as any,publication.configuration.browsing.pageSize);
                        if(grant && (!list || node.id===list.componentId && version===list.versionId)){
                            offlineHints.push(grant)
                            if(checkpoint!==null)checkpointBinding=(effective.props.binding??effective.binding) as typeof checkpointBinding
                        }
                    }
                    if(list && node.id===list.componentId && version===list.versionId)
                        result={rows:effective.props.initialRows,total:effective.props.initialTotal as number};
                }
                if(effective.children)visit(effective.children);
            }};visit(layout.content);
            for(const hint of offlineHints){
                const bytes=new TextEncoder().encode(JSON.stringify([owner,hint.revision]));
                hint.revision=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
            }
        }
        if(list){
            headers.set('Content-Type','application/json');headers.set('Content-Language',locale);
            if(recordsRequest){
                const data=result && offlineHints.length===1 && offlineRows(offlineHints[0]!,list,result.rows,result.total);
                if(!data)return new Response(null,{status:403,headers});
                let payload=data
                if(checkpoint!==null){
                    if(!checkpointBinding)return new Response(null,{status:403,headers})
                    const {dataSourceId,viewId,tableName}=checkpointBinding
                    let scope=reader.offlineViewScope?.(dataSourceId,viewId)
                    if(!scope){
                        // Non-directory views have no prepared directory scope.
                        const store=host.syncFor(owner)
                        const view=await store.getView?.(viewId)
                        if(!view||view.datasource_id!==dataSourceId||view.target_table!==tableName)
                            return new Response(null,{status:403,headers})
                        scope=[view.updated_at,view.source_schema,view.target_table,view.filters,view.binding_columns]
                    }
                    const delta=await offlineDelta(data,list,active.pointer.hash,locale,scope,checkpoint)
                    if(!delta)return new Response(null,{status:409,headers})
                    if(!delta.records.length&&delta.total===list.pageSize){
                        // Every requested ID was reauthorized and has the same revision.
                        headers.set('X-Frontbase-Offline','records-v1')
                        headers.set('X-Frontbase-Checkpoint',delta.checkpoint.scope)
                        return new Response(null,{status:204,headers})
                    }
                    payload=delta
                }
                headers.set('X-Frontbase-Offline','records-v1');
                return Response.json({...payload,locale,publication:active.pointer.hash},{headers});
            }
            return new Response(JSON.stringify(result??{error:'list_not_available'}),{status:result?200:404,headers});
        }
        const localizedRecord=locale===sourceLocale||resolved.context.recordId===undefined?resolved.record:localizedPolicyRecord(layout,resolved.record,resolved.context,localizedFields);
        if(locale!==sourceLocale&&preferInstitutionTagline&&resolved.context.collection==='institutions'&&localizedRecord.tagline!==resolved.record.tagline){
            localizedRecord.summary=localizedRecord.tagline;
        }
        const recordIdentity=resolved.context.recordId===undefined?'':resolved.context.collection+':'+resolved.context.recordId;
        const policy=templatePolicyPresentation(layout,localizedRecord,recordIdentity,locale,resolved.context,true,resolved.policyPlan);
        const robots=url.search||policy.values.indexing==='noindex'?'noindex, follow':'index, follow';
        if(options.indexingOnly){
            headers.set('X-Robots-Tag',robots);
            return new Response(null,{status:200,headers});
        }
        const media=siteMedia(owner);
        const seo=resolveLiveDocumentSeo(policy.values,policy.record,resolved.page,resolved.document.canonicalUrl!,locale,publication.configuration.discovery?.socialImage??media.socialImage,resolved.context.collection,publication.configuration.site.name);
        if(options.discoveryOnly){
            if(robots!=='index, follow'||options.previewDraft||options.prepared||options.bindingEditor||surface||
                audience.authenticated||audience.userId||audience.contactType||audience.permissionLevel||
                request.headers.has('Authorization')||request.headers.has('Cookie')||
                !seo.canonical.startsWith('https://'))return new Response(null,{status:404,headers});
            const metadata={canonical:seo.canonical,locale,title:seo.title,description:seo.description};
            if(!options.auditMetadata)return Response.json(metadata,{headers});
            const alternatives=liveAlternates(policy.policy,recordIdentity,publication.locales,sourceLocale,
                sourceUrl.pathname,publication.configuration.site.origin,resolved.policyPlan.indexing);
            return Response.json({...metadata,image:!!seo.image,structured:!!seo.structuredData,
                alternates:alternatives?.map(a=>a.language)??[],multilingual:publication.locales.length>1},{headers});
        }
        if(options.previewSeoIdentity!==undefined){
            if(!options.previewDraft||recordIdentity!==options.previewSeoIdentity||resolved.sourcePageId!==options.previewDraft.pageId)
                return new Response(null,{status:404,headers});
            return Response.json(seo,{headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
        }
        resolved.page={...resolved.page,title:seo.title,description:seo.description};
        resolved.document.structuredData=seo.structuredData;
        if(robots==='index, follow')resolved.document.alternates=liveAlternates(policy.policy,recordIdentity,
            publication.locales,sourceLocale,sourceUrl.pathname,publication.configuration.site.origin,resolved.policyPlan.indexing);
        resolved.document.robots=robots;
        if(resolved.document.openGraph)resolved.document.openGraph={...resolved.document.openGraph,title:seo.socialTitle,
            description:seo.socialDescription,image:seo.image||undefined,imageAlt:seo.imageAlt};
        const page = { ...resolved.page, layout };
        const manifest = { version: active.pointer.hash, pages: {}, queries: {} };
        const branding=projectBrand(owner,await readProjectSettings(settings,owner),resolved.document.canonicalUrl!);
        const offlineHeader=request.headers.get('X-Frontbase-Offline');
        const anonymousPage=request.method==='GET' && !url.search && !options.prepared && !options.previewDraft &&
            !options.bindingEditor && !options.previewPalette && !options.indexingOnly && !options.previewSeoIdentity &&
            !audience.authenticated && !audience.userId && !audience.contactType && !audience.permissionLevel &&
            !['Cookie','Authorization','X-Frontbase-List','X-Project-Id','Range','X-Preview-Token'].some(h=>request.headers.has(h)) &&
            (offlineHeader===null || offlineHeader==='snapshot-v1') &&
            publication.staticPages.some(p=>p.pageId===resolved.sourcePageId && p.originalPath===sourceUrl.pathname);
        const anonymousArticle=anonymousPage && offlineArticle(resolved.authored) && offlineArticle(layout,sourceUrl);
        if (anonymousPage && !anonymousArticle && options.inquiry) {
            const editor = offlineInquiryPage(resolved.authored,layout,sourceUrl,locale);
            if (editor) {
                headers.set('X-Frontbase-Published-Page','public');
                if (offlineHeader==='snapshot-v1') {
                    // Return before ticket issuance or ordinary layout rendering.
                    headers.set('Content-Type','text/html; charset=UTF-8');
                    headers.set('X-Frontbase-Offline','public-v1');
                    headers.set('X-Robots-Tag','noindex, nofollow');
                    headers.set('Content-Security-Policy',"form-action 'none'; base-uri 'none'");
                    headers.set('Vary','X-Frontbase-Offline, Cookie, Authorization');
                    headers.set('Cache-Control','no-cache, must-revalidate');
                    return new Response(editor,{headers});
                }
            }
        }
        const snapshot=anonymousArticle && offlineHeader==='snapshot-v1';
        const document={...resolved.document,frontendEditing:!!options.frontendEditing && !snapshot && mayLoadEditor(request),logoUrl:branding.logoUrl,heroBanner:media.banner,faviconUrl:branding.faviconUrl??'/static/icon.png'};
        const optionLists=new Map<string,Promise<{value:string;label:string}[]>>();
        let formRecord:Record<string,unknown>|undefined;
        function readFormRecord(){
            const parent=resolved!.relatedInstitution;
            if(formRecord || !parent)return formRecord??policy.record;
            const institution=locale!==sourceLocale?localizedPolicyRecord(layout,parent,{
                collection:'institutions',recordId:resolved!.context.parentId,
            },localizedFields):parent;
            return formRecord={...policy.record,institutionName:institution.title??policy.record.institutionName,
                country:institution.country??policy.record.country};
        }
        async function loadChoices(id:string){
            const rows=await resolved!.readChoices(id);
            const collection=resolved!.choiceCollection(id);
            if (!collection) return rows;
            return localizeOptions(id, rows, 'frontbase:publication', collection, 'id', 'title', row=>row.recordKey);
        }
        async function localizeOptions<T extends {value:string;label:string}>(id:string, rows:readonly T[], connectionId:string,
            collection:string, keyColumn:string, labelColumn:string, getKey:(row:T)=>string|number) {
            if(!translationStorage || locale===sourceLocale || !rows.length)return [...rows];
            const labels=rows.map(row=>({...row}));
            for(let start=0;start<rows.length;start+=500){
                const batch=rows.slice(start,start+500);
                const fields:LiveDisplayField[]=batch.map((r,i)=>({blockId:id,path:['option',String(i)],text:r.label,label:'Title',fieldKey:labelColumn,
                    record:{connectionId,collection,key:[{column:keyColumn,value:getKey(r)}]}}));
                await localizeLiveLayout({root:{},content:[]},{scope:translationStorage.scope,sourceLocale,locale,pageId:resolved!.sourcePageId,
                    reader:translationStorage.persistence,menuFields:fields,fieldsOnly:true,resolvedFields:translated=>{
                        for(const [i,field] of translated.entries())labels[start+i]!.label=field.text;
                    }});
            }
            return labels;
        }
        type ChoiceSource=Parameters<typeof savedFormChoices>[2];
        const translateChoices=(source:ChoiceSource,rows:Awaited<ReturnType<typeof savedFormChoices>>)=>
            localizeOptions(source.viewId,rows,source.datasourceId,source.table,source.valueColumn,source.labelColumn,row=>row.recordKey);
        const readSavedChoices=anonymous?requestFormChoices(host,owner,translateChoices,work):
            async(source:ChoiceSource)=>translateChoices(source,await savedFormChoices(host,owner,source));
        // Form preparation is nested inside render. Measure the union of its
        // intervals, so concurrent forms never count the same elapsed time twice.
        let forms=0,formStart=0,inFlight=0;
        const render=Date.now();
        const html = await renderResolvedPageDocument(page, request, {
            manifest, environment: 'edge', document, swBundle: options.swBundle, hideBranding: hidden===undefined?brandingCheck:async()=>hidden,
            interpolations: displayPlanInterpolations(displayPlan),
            renderPlan: resolved.renderPlan,
            formRecord:readFormRecord,
            lists: resolved.lists,
            issueInquiry: options.inquiry || options.prepared || options.previewDraft
                ? async (formId, form) => {
                    if(!inFlight++)formStart=Date.now();
                    try {
                    if (form.offlineDraft?.inboxOnly) {
                        if (options.prepared || options.previewDraft || !options.inquiry || form.submission?.workflow) return;
                        return {inboxOnly:true as const,choices:{}};
                    }
                    const fields=form.fields.filter(field=>field.included!==false && (field.listId || field.savedView || field.recordChoices));
                    const choices:import('@frontbase/edge-core').FormChoiceOptions=Object.create(null);
                    try{
                        await Promise.all(fields.map(async field=>{
                            if(field.recordChoices){
                                choices[field.name]=recordFormChoices(resolved!.record,field.recordChoices,locale);
                                return;
                            }
                            if (field.savedView) {
                                choices[field.name]=await readSavedChoices(field.savedView);
                                return;
                            }
                            const id=field.listId!;
                            let rows=optionLists.get(id);
                            if(!rows){
                                rows=loadChoices(id);
                                if(optionLists.size<16){
                                    optionLists.set(id,rows);
                                    void rows.catch(()=>optionLists.delete(id));
                                }
                            }
                            choices[field.name]=(await rows).map(option=>({...option}));
                        }));
                        const eligible = (field:typeof fields[number]):Set<string> => {
                            const dependency = field.savedView?.dependency;
                            if (dependency) {
                                const parent = form.fields.find(other=>other.name===dependency.field)!;
                                const ids = eligible(parent);
                                choices[field.name] = (choices[field.name]??[]).filter(option=>option.parent!==undefined && ids.has(option.parent));
                            }
                            return new Set(field.choices ?? choices[field.name]?.map(option=>option.value));
                        };
                        fields.filter(field=>field.savedView?.dependency).forEach(eligible);
                    }catch{return undefined;}
                    // Private reviews resolve visible choices but never issue a submission ticket.
                    if(options.prepared || options.previewDraft || !options.inquiry)return fields.length?{choices}:undefined;
                    if(work)work.ticketAttempts++;
                    const ticket=await options.inquiry({owner, path:url.pathname, search:url.search, pageId:resolved.sourcePageId,
                        revision:active.pointer.hash, locale, formId, collection:identity(resolved.context.collection),
                        recordId:identity(resolved.context.recordId), parentId:identity(resolved.context.parentId)}, form,choices);
                    return fields.length?{ticket,choices}:ticket;
                    } finally {
                        if(!--inFlight)forms+=Date.now()-formStart;
                    }
                }
                : undefined,
        }, audienceConditionUser(audience));
        if(hint && robots==='index, follow'){
            const hints=settingsHints.get(publication)??new Map<string,string[]>();
            hints.delete(hint);
            if(hints.size>=512)hints.delete(hints.keys().next().value!);
            hints.set(hint,keys);
            settingsHints.set(publication,hints);
        }
        // Only anonymous public responses expose coarse elapsed durations.
        if(publicTiming){
            const elapsed={publication:setup-start,source:lookup-setup,records:presentation-lookup,settings:translation-presentation,
                locale:translated-translation,prepare:render-translated,forms,render:Date.now()-render-forms};
            observer?.report(publication.templates.find(p=>p.pageId===resolved.sourcePageId)?.role??'static',locale,!!predicted,elapsed);
            if(visit)headers.set('Server-Timing',Object.entries(elapsed).map(([name,ms])=>name+';dur='+Math.max(0,Math.round(ms/10)*10)).join(', '));
        }
        if(visit){
            const fixed=publication.staticPages.find(p=>p.pageId===resolved.sourcePageId);
            const template=publication.templates.find(p=>p.pageId===resolved.sourcePageId);
            visit.page=fixed?.originalPath??('/'+(template?.role??'detail')+'/');
            visit.authenticated=audience.authenticated;
            if(audience.authenticated && audience.userId)visit.userId=String(audience.userId);
            visit.form=/<form\b(?![^>]*method=["']?get\b)|data-fb-inquiry/i.test(html);
        }
        headers.set('Content-Language', locale);
        headers.set('X-Robots-Tag',resolved.document.robots);
        headers.set('Content-Type', 'text/html; charset=UTF-8');
        headers.set('x-rendered-by', 'edge');
        headers.set('Pragma', 'no-cache');
        headers.set('Expires', '0');
        if (anonymousArticle && !/<(?:form|input|textarea|iframe|object|embed)\b/i.test(html)) {
            headers.set('X-Frontbase-Published-Page','public');
            if (snapshot) {
                headers.set('X-Frontbase-Offline','public-v1');
                headers.set('Vary','X-Frontbase-Offline, Cookie, Authorization');
                headers.set('Cache-Control','no-cache, must-revalidate');
            } else {
                const hint='<meta name="frontbase-offline" content="public-v1">';
                return new Response(html.replace('</head>',hint+'</head>'),{headers});
            }
        }
        if(offlineHints.length && !offlineHeader){
            const descriptor=encodeURIComponent(JSON.stringify({locale,publication:active.pointer.hash,lists:offlineHints}));
            return new Response(html.replace('</head>',()=>'<meta name="frontbase-records" content="'+descriptor+'"></head>'),{headers});
        }
        return new Response(request.method === 'HEAD' ? null : html, { headers });
    }catch(error){
        const invalid=error instanceof LivePageRequestError;
        if(!invalid)reportReadFailure('live-page',error);
        headers.set('X-Robots-Tag','noindex, nofollow');
        return new Response(request.method==='HEAD'?null:invalid?'Invalid page query':'Live content is temporarily unavailable. Please try again.',{status:invalid?400:503,headers});
    }finally{await close?.();}
}
