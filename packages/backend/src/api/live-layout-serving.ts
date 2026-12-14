import {savedFormChoices} from './form-view-choices.js';
import {routeBindings} from './published-route-bindings.js';
import {compileDisplaySurfacePlan,displayPlanInterpolations} from '@frontbase/edge-core/localization';
import type {DbRunner} from '@frontbase/edge-infra';
import {renderResolvedPageDocument,audienceConditionUser,type PageLayoutData} from '@frontbase/edge-core';
import type {VerifiedMenuAudience} from '@frontbase/edge-core/menus';
import {LiveLayoutPublicationStore,liveDisplayPlan} from './live-layout-publication.js';
import type {LiveLayoutIndex,LoadLiveLayout,LiveLayoutPointer} from './live-layout-publication.js';
import {liveLayoutReader,requestLiveLayoutHost,type LiveLayoutHost} from './live-layout-reader.js';
import {resolveLiveLayoutPage,LivePageRequestError} from './live-layout-runtime.js';
import {liveListRequestSchema,type PublishedLiveQuery,type LiveListRequest} from './publication-list-source.js';
import {applyBlockVersion,selectBlockVersion} from '@frontbase/edge-core/block-versions';
import {contextReader,evaluateCondition} from '@frontbase/edge-core/conditions';
import {templatePolicyPresentation,localizedPolicyRecord} from './template-policy-runtime.js';
import {resolveAppMenuLayout} from './menus-runtime.js';
import {configuredTranslationStorage} from './translation-storage.js';
import {localizeLiveLayout,type LiveDisplayField} from './live-translation.js';
import {captureMenuFields} from './translation-homepage.js';
import {addHomepageLanguageLinks} from './translation-homepage-serving.js';
import {projectFrontendCopy} from './frontend-copy.js';
import {reportReadFailure} from './read-failure.js';
import {liveLayoutSitemap} from './live-layout-sitemap.js';
import {resolveLiveDocumentSeo} from './live-document-seo.js';
import {livePageSettings} from './live-page-settings.js';
import {readProjectSettings} from './assets.js';
import {BOOKING_PALETTE_KEY} from './booking-site-palette.js';
import {directorySources,type BookingPalette} from '@frontbase/edge-core/directory/configuration';

const identity = (value:unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : null;
export interface LiveLayoutServingOptions{
    hideBranding?: () => Promise<boolean>;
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
export async function renderLiveLayoutPublication(db:DbRunner,owner:string,request:Request,options:LiveLayoutServingOptions):Promise<Response|null>{
    return serveLiveLayout(db,owner,request,options);
}
async function serveLiveLayout(db:DbRunner,owner:string,request:Request,options:LiveLayoutServingOptions,surface?:(value:LiveLayoutSurface)=>Response):Promise<Response|null>{
    const host=requestLiveLayoutHost(options.host);
    const headers=new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    let close:(()=>void|Promise<void>)|undefined;
    try{
        const active=options.prepared??await new LiveLayoutPublicationStore(db,owner).activeForServing();if(!active)return null;
        if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers});
        headers.set('X-Frontbase-Data','live');headers.set('X-Site-Version',active.pointer.hash);
        const publication=active.layout,url=new URL(request.url),sourceLocale=publication.configuration.site.locale;
        const prefix=url.pathname.split('/')[1]??'';
        const locale=publication.locales.includes(prefix)&&prefix!==sourceLocale?prefix:sourceLocale;
        const sourceUrl=new URL(url);if(locale!==sourceLocale)sourceUrl.pathname=url.pathname.slice(prefix.length+1)||'/';
        const sourceRequest=new Request(sourceUrl,{method:request.method,headers:request.headers});
        let list:LiveListRequest|undefined;
        const listHeader=request.headers.get('X-Frontbase-List');
        if(listHeader){try{if(listHeader.length>8192)throw Error();list=liveListRequestSchema.parse(JSON.parse(decodeURIComponent(listHeader)));}catch{throw new LivePageRequestError('invalid_list_request');}}
        const [reader,audience]=await Promise.all([
            liveLayoutReader(host,owner,publication,options.liveQuery,options.previewDraft?.layout),
            options.resolveAudience?.(owner,request)??Promise.resolve({authenticated:false}),
        ]);
        close=reader.close;
        let storageRead:ReturnType<typeof configuredTranslationStorage>|undefined;
        if(locale!==sourceLocale)reader.titleMatches=async (collection,q,match)=>
            (await (storageRead??=configuredTranslationStorage(host,db,owner))).titleMatches(collection,locale,sourceLocale,q,match);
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
        const resolved=await resolveLiveLayoutPage(publication,active.pointer.hash,owner,db,sourceRequest,reader,locale,audienceConditionUser(audience),list,active.loadLayout,options.previewDraft);
        if(!resolved)return new Response(request.method==='HEAD'?null:'Not found',{status:404,headers});
        const template = { layout: resolved.authored };
        const displayPlan = options.previewDraft ? compileDisplaySurfacePlan(resolved.authored)
            : resolved.displayPlan ?? liveDisplayPlan(publication as Parameters<typeof liveDisplayPlan>[0], resolved.sourcePageId);
        const menuHash=(resolved.page.layout.root?.appMenus as {hash?:unknown}|undefined)?.hash;
        const settings=await livePageSettings(db,owner,['project','frontend_copy:active:v1',...(locale!==sourceLocale?['translation_storage:v1']:[]),
            ...(resolved.page.layout.root?.bookingForX? [BOOKING_PALETTE_KEY] : []),
            ...(typeof menuHash==='string'&&/^[a-f0-9]{64}$/.test(menuHash)?['app_menus:publication:v1:'+menuHash]:[])]);
        let layout=await resolveAppMenuLayout(settings,owner,resolved.page.layout,sourceUrl.pathname,audience,publication.configuration.site.name,resolved.sourcePageId,options.previewPalette);
        layout=(await projectFrontendCopy(settings,owner,resolved.sourcePageId,layout,locale,false,displayPlan)).layout;
        let localizedFields:LiveDisplayField[]|undefined;
        let translationStorage:Awaited<ReturnType<typeof configuredTranslationStorage>>|undefined;
        const institutionFields=locale!==sourceLocale?directorySources(publication.configuration).institution.fieldMapping:undefined;
        const preferInstitutionTagline=!!institutionFields?.tagline&&institutionFields.tagline===institutionFields.summary;
        if(locale!==sourceLocale){
            const [storage,menuFields]=await Promise.all([
                storageRead??configuredTranslationStorage(host,settings,owner),
                captureMenuFields(settings,owner,template,layout),
            ]);
            translationStorage=storage;
            layout=await localizeLiveLayout(layout,{scope:storage.scope,pageId:resolved.sourcePageId,sourceLocale,locale,reader:storage.persistence,menuFields,plan:displayPlan,identityPlan:resolved.translationIds,preferInstitutionTagline,resolvedFields:fields=>{localizedFields=fields;}});
        }
        layout=addHomepageLanguageLinks(layout,sourceLocale,publication.locales.filter(code=>code!==sourceLocale),locale,sourceUrl.pathname+url.search,[publication.configuration.site.origin,url.origin]);
        if(surface){
            const detailRole=resolved.context.collection==='institutions'?'institution':resolved.context.collection==='programs'?'program':undefined;
            return surface({layout,pageId:resolved.sourcePageId,locale,sourceLocale,version:active.pointer.hash,lists:resolved.lists,
                ...(options.bindingEditor&&{authored:resolved.authored,detailColumns:reader.detailColumns,detailRole,
                    detailValues:detailRole?resolved.record.columns as Record<string,unknown>|undefined:undefined})});
        }
        if(list){
            const read=contextReader({url:Object.fromEntries(sourceUrl.searchParams),user:audienceConditionUser(audience),page:resolved.context});
            let result:{rows:unknown[];total:number}|undefined;
            const visit=(nodes:PageLayoutData['content'])=>{for(const node of nodes){
                if(node.visibilityCondition&&!evaluateCondition(node.visibilityCondition,read))continue;
                const version=selectBlockVersion(node,read),effective=applyBlockVersion(node,version);
                if(node.id===list!.componentId&&version===list!.versionId&&Array.isArray(effective.props?.initialRows)&&Number.isSafeInteger(effective.props?.initialTotal))result={rows:effective.props!.initialRows as unknown[],total:effective.props!.initialTotal as number};
                if(effective.children)visit(effective.children);
            }};visit(layout.content);
            headers.set('Content-Type','application/json');headers.set('Content-Language',locale);
            return new Response(JSON.stringify(result??{error:'list_not_available'}),{status:result?200:404,headers});
        }
        const localizedRecord=locale===sourceLocale||resolved.context.recordId===undefined?resolved.record:localizedPolicyRecord(layout,resolved.record,resolved.context,localizedFields);
        if(locale!==sourceLocale&&preferInstitutionTagline&&resolved.context.collection==='institutions'&&localizedRecord.tagline!==resolved.record.tagline){
            localizedRecord.summary=localizedRecord.tagline;
        }
        const recordIdentity=resolved.context.recordId===undefined?'':resolved.context.collection+':'+resolved.context.recordId;
        const policy=templatePolicyPresentation(layout,localizedRecord,recordIdentity,locale,resolved.context,true);
        const robots=url.search||policy.values.indexing==='noindex'?'noindex, follow':'index, follow';
        if(options.indexingOnly){
            headers.set('X-Robots-Tag',robots);
            return new Response(null,{status:200,headers});
        }
        const seo=resolveLiveDocumentSeo(policy.values,policy.record,resolved.page,resolved.document.canonicalUrl!,locale,publication.configuration.discovery?.socialImage);
        if(options.previewSeoIdentity!==undefined){
            if(!options.previewDraft||recordIdentity!==options.previewSeoIdentity||resolved.sourcePageId!==options.previewDraft.pageId)
                return new Response(null,{status:404,headers});
            return Response.json(seo,{headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
        }
        resolved.page={...resolved.page,title:seo.title,description:seo.description};
        resolved.document.structuredData=seo.structuredData;
        resolved.document.robots=robots;
        if(resolved.document.openGraph)resolved.document.openGraph={...resolved.document.openGraph,title:seo.socialTitle,
            description:seo.socialDescription,image:seo.image||undefined,imageAlt:seo.imageAlt};
        const page = { ...resolved.page, layout };
        const manifest = { version: active.pointer.hash, pages: {}, queries: {} };
        const branding=await readProjectSettings(settings,owner);
        const document={...resolved.document,frontendEditing:options.frontendEditing,faviconUrl:typeof branding.faviconUrl==='string'&&branding.faviconUrl?branding.faviconUrl:'/static/icon.png'};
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
        const html = await renderResolvedPageDocument(page, request, {
            manifest, environment: 'edge', document, swBundle: options.swBundle, hideBranding: options.hideBranding,
            interpolations: displayPlanInterpolations(displayPlan),
            renderPlan: resolved.renderPlan,
            formRecord:readFormRecord,
            lists: resolved.lists,
            issueInquiry: options.inquiry || options.prepared || options.previewDraft
                ? async (formId, form) => {
                    const fields=form.fields.filter(field=>field.included!==false && (field.listId || field.savedView || field.recordChoices));
                    const choices:import('@frontbase/edge-core').FormChoiceOptions=Object.create(null);
                    try{
                        await Promise.all(fields.map(async field=>{
                            if(field.recordChoices){
                                const read=(record:Record<string,unknown>)=>field.recordChoices!.split('.').reduce<unknown>(
                                    (value,key)=>value && typeof value==='object' && Object.hasOwn(value,key)?(value as Record<string,unknown>)[key]:undefined,record);
                                const raw=read(resolved!.record);
                                const values=[...new Set((Array.isArray(raw)?raw:typeof raw==='string'?raw.split(','):[])
                                    .filter((item):item is string=>typeof item==='string').map(item=>item.trim()).filter(item=>item && item.length<=80 && item!=='__other__'))].slice(0,64);
                                const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
                                const format=new Intl.DateTimeFormat(locale,{timeZone:'UTC',month:'long',calendar:'gregory'});
                                choices[field.name]=values.map(value=>{
                                    const month=field.recordChoices==='intakes'?months.indexOf(value.toLowerCase().slice(0,3)):-1;
                                    return {value,label:month>=0 && /^[a-z]{3,9}$/i.test(value)?format.format(Date.UTC(2024,month,1)):value};
                                });
                                return;
                            }
                            if (field.savedView) {
                                const source=field.savedView;
                                const rows=await savedFormChoices(host,owner,source);
                                choices[field.name]=await localizeOptions(source.viewId,rows,source.datasourceId,source.table,
                                    source.valueColumn,source.labelColumn,row=>row.recordKey);
                                return;
                            }
                            const id=field.listId!;
                            const rows=optionLists.get(id)??loadChoices(id);
                            optionLists.set(id,rows);
                            choices[field.name]=await rows;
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
                    const ticket=await options.inquiry({owner, path:url.pathname, search:url.search, pageId:resolved.sourcePageId,
                        revision:active.pointer.hash, locale, formId, collection:identity(resolved.context.collection),
                        recordId:identity(resolved.context.recordId), parentId:identity(resolved.context.parentId)}, form,choices);
                    return fields.length?{ticket,choices}:ticket;
                }
                : undefined,
        }, audienceConditionUser(audience));
        headers.set('Content-Language', locale);
        headers.set('X-Robots-Tag',resolved.document.robots);
        headers.set('Content-Type', 'text/html; charset=UTF-8');
        headers.set('x-rendered-by', 'edge');
        headers.set('Pragma', 'no-cache');
        headers.set('Expires', '0');
        return new Response(request.method === 'HEAD' ? null : html, { headers });
    }catch(error){
        const invalid=error instanceof LivePageRequestError;
        if(!invalid)reportReadFailure('live-page',error);
        headers.set('X-Robots-Tag','noindex, nofollow');
        return new Response(request.method==='HEAD'?null:invalid?'Invalid page query':'Live content is temporarily unavailable. Please try again.',{status:invalid?400:503,headers});
    }finally{await close?.();}
}
