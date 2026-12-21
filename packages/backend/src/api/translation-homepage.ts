import {publicationPathSchema} from '@frontbase/edge-core/directory/publication';
import {templateRoute} from './template-route.js';
import {publicationPaths} from './publication-version.js';
import {z} from 'zod';
import type {DbRunner} from '@frontbase/edge-infra';
import {homepageDisplayLayout,homepageDisplayFields,applyHomepageDisplayFields,TranslationLifecycle,translationUnitId,messageSourceFingerprint,translationContextFingerprint,translationRecordKeySchema,type MessageUnit,type TranslationContext,type DisplayField} from '@frontbase/edge-core/localization';
import type {PageLayoutData} from '@frontbase/edge-core';
import {menuReferenceSchema,visibleMenuItems,type MenuItem,type MenuDocument} from '@frontbase/edge-core/menus';
import {MenusSnapshotStore} from './menus-snapshot.js';
import {translationHomepageReviewSchema,translationHomepageSaveSchema} from '@frontbase/edge-core/localization/batches';
import {publicationHash} from './site-publication-store.js';
import {SitePublicationReviewStore} from './site-publication-review-store.js';
import {resolvePublicationVersionPage} from './site-publication-runtime.js';
import {sitePublicationManifestSchema} from './site-publication-manifest.js';
import {createChunkDirectoryQueries,freshLocalizedIndexTitles,type LocalizedQueryPlan} from './site-publication-chunk-queries.js';
import {directoryLayoutQueries,directoryListCollections,liveViewBindings} from '@frontbase/edge-core/directory/configuration';
import {configuredTranslationStorage,configuredTranslationStorageIdentity} from './translation-storage.js';
import {TranslationGenerationStore} from './translation-generation.js';
import {translationDisplayText} from './translation-inputs.js';
import type {TranslationBatchHost} from './translation-batches.js';
import type {PublishedLiveQuery} from './publication-list-source.js';
import {displayTranslationUnit} from './live-translation.js';

/** Locale codes: BCP-47-style primary subtag plus optional variant subtags. Exported because the
 *  serving side uses the SAME pattern to recognize a URL's locale prefix (one definition, two uses). */
export const LOCALE_PATTERN=/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const hash=z.string().regex(/^[a-f0-9]{64}$/),id=z.string().min(1).max(160),locale=z.string().regex(LOCALE_PATTERN);
const recordIdentity=z.object({connectionId:id,collection:id,key:translationRecordKeySchema}).strict();
const menuIdentity=z.object({menuId:id,path:z.array(id).min(1).max(20),kind:z.enum(['label','brand','copyright','description']),name:z.string().min(1).max(200)}).strict();
const entry=z.object({id:hash,blockId:id,path:z.array(id).min(1).max(20),identityPath:z.array(id).min(1).max(20).optional(),versionId:id.optional(),fieldKey:id.optional(),sourceFingerprint:hash,text:z.string().min(1).max(12000),revisionId:id,unitId:hash,record:recordIdentity.optional(),menu:menuIdentity.optional(),sourceText:z.string().max(12000).optional()}).strict();
/** `path` generalizes releases to any published page ('/' = homepage). `policy` records the explicit
 *  per-unit missing/outdated decision taken at prepare: 'block' refuses non-draft units, 'source-fallback'
 *  omits them and renders fresh source for them (and for units whose fingerprint changed since). */
const releaseSchema=z.object({version:z.literal(1),tenant:id,project:id,sourceLocale:locale,locale,siteHash:hash,sourceHash:hash,configHash:hash,
    path:publicationPathSchema,policy:z.object({missing:z.enum(['block','source-fallback']),outdated:z.enum(['block','source-fallback'])}).strict().optional(),
    pageId:id,catalog:z.array(entry).min(1).max(502),reviewer:id,reviewedAt:z.string().datetime()}).strict();
const pointerSchema=z.object({hash,generation:z.number().int().positive()}).strict();
const surfaceHash=async(path:string)=>publicationHash({kind:'page',path});
async function raw(db:DbRunner,tenant:string,key:string){return (await db.query('SELECT value FROM settings WHERE tenant_slug = ? AND key = ?',[tenant,key]))[0]?.value as string|undefined;}
const activeKey=async(value:string,path:string)=>path==='/'?'translation_homepage:active:v1:'+locale.parse(value):'translation_surface:active:v1:'+await surfaceHash(path)+':'+locale.parse(value);
const versionKeyFor=async(path:string,releaseHash:string)=>path==='/'?'translation_homepage:version:v1:'+hash.parse(releaseHash):'translation_surface:version:v1:'+hash.parse(releaseHash);
async function mapLimit<T,R>(items:T[],fn:(item:T)=>Promise<R>):Promise<R[]>{const out:R[]=[];for(let i=0;i<items.length;i+=8)out.push(...await Promise.all(items.slice(i,i+8).map(fn)));return out;}
type MenuRef={menuId:string;path:string[];kind:'label'|'brand'|'copyright'|'description';name:string};
type IdentifiedField=Pick<DisplayField,'blockId'|'path'|'identityPath'|'versionId'|'fieldKey'|'record'>&{menu?:MenuRef};
/** Position-free identity: record-keyed fields hash and join by their record ref, never by rendered row order;
 *  Block-Version overrides join by (block, version, path) while inherited fields keep the Default identity;
 *  app-menu fields join by their shared menu document path so one unit serves every page rendering the menu. */
function stableIdentity(field:IdentifiedField):unknown{
    if(field.menu)return ['menu',field.menu.menuId,...field.menu.path];
    if(!field.record)return ['field',field.blockId,field.versionId??'default',field.identityPath??field.path];
    const key=[...field.record.key].sort((a,b)=>a.column<b.column?-1:a.column>b.column?1:0).map(part=>[part.column,part.value]);
    return ['record',field.record.connectionId,field.record.collection,...key,field.fieldKey??field.path.at(-1)??''];
}
/** Menu snapshot text is publication truth; a rendered managed node maps back to its shared 'app-menus'
 *  units only where the snapshot and the rendered props still agree exactly (id and text). */
function menuNodeFields(node:PageLayoutData['content'][number],menu:MenuDocument['menus'][number],audience:{authenticated:boolean}):(DisplayField&{menu:MenuRef})[]{
    const p=(node.props??{}) as Record<string,unknown>,base=['props'],out:(DisplayField&{menu:MenuRef})[]=[];
    const emit=(path:string[],docPath:string[],kind:MenuRef['kind'],text:unknown)=>{if(typeof text!=='string'||!text.trim()||text.length>12000)return;
        out.push({blockId:node.id,path,text,label:'Menu '+menu.name,menu:{menuId:menu.id,path:docPath,kind,name:menu.name}});};
    const byId=new Map<string,MenuItem>();const index=(items:MenuItem[])=>{for(const item of items){byId.set(item.id,item);index(item.children);}};index(menu.items);
    const source=(value:unknown)=>typeof value==='string'?byId.get(value):undefined;
    if(node.type==='Navbar'){
        if(menu.design.brand&&(p.logo as Record<string,unknown>|undefined)?.text===menu.design.brand)emit([...base,'logo','text'],['design','brand'],'brand',menu.design.brand);
        const nav=(rendered:any[],items:MenuItem[],path:string[])=>{rendered.forEach((rendered_,i)=>{const origin=source(rendered_?.id);
            if(origin&&origin.label===rendered_.label)emit([...path,String(i),'label'],['items',origin.id,'label'],'label',origin.label);
            if(Array.isArray(rendered_?.subItems))nav(rendered_.subItems,origin?origin.children:[],[...path,String(i),'subItems']);});};
        if(Array.isArray(p.menuItems))nav(p.menuItems,menu.items,[...base,'menuItems']);
        for(const [key,tone] of [['primaryButton','primary'],['secondaryButton','secondary']] as const){const button=p[key] as Record<string,unknown>|undefined;
            if(button?.enabled===true&&typeof button.text==='string'){const origin=visibleMenuItems(menu.items,audience).find(candidate=>candidate.tone===tone&&candidate.label===button.text);
                if(origin)emit([...base,key,'text'],['items',origin.id,'label'],'label',origin.label);}}
    }
    if(node.type==='Footer'){
        if(menu.design.brand&&p.logoText===menu.design.brand)emit([...base,'logoText'],['design','brand'],'brand',menu.design.brand);
        if(menu.design.copyright&&p.copyright===menu.design.copyright)emit([...base,'copyright'],['design','copyright'],'copyright',menu.design.copyright);
        const description=(menu.design.componentProps as Record<string,unknown>|undefined)?.description;
        if(typeof description==='string'&&p.description===description)emit([...base,'description'],['design','componentProps','description'],'description',description);
        if(Array.isArray(p.columns))(p.columns as any[]).forEach((column,i)=>{const origin=source(column?.id);
            if(origin&&typeof column.title==='string'&&origin.label===column.title)emit([...base,'columns',String(i),'title'],['items',origin.id,'label'],'label',origin.label);
            if(Array.isArray(column.links))(column.links as any[]).forEach((link,j)=>{const child=source(link?.id);
                if(child&&typeof link.text==='string'&&child.label===link.text)emit([...base,'columns',String(i),'links',String(j),'text'],['items',child.id,'label'],'label',child.label);});});
    }
    return out;
}
export async function captureMenuFields(db:DbRunner,tenant:string,template:{layout:unknown},resolved:PageLayoutData):Promise<(DisplayField&{menu:MenuRef})[]>{
    const reference=(template.layout as PageLayoutData|undefined)?.root?.appMenus;
    if(reference===undefined)return[];
    const ref=menuReferenceSchema.parse(reference),document=await new MenusSnapshotStore(db,tenant).get(ref.hash);
    if(!document)return[];
    const audience={authenticated:false},out:(DisplayField&{menu:MenuRef})[]=[],found=new Set<string>();
    const walk=(nodes:PageLayoutData['content'])=>{for(const node of nodes){
        if(typeof node.id==='string'&&node.id.startsWith('managed-menu-')){
            const menu=document.menus.find(candidate=>candidate.id===node.id.slice('managed-menu-'.length));
            if(menu)for(const field of menuNodeFields(node,menu,audience)){const key=JSON.stringify(['app-menus',field.menu.menuId,...field.menu.path]);
                if(!found.has(key)){found.add(key);out.push(field);}}}
        if(node.children)walk(node.children);}};
    walk(resolved.content);return out;
}
/** Template listing pages (directory/explore, blog index) may carry per-page locale releases;
 *  record-detail and unknown paths stay outside per-page translation. */
export function templateListingPath(manifest:z.infer<typeof sitePublicationManifestSchema>,path:string):boolean{
    return manifest.templates.some(template=>['directory','article-index'].includes(template.role)
        &&path===(template.role==='directory'?manifest.configuration.routes.directory:manifest.configuration.routes.blog));
}
/** Localized query plan for a per-unit listing release: fresh released titles keyed
 *  `${collection}:${id}` plus the raw catalog for row-text joins. Freshness intersects the
 *  CURRENT publication index — a record whose source title moved since prepare is excluded
 *  (the per-unit text join falls back to source for it too, so queries and rows always
 *  agree), and membership is the current index alone, so revoked records can never leak
 *  through counts, keys or a stale title. */
export function localizedTitleIndex(release:z.infer<typeof releaseSchema>|null,manifest:z.infer<typeof sitePublicationManifestSchema>):LocalizedQueryPlan|undefined{
    if(!release)return undefined;
    const indexTitles=new Map<string,string>(manifest.index.map(row=>[`${row.collection}:${row.id}`,row.title] as const));
    return {titles:freshLocalizedIndexTitles(release.catalog,indexTitles),catalog:release.catalog};
}
export async function captureHomepage(db:DbRunner,tenant:string,request:Request,liveQuery?:PublishedLiveQuery,path:string='/',sourceUrl?:URL,localizedTitles?:LocalizedQueryPlan,recordsLocale?:string,siteHash?:string){
    const context=await createPageCapture(db,tenant,request,liveQuery,siteHash);
    return context.capture(path,sourceUrl,localizedTitles,recordsLocale);
}
/** One request, one reviewed source version. Explicit versions are supplied only by private routes. */
export async function createPageCapture(db:DbRunner,tenant:string,request:Request,liveQuery?:PublishedLiveQuery,siteHash?:string){
    const reviews=new SitePublicationReviewStore(db,tenant);
    const active=siteHash?null:await reviews.reviewedActiveVersion();
    const source=siteHash?await reviews.reviewedVersion(siteHash):active&&{hash:active.pointer.hash,artifact:active.artifact};
    if(!source||source.artifact.schemaVersion!==2)throw Error('reviewed_homepage_required');
    const manifest=source.artifact;
    return {source,active,capture:async(path:string,sourceUrl?:URL,localizedTitles?:LocalizedQueryPlan,recordsLocale?:string)=>{
    const page=manifest.staticPages?.find(candidate=>candidate.originalPath===path);
    // Template listing pages resolve with their request parameters (explore type/q/page); static pages never carry them.
    const listing=page?undefined:manifest.templates.find(template=>['directory','article-index'].includes(template.role)
        &&path===(template.role==='directory'?manifest.configuration.routes.directory:manifest.configuration.routes.blog));
    const detailRoute=templateRoute(manifest,path);
    const detail=detailRoute&&['institution','program','article','editorial'].includes(detailRoute.role)?detailRoute.template:undefined;
    const target=page??listing??detail;
    if(!target)throw Error('homepage_required');
    // The localized query plan (fresh released titles + catalog) drives listing pages and —
    // since live-data slice 2 — static pages' live lists too (full-dataset localized
    // sort/filter). Review/prepare captures never receive a plan, so release hashes stay
    // deterministic.
    const result=await resolvePublicationVersionPage(manifest,source.hash,tenant,db,new Request(new URL(!page&&sourceUrl?.search?path+sourceUrl.search:path,request.url)),{authenticated:false},liveQuery,localizedTitles,page?undefined:recordsLocale);
    if(!result)throw Error('homepage_unavailable');
    const layout=homepageDisplayLayout(result.page.layout as unknown as PageLayoutData);
    const baseFields=homepageDisplayFields(layout) as (DisplayField&{menu?:MenuRef})[];
    const menuFields=await captureMenuFields(db,tenant,target,layout);
    // A managed menu position is a shared surface, not page copy: the mapped positions replace the
    // page-bound duplicates so one approved unit serves every page rendering the menu.
    const claimed=new Set(menuFields.map(field=>JSON.stringify([field.blockId,field.path])));
    const fields=[...baseFields.filter(field=>!claimed.has(JSON.stringify([field.blockId,field.path]))),...menuFields];
    fields.push({blockId:'$meta',path:['title'],text:result.page.title,label:'Page title'});
    if(result.page.description)fields.push({blockId:'$meta',path:['description'],text:result.page.description,label:'Page description'});
    // Hash the identity→text pairs in canonical identity order: rendered row order must not invalidate a release.
    const sorted=fields.map(field=>{const identity=stableIdentity(field);return {key:JSON.stringify(identity),pair:[identity,field.text]};}).sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
    const sourceHash=await publicationHash(sorted.map(item=>item.pair));
    return {source,result,layout,fields,sourceHash,pageId:target.pageId,path,templateListing:!!listing};
    }};
}
async function reviewContext(host:TranslationBatchHost,db:DbRunner,tenant:string,request:Request,target:string,liveQuery:PublishedLiveQuery|undefined,path:string,batchReview:boolean,siteHash?:string){
    locale.parse(target);const config=(await new TranslationGenerationStore(db,tenant).get()).configuration;
    if(!config||!config.targetLocales.includes(target))throw Error('configured_locale_required');
    const storage=await configuredTranslationStorage(host,db,tenant),identity=await configuredTranslationStorageIdentity(host,db,tenant);
    if(identity.configurationRevision!==storage.configurationRevision||JSON.stringify(identity.destination)!==JSON.stringify(storage.destination))throw Error();
    if(!batchReview)await storage.persistence.initialize().catch(()=>{throw Error('translation_storage_unavailable');});
    // Precise translation-surface refusals (e.g. an interactive live list) pass through under
    // their own code; everything else stays an opaque source-unavailable so internals never
    // leak through the review surface.
    const capture=await captureHomepage(db,tenant,request,liveQuery,path,undefined,undefined,undefined,siteHash).catch((error:unknown)=>{if(error instanceof Error&&['localized_interactive_list_not_supported','localized_live_table_not_supported'].includes(error.message))throw error;throw Error('homepage_source_unavailable');});
    const configHash=await publicationHash({identity,sourceLocale:config.sourceLocale,targetLocales:config.targetLocales});
    const token=await publicationHash({site:capture.source.hash,source:capture.sourceHash,config:configHash,path});
    return {storage,config,capture,configHash,token};
}
async function session(host:TranslationBatchHost,db:DbRunner,tenant:string,request:Request,target:string,liveQuery?:PublishedLiveQuery,path:string='/',additionalRecords:DisplayField[]=[],batchReview=false,requested?:Set<string>,siteHash?:string){
    const {storage,config,capture,configHash,token}=await reviewContext(host,db,tenant,request,target,liveQuery,path,batchReview,siteHash);
    const page=await host.pagesFor(tenant).get(capture.pageId);
    const sourceFields=capture.fields.concat(await supplementTemplateRecords(db,tenant,request,capture));
    for(const field of additionalRecords){if(!field.record)throw Error('record_identity_required');const existing=sourceFields.find(candidate=>JSON.stringify(stableIdentity(candidate))===JSON.stringify(stableIdentity(field)));if(existing){if(existing.text!==field.text)throw Error('source_changed');}else sourceFields.push(field);}
    if(sourceFields.length>500)throw Error('locale_surface_limit');
    // A save must still verify the full page source hash, but only its submitted fields need
    // storage identities and fingerprints. Keep the same display identity and ordering.
    const identified=await mapLimit(sourceFields,async field=>({field,id:field.menu?await publicationHash(['app-menus',field.menu.menuId,...field.menu.path]):await publicationHash([capture.path,field.blockId,field.versionId??'default',field.path])}));
    const fields=await mapLimit(identified.filter(item=>!requested||requested.has(item.id)),async ({field,id})=>{
        // A stamped projected row names its source record column; identity and context follow the
        // column so one unit serves every surface rendering the same record field.
        const fieldKey=field.fieldKey??field.path.at(-1)??'';
        // Record-keyed list rows own stable record identity shared by every surface
        // rendering the same record field; app menus share one 'app-menus' document identity;
        // block-bound fields keep component identity.
        const unit:MessageUnit=displayTranslationUnit(field,storage.scope,capture.pageId,config.sourceLocale);
        const node=findNode(capture.layout,field.blockId);
        // Record contexts match the reviewed batch extractor so one translation serves every surface;
        // menu contexts match extractMenuInput so batch and page-release units are the same unit.
        const context:TranslationContext=field.menu
            ?{version:1,role:'menu-'+field.menu.kind,resourceLabel:('Menu '+field.menu.name+' / '+field.menu.kind).slice(0,200)}
            :field.record
            ?{version:1,role:'record-field',resourceLabel:('Record '+field.record.collection+' / '+fieldKey).slice(0,200)}
            :{version:1,role:node?.type??'page-meta',resourceLabel:('Page '+(page?.name??capture.path)+' / '+field.path.at(-1)).slice(0,200)};
        const unitId=await translationUnitId(storage.scope,unit.resource),fingerprint=await messageSourceFingerprint(unit),contextFingerprint=await translationContextFingerprint(context);
        return {...field,unit,context,unitId,fingerprint,contextFingerprint,id};
    });
    return {...storage,capture,config,configHash,token,fields,locale:target,path};
}
/** Template listings render every record eventually (type/q/page parameters). Supplement the page-bound
 *  fields with the bounded full record-unit inventory so review/translation covers any parameterization;
 *  identities already stamped on the page keep their single page-bound unit. Serve joins stay in memory.
 *  Bounded hard at 500 total fields. */
async function supplementTemplateRecords(db:DbRunner,tenant:string,request:Request,capture:Awaited<ReturnType<typeof captureHomepage>>){
    const manifest=capture.source.artifact;
    if(!capture.templateListing||manifest.schemaVersion!==2)return[];
    const template=manifest.templates.find(candidate=>candidate.pageId===capture.pageId);
    const listed=template?directoryLayoutQueries(template.layout as unknown as PageLayoutData).map(query=>query.binding.queryId).filter(queryId=>directoryListCollections[queryId]):[];
    const columns:Record<string,string[]>=    {institutions:['title','summary','coverAlt'],programs:['title','summary','coverAlt'],cities:['title'],articles:['title','summary','coverAlt','byline']};
    const budget=Math.max(0,Math.min(460,500-capture.fields.length));
    const covered=new Set(capture.fields.filter(field=>field.record).map(field=>JSON.stringify(stableIdentity(field))));
    const queries=createChunkDirectoryQueries(manifest,tenant,db),supplement:(typeof capture.fields)=[],pageSize=Math.min(48,manifest.configuration.browsing.pageSize);
    const emit=(collection:string,row:Record<string,unknown>,column:string)=>{
        const record={connectionId:'frontbase:publication',collection,key:[{column:'id',value:row.id as string|number}]};
        if(covered.has(JSON.stringify(stableIdentity({blockId:'',path:['record'],record,fieldKey:column}))))return;
        const text=row[column];
        // The same plain-display shape the capture-side emit guard enforces: non-plain record text
        // stays source-fallback everywhere instead of owning a unit no interactive surface can address.
        if(typeof text==='string'&&text.trim()&&text.length<=12000&&!/[{}<>]|@\{/.test(text))supplement.push({blockId:`$record:${collection}`,path:['record',String(row.id),column],text,label:`Record ${collection} / ${column}`,record,fieldKey:column});
    };
    for(const queryId of listed){
        const collection=directoryListCollections[queryId]!;
        for(let offset=0;supplement.length<budget;offset+=pageSize){
            // The chunk list query returns one extra row as a hasNext lookahead; never emit it.
            const rows=(await queries[queryId]!.execute({offset,limit:pageSize},{tenant,request})).slice(0,pageSize);
            for(const row of rows)for(const column of columns[collection]??[])emit(collection,row,column);
            if(rows.length<pageSize)break;
        }
    }
    return supplement.slice(0,budget);
}
function findNode(layout:PageLayoutData,id:string){const walk=(nodes:PageLayoutData['content']):PageLayoutData['content'][number]|undefined=>{for(const node of nodes){if(node.id===id)return node;const found=walk(node.children??[]);if(found)return found;for(const version of node.versions??[]){const inner=walk((version.overrides.children??[])as PageLayoutData['content']);if(inner)return inner;}}return undefined;};return walk(layout.content);}
type Session=Awaited<ReturnType<typeof session>>;
async function readField(s:Session,f:Session['fields'][number],snapshot=undefined as Awaited<ReturnType<Session['persistence']['read']>>|undefined){
    snapshot??=await s.persistence.read(s.scope,f.unitId,s.locale);const head=snapshot.head;
    const current=!!head&&snapshot.source?.fingerprint===f.fingerprint&&snapshot.source.contextFingerprint===f.contextFingerprint&&head.sourceVersion===snapshot.source.sourceVersion&&head.sourceFingerprint===f.fingerprint&&head.contextFingerprint===f.contextFingerprint;
    return {snapshot,value:{id:f.id,label:f.label,source:f.text,translation:current?head!.text:null,state:head?current?'draft' as const:'outdated' as const:'missing' as const,token:await publicationHash({token:s.token,id:f.id,snapshot})}};
}
async function readFields(s:Session){
    const ids=[...new Set(s.fields.map(field=>field.unitId))],snapshots=new Map<string,Awaited<ReturnType<Session['persistence']['read']>>>();
    if(ids.length){const rows=await s.persistence.readMany(s.scope,ids,s.locale);ids.forEach((id,index)=>snapshots.set(id,rows[index]!));}
    return mapLimit(s.fields,async f=>({f,...await readField(s,f,snapshots.get(f.unitId))}));
}
export async function reviewHomepage(host:TranslationBatchHost,db:DbRunner,tenant:string,request:Request,target:string,liveQuery?:PublishedLiveQuery,path:string='/',siteHash?:string){
    const s=await session(host,db,tenant,request,target,liveQuery,path,[],true,undefined,siteHash),fields=(await readFields(s).catch(()=>{throw Error('translation_read_unavailable');})).map(item=>item.value);
    return translationHomepageReviewSchema.parse({locale:target,sourceLocale:s.config.sourceLocale,token:s.token,siteHash:s.capture.source.hash,fields,complete:fields.every(f=>f.state==='draft'),active:await readHomepagePointer(db,tenant,target,s.path),path:s.path});
}
export async function saveHomepageTranslations(host:TranslationBatchHost,db:DbRunner,tenant:string,request:Request,input:unknown,liveQuery?:PublishedLiveQuery,siteHash?:string){
    const body=translationHomepageSaveSchema.parse(input),path=body.path??'/';let s:Session;try{s=await session(host,db,tenant,request,body.locale,liveQuery,path,[],true,new Set(body.entries.map(e=>e.id)),siteHash);}catch{throw Error('homepage_review_unavailable');}
    if(body.token!==s.token)throw Error('source_changed');
    const current=new Map((await readFields(s)).map(item=>[item.f.id,item]));
    const pending=await mapLimit(body.entries,async e=>{const prior=current.get(e.id);if(!prior)throw Error('unknown_field');const field=prior.f;if(prior.value.token!==e.token)throw Error('revision_changed');return{e,field,display:translationDisplayText(field.text,e.text),...prior};});
    await writeHomepageDrafts(s,pending);
    const latest=await captureHomepage(db,tenant,request,liveQuery,path,undefined,undefined,undefined,siteHash);if(latest.sourceHash!==s.capture.sourceHash||latest.source.hash!==s.capture.source.hash)throw Error('source_changed');
    return {saved:pending.length};
}
async function writeHomepageDrafts(s:Session,pending:{field:Session['fields'][number];display:string;snapshot:Awaited<ReturnType<typeof readField>>['snapshot']}[]){
    const engine=new TranslationLifecycle(s.persistence);
    const written=new Set<string>();
    for(const item of pending){
        // One record unit can surface in several display positions; write its revision once.
        if(written.has(item.field.unitId))continue;written.add(item.field.unitId);
        const source=await engine.syncSource(s.scope,item.field.unit,item.snapshot.source?.sourceVersion??null,item.field.context).catch(()=>{throw Error('source_sync_unavailable');});if(source.status==='conflict')throw Error('source_sync_conflict');
        const revision=await engine.writeManual(s.scope,{version:1,unitId:source.unitId,locale:s.locale,sourceVersion:source.sourceVersion,sourceFingerprint:source.sourceFingerprint,contextFingerprint:source.contextFingerprint,expectedHead:item.snapshot.head?.revisionId??null,revisionId:crypto.randomUUID(),text:item.display}).catch(()=>{throw Error('translation_write_unavailable');});if(revision.status==='rejected')throw Error('translation_write_refused');
    }
}
/** Text-only frontend review: retain every untouched PUBLISHED revision, never promote unrelated
 * draft heads. Draft writes may be partial on provider failure; the visible batch changes only
 * through the existing immutable-release activation CAS after all edited revisions are verified. */
export async function publishFrontendTranslationEdits(host:TranslationBatchHost,db:DbRunner,tenant:string,request:Request,
    target:string,path:string,expectedHash:string,edits:(DisplayField&{current:string;replacement:string})[],reviewer:string,now:string,liveQuery?:PublishedLiveQuery,additionalRecords:DisplayField[]=[],verifyRecords?:()=>Promise<void>){
    const s=await session(host,db,tenant,request,target,liveQuery,path,additionalRecords),pointer=await readHomepagePointer(db,tenant,target,path);
    if(!pointer||pointer.hash!==expectedHash)throw Error('locale_changed');
    const published=await readHomepageRelease(db,tenant,pointer.hash);if(!published)throw Error('locale_unavailable');
    if(additionalRecords.some(field=>!s.capture.fields.some(candidate=>JSON.stringify(stableIdentity(candidate))===JSON.stringify(stableIdentity(field))))&&published.policy?.outdated!=='source-fallback')throw Error('record_release_per_unit_required');
    const visible=homepageDisplayFields(projectHomepageLocale(s.capture,published).page.layout as unknown as PageLayoutData);
    const pending=await mapLimit(edits,async edit=>{
        const field=s.fields.find(field=>edit.record?JSON.stringify(stableIdentity(field))===JSON.stringify(stableIdentity(edit)):field.blockId===edit.blockId&&(field.versionId??'default')===(edit.versionId??'default')&&JSON.stringify(field.path)===JSON.stringify(edit.path));
        const display=visible.find(field=>field.blockId===edit.blockId&&(field.versionId??'default')===(edit.versionId??'default')&&JSON.stringify(field.path)===JSON.stringify(edit.path));
        const released=field?.record?published.catalog.find(candidate=>JSON.stringify(stableIdentity(candidate))===JSON.stringify(stableIdentity(field))):undefined;
        const visibleText=field?.record?(released&&(released.sourceText===undefined||released.sourceText===field.text)?released.text:field.text):display?.text;
        if(!field||visibleText!==edit.current)throw Error('locale_changed');
        const prior=await readField(s,field);return {field,snapshot:prior.snapshot,text:translationDisplayText(field.text,edit.replacement)};
    });
    if(new Set(pending.map(item=>item.field.unitId)).size!==pending.length)throw Error('duplicate_unit');
    await writeHomepageDrafts(s,pending.map(item=>({...item,display:item.text})));
    const catalog=[...published.catalog];
    for(const item of pending){const f=item.field,latest=await readField(s,f),head=latest.snapshot.head;if(!head||head.text!==item.text)throw Error('revision_changed');
        const entry={id:f.id,blockId:f.blockId,path:f.path,...(f.versionId?{versionId:f.versionId}:{}),...(f.fieldKey?{fieldKey:f.fieldKey}:{}),...(f.record?{record:f.record}:{}),...(f.menu?{menu:f.menu}:{}),sourceFingerprint:f.fingerprint,sourceText:f.text,text:head.text,revisionId:head.revisionId,unitId:f.unitId};
        const index=catalog.findIndex(field=>JSON.stringify(stableIdentity(field))===JSON.stringify(stableIdentity(f)));if(index<0)catalog.push(entry);else catalog[index]=entry;
    }
    if(verifyRecords)await verifyRecords();
    assertNoIdentityCollision(catalog);
    const release=releaseSchema.parse({...published,siteHash:s.capture.source.hash,sourceHash:s.capture.sourceHash,configHash:s.configHash,catalog,reviewer,reviewedAt:now});
    const digest=await publicationHash(release);await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[tenant,await versionKeyFor(path,digest),JSON.stringify(release),now]);
    await activateHomepageLocale(host,db,tenant,request,digest,pointer,now,liveQuery);return {hash:digest,saved:pending.length};
}
/** Identity-collision fence: one stable unit identity must carry exactly one source text inside a
 *  release, so a surface bug can never translate the same unit from two different sources. */
export function assertNoIdentityCollision(catalog:(IdentifiedField&{sourceText?:string})[]):void{
    const seen=new Map<string,string>();
    for(const field of catalog){const key=JSON.stringify(stableIdentity(field)),text=field.sourceText??'';
        if(seen.has(key)&&seen.get(key)!==text)throw Error('translation_identity_collision');
        seen.set(key,text);}}
export async function prepareHomepageLocale(host:TranslationBatchHost,db:DbRunner,tenant:string,request:Request,target:string,expectedToken:string,reviewer:string,now:string,liveQuery?:PublishedLiveQuery,path:string='/',policy:{missing:'block'|'source-fallback';outdated:'block'|'source-fallback'}={missing:'block',outdated:'block'},siteHash?:string){
    const s=await session(host,db,tenant,request,target,liveQuery,path,[],false,undefined,siteHash);
    // The locale router owns every /{locale}/… URL once any release for that locale is active, so
    // preparing a release whose prefix the source publication still claims (records, static pages,
    // routes or redirect endpoints) would let activation silently shadow those source URLs.
    const reserved=[...publicationPaths(s.capture.source.artifact),...(s.capture.source.artifact.schemaVersion===2?(s.capture.source.artifact.redirects??[]).flatMap(alias=>[alias.from,alias.to]):[])];
    if(reserved.some(path=>{let route:string;try{route=decodeURIComponent(path).replace(/\/$/,'')||'/';}catch{return false;}return route===`/${target}`||route.startsWith(`/${target}/`);}))throw Error('locale_route_collision');
    if(s.token!==expectedToken)throw Error('review_changed');
    // Template listing pages render parameterized request variations, so only the per-unit join
    // (missing/outdated fall back to fresh source) can serve them honestly.
    if(s.capture.templateListing&&(policy.missing!=='source-fallback'||policy.outdated!=='source-fallback'))throw Error('template_release_per_unit_required');
    // Live-bound pages re-read their rows on every serve, so a strict release's whole-source hash
    // would go stale (and 503 the localized page) on the first source-record change. Only the
    // per-unit fresh() join can serve them honestly — same rule as template listings.
    if(!s.capture.templateListing&&liveViewBindings(s.capture.layout).length>0&&(policy.missing!=='source-fallback'||policy.outdated!=='source-fallback'))throw Error('live_release_per_unit_required');
    const read=await readFields(s).catch(()=>{throw Error('coverage_read_failed');});
    for(const item of read){
        if(item.value.state==='draft')continue;
        if(item.value.state==='missing'&&policy.missing==='source-fallback')continue;
        if(item.value.state==='outdated'&&policy.outdated==='source-fallback')continue;
        throw Error('coverage_incomplete');
    }
    const catalog=read.filter(item=>item.value.state==='draft'&&item.snapshot.head).map(item=>({id:item.f.id,blockId:item.f.blockId,path:item.f.path,...(item.f.identityPath?{identityPath:item.f.identityPath}:{}),...(item.f.versionId?{versionId:item.f.versionId}:{}),...(item.f.fieldKey?{fieldKey:item.f.fieldKey}:{}),...(item.f.record?{record:{connectionId:item.f.record.connectionId,collection:item.f.record.collection,key:item.f.record.key}}:{}),...(item.f.menu?{menu:item.f.menu}:{}),sourceFingerprint:item.f.fingerprint,sourceText:item.f.text,text:item.snapshot.head!.text,revisionId:item.snapshot.head!.revisionId,unitId:item.f.unitId}));
    assertNoIdentityCollision(catalog);
    const release=releaseSchema.parse({version:1,tenant,project:s.scope.projectId,sourceLocale:s.config.sourceLocale,locale:target,siteHash:s.capture.source.hash,sourceHash:s.capture.sourceHash,configHash:s.configHash,path:s.path,policy,pageId:s.capture.pageId,catalog,reviewer,reviewedAt:now});
    const hash=await publicationHash(release);await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[tenant,await versionKeyFor(s.path,hash),JSON.stringify(release),now]);
    if(!await readHomepageRelease(db,tenant,hash))throw Error();
    return {hash,previewUrl:'/api/project/translation-batches/homepage/preview/?hash='+hash+(siteHash?'&siteHash='+siteHash:''),expected:await readHomepagePointer(db,tenant,target,s.path)};
}
export async function readHomepagePointer(db:DbRunner,tenant:string,target:string,path:string='/'){const value=await raw(db,tenant,await activeKey(target,path));return value?pointerSchema.parse(JSON.parse(value)):null;}
export async function readHomepageRelease(db:DbRunner,tenant:string,hash:string){for(const key of ['translation_homepage:version:v1:'+hash,'translation_surface:version:v1:'+hash]){const value=await raw(db,tenant,key);if(!value)continue;const release=releaseSchema.parse(JSON.parse(value));if(release.tenant!==tenant||await publicationHash(release)!==hash)throw Error('locale_release_invalid');return release;}return null;}
export async function activateHomepageLocale(host:TranslationBatchHost,db:DbRunner,tenant:string,request:Request,releaseHash:string,expected:unknown,now:string,liveQuery?:PublishedLiveQuery){
    const release=await readHomepageRelease(db,tenant,releaseHash);if(!release)throw Error();const s=await reviewContext(host,db,tenant,request,release.locale,liveQuery,release.path,true);
    if(s.configHash!==release.configHash||s.storage.scope.projectId!==release.project)throw Error('prepared_locale_changed');
    // Per-unit releases serve a fresh per-unit join, so site/source drift between prepare and
    // publish does not block (re-)activation; strict releases keep the whole-source gate.
    if(release.policy?.outdated!=='source-fallback'&&(s.capture.source.hash!==release.siteHash||s.capture.sourceHash!==release.sourceHash))throw Error('prepared_locale_changed');
    if(release.catalog.length){const batch=release.catalog,revisions=await s.storage.persistence.readRevisions(s.storage.scope,batch.map(field=>({unitId:field.unitId,revisionId:field.revisionId})),release.locale);
        batch.forEach((field,index)=>{const revision=revisions[index];if(!revision||revision.text!==field.text||revision.sourceFingerprint!==field.sourceFingerprint)throw Error('revision_unavailable');});}
    const prior=await raw(db,tenant,await activeKey(release.locale,release.path)),current=prior?pointerSchema.parse(JSON.parse(prior)):null;
    if(JSON.stringify(current)!==JSON.stringify(pointerSchema.nullable().parse(expected)))throw Error('activation_conflict');
    const next={hash:releaseHash,generation:(current?.generation??0)+1},value=JSON.stringify(next);
    const changed=prior?await db.exec('UPDATE settings SET value = ?,updated_at = ? WHERE tenant_slug = ? AND key = ? AND value = ?',[value,now,tenant,await activeKey(release.locale,release.path),prior]):await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[tenant,await activeKey(release.locale,release.path),value,now]);
    if(changed!==1)throw Error('activation_conflict');return next;
}
/** Locale deactivation is a guarded delete: the stored pointer value must still equal the caller's
 *  expectation, so a concurrent publish/rollback makes the deletion a visible conflict instead of a loss. */
export async function deactivateHomepageLocale(db:DbRunner,tenant:string,target:string,expected:unknown,now:string,path:string='/'){
    const key=await activeKey(target,path),prior=await raw(db,tenant,key);
    if(!prior)throw Error('not_active');
    if(JSON.stringify(pointerSchema.parse(JSON.parse(prior)))!==JSON.stringify(pointerSchema.nullable().parse(expected)))throw Error('deactivation_conflict');
    const changed=await db.exec('DELETE FROM settings WHERE tenant_slug = ? AND key = ? AND value = ?',[tenant,key,prior]);
    if(changed!==1)throw Error('deactivation_conflict');return {deactivated:true as const,locale:locale.parse(target),path,generation:pointerSchema.parse(JSON.parse(prior)).generation,deactivatedAt:now};
}
/** Publications are NOT bounded by an aggregate count (owner directive 2026-10-22): the former
 *  global 16-pointer ceiling counted page–language publications rather than languages, raced on
 *  count-then-insert (two concurrent publications could both pass the count and exceed the cap
 *  together), and let one corrupt release 503 every unrelated page through the serve-time
 *  registry walk. The bound that motivated it — the edge-core switcher refuses more than 16
 *  rendered links — is a per-page DISPLAY bound, satisfied naturally because configured target
 *  locales are themselves bounded. Resolution is per (locale,path) by exact key; administrative
 *  listings paginate; corrupt rows are flagged, never thrown, so a limit or corrupt release
 *  elsewhere cannot disable unrelated pages. */
export type PublishedLocalePointerEntry={locale:string;path:string|null;pointer:{hash:string;generation:number}|null;release:z.infer<typeof releaseSchema>|null;corrupt:boolean};
const HOMEPAGE_ACTIVE_PREFIX='translation_homepage:active:v1:',SURFACE_ACTIVE_PREFIX='translation_surface:active:v1:';
/** One registry row, isolated: a pointer or release that fails to parse or re-hash is reported as
 *  corrupt:true (no pointer/release identity) instead of failing the caller or its sibling rows. */
async function localePointerEntry(db:DbRunner,tenant:string,code:string,value:string):Promise<PublishedLocalePointerEntry>{
    let pointer:{hash:string;generation:number};try{pointer=pointerSchema.parse(JSON.parse(value));}catch{return {locale:code,path:null,pointer:null,release:null,corrupt:true};}
    let release:z.infer<typeof releaseSchema>|null=null;try{release=await readHomepageRelease(db,tenant,pointer.hash);}catch{return {locale:code,path:null,pointer,release:null,corrupt:true};}
    return release?{locale:code,path:release.path,pointer,release,corrupt:false}:{locale:code,path:null,pointer,release:null,corrupt:true};
}
/** Administrative registry listing, paginated (`limit`/`offset` + total) so the walk stays bounded
 *  at any publication scale. Stable key order; rows carry corrupt flags, never row-level failures. */
export async function listPublishedLocalePointers(db:DbRunner,tenant:string,options:{limit?:number;offset?:number}={}){
    const limit=Math.min(Math.max(options.limit??100,1),200),offset=Math.max(options.offset??0,0);
    const total=Number((await db.query('SELECT COUNT(*) AS n FROM settings WHERE tenant_slug = ? AND (key LIKE ? OR key LIKE ?)',[tenant,HOMEPAGE_ACTIVE_PREFIX+'%',SURFACE_ACTIVE_PREFIX+'%']))[0]!.n);
    const rows=await db.query('SELECT key,value FROM settings WHERE tenant_slug = ? AND (key LIKE ? OR key LIKE ?) ORDER BY key LIMIT ? OFFSET ?',[tenant,HOMEPAGE_ACTIVE_PREFIX+'%',SURFACE_ACTIVE_PREFIX+'%',limit,offset]);
    const items:PublishedLocalePointerEntry[]=[];
    for(const row of rows){const key=String(row.key);
        const code=key.startsWith(HOMEPAGE_ACTIVE_PREFIX)?key.slice(HOMEPAGE_ACTIVE_PREFIX.length):key.slice(SURFACE_ACTIVE_PREFIX.length).split(':').pop()!;
        items.push(await localePointerEntry(db,tenant,code,String(row.value)));}
    return {items,total,limit,offset};
}
/** Every active release of exactly one page, by that page's own key prefix — one bounded query
 *  sized by the number of LANGUAGES publishing the page, independent of site-wide scale. */
export async function publishedLocalesForPath(db:DbRunner,tenant:string,path:string):Promise<PublishedLocalePointerEntry[]>{
    const prefix=path==='/'?HOMEPAGE_ACTIVE_PREFIX:SURFACE_ACTIVE_PREFIX+await surfaceHash(path)+':';
    // D1 bounds LIKE patterns to 50 bytes; hashed page keys exceed that bound.
    // Both prefixes end in ':', so the next byte ';' gives an exact indexed prefix range.
    const upper=prefix.slice(0,-1)+';';
    const rows=await db.query('SELECT key,value FROM settings WHERE tenant_slug = ? AND key >= ? AND key < ? ORDER BY key',[tenant,prefix,upper]);
    const items:PublishedLocalePointerEntry[]=[];
    for(const row of rows)items.push(await localePointerEntry(db,tenant,String(row.key).slice(prefix.length),String(row.value)));
    return items;
}
/** Published pages offered for translation: bounded metadata from the active reviewed publication. */
export async function publishedTranslationPages(db:DbRunner,tenant:string){
    const active=await new SitePublicationReviewStore(db,tenant).reviewedActiveVersion();
    if(!active||active.artifact.schemaVersion!==2)throw Error('reviewed_homepage_required');
    const routes=active.artifact.configuration.routes;
    // Template listing pages (directory/explore, blog index) are per-page translation targets too:
    // their releases are per-unit only, joining every parameterized rendering in memory.
    const listings=active.artifact.templates.filter(template=>['directory','article-index'].includes(template.role))
        .map(template=>({path:template.role==='directory'?routes.directory:routes.blog,title:template.title.slice(0,200)}));
    const detailPages=active.artifact.index.filter(entry=>['institutions','programs','articles','pages'].includes(entry.collection)&&entry.originalPath).slice(0,1000).map(entry=>({path:entry.originalPath!,title:entry.title.slice(0,200)}));
    const seen=new Set<string>();
    const pages=[...(active.artifact.staticPages??[]).slice(0,64).map(page=>({path:page.originalPath,title:page.title.slice(0,200)})),...listings,...detailPages]
        .filter(page=>(page.path==='/'||/^\/[A-Za-z0-9._~!$&'()*+,;=@%-]+(?:\/[A-Za-z0-9._~!$&'()*+,;=@%-]+)*\/$/.test(page.path))&&!seen.has(page.path)&&seen.add(page.path));
    return {version:1 as const,pages};
}
/** Prepared (immutable) releases for one locale+path, newest first. Bounded metadata only — never
 *  catalog text; integrity is verified by recomputing each release hash against its settings key. */
export async function preparedHomepageReleases(db:DbRunner,tenant:string,target:string,path:string='/'){
    const verified=locale.parse(target);
    const rows=await db.query('SELECT key,value FROM settings WHERE tenant_slug = ? AND (key LIKE ? OR key LIKE ?) LIMIT 129',[tenant,'translation_homepage:version:v1:%','translation_surface:version:v1:%']);
    const items:{hash:string;reviewedAt:string;units:number;perUnit:boolean}[]=[];
    for(const row of rows){
        let release:z.infer<typeof releaseSchema>;try{release=releaseSchema.parse(JSON.parse(String(row.value)));}catch{continue;}
        if(release.tenant!==tenant||release.locale!==verified||release.path!==path)continue;
        const releaseHash=await publicationHash(release);
        if(row.key!=='translation_homepage:version:v1:'+releaseHash&&row.key!=='translation_surface:version:v1:'+releaseHash)continue;
        items.push({hash:releaseHash,reviewedAt:release.reviewedAt,units:release.catalog.length,perUnit:release.policy?.outdated==='source-fallback'});
        if(items.length>=32)break;
    }
    return {version:1 as const,locale:verified,path,items:items.sort((a,b)=>a.reviewedAt<b.reviewedAt?1:a.reviewedAt>b.reviewedAt?-1:0)};
}
export function projectHomepageLocale(capture:Awaited<ReturnType<typeof captureHomepage>>,release:z.infer<typeof releaseSchema>):NonNullable<Awaited<ReturnType<typeof resolvePublicationVersionPage>>>{
    // Any source-fallback dimension renders partially (omitted units keep source); only the
    // outdated dimension switches freshness to a per-unit join across source drift.
    const perUnit=release.policy?.outdated==='source-fallback';
    const partial=perUnit||release.policy?.missing==='source-fallback';
    if(!perUnit&&(capture.source.hash!==release.siteHash||capture.sourceHash!==release.sourceHash))throw Error('locale_source_outdated');
    // Per-unit freshness: released text joins onto the live capture only where the recorded source
    // text still matches; changed/removed units fall back to fresh source instead of poisoning the release.
    const sourceNow=new Map<string,string>();
    for(const field of capture.fields)sourceNow.set(JSON.stringify(stableIdentity(field)),field.text);
    const fresh=(field:IdentifiedField&{sourceFingerprint:string;sourceText?:string})=>!perUnit||field.sourceText===undefined||sourceNow.get(JSON.stringify(stableIdentity(field)))===field.sourceText;
    const textByIdentity=new Map<string,string>();
    for(const field of release.catalog)if(fresh(field))textByIdentity.set(JSON.stringify(stableIdentity(field)),field.text);
    const values=new Map<string,string>();
    for(const field of capture.fields){if(field.blockId==='$meta')continue;const text=textByIdentity.get(JSON.stringify(stableIdentity(field)));if(text!==undefined)values.set(JSON.stringify([field.blockId,field.versionId??'default',field.path]),text);}
    const layout=applyHomepageDisplayFields(capture.layout,values,{partial});
    // The projection shares unchanged blocks with the frozen publication.
    const mark=(nodes:PageLayoutData['content']):PageLayoutData['content']=>nodes.map(node=>{
        const binding=['Repeater','DataTable','Grid','Card'].includes(node.type)&&node.props?.binding
            ? {...node.props.binding as object,componentId:node.id,_localePath:'/'+release.locale+release.path,_localeLabels:node.props.localeLabels??{}}
            : undefined;
        const versions=node.versions?.map(alternative=>{
            const props=alternative.overrides.props;
            const children=alternative.overrides.children;
            if(!props?.binding&&!children)return alternative;
            const localized=props?.binding
                ? {...props,binding:{...props.binding as object,componentId:node.id,_localePath:'/'+release.locale+release.path,_localeLabels:{...node.props?.localeLabels as object,...props.localeLabels as object}}}
                : props;
            return {...alternative,overrides:{...alternative.overrides,props:localized,...(children?{children:mark(children)}:{})}};
        });
        if(!binding&&!node.children&&!versions)return node;
        return {...node,...(binding?{props:{...node.props,binding}}:{}),...(node.children?{children:mark(node.children)}:{}),...(versions?{versions}:{})};
    });
    const meta=(key:string)=>textByIdentity.get(JSON.stringify(stableIdentity({blockId:'$meta',path:[key]})));
    return {...capture.result,page:{...capture.result.page,title:meta('title')??capture.result.page.title,description:meta('description')??capture.result.page.description,layout:{...layout,content:mark(layout.content)}}};
}

/** Private operator projection only. This never writes publication pointers.
 * The exporter must fence projected results against the eventual REAL pointers,
 * and separately revalidate the unmodified reads before completing its bundle.
 */
export async function createPrivateLocalePublicationOverlay(db:DbRunner,tenant:string,siteHash:string,hashes:unknown){
    const requested=z.array(hash).max(20000).parse(hashes);
    if(!requested.length)return ()=>null;
    const planned=new Map<string,string>();
    await mapLimit(requested,async digest=>{
        const release=await readHomepageRelease(db,tenant,digest);
        if(!release||release.siteHash!==siteHash)throw Error('private_locale_source_mismatch');
        const key=await activeKey(release.locale,release.path);
        const current=await readHomepagePointer(db,tenant,release.locale,release.path);
        if(planned.has(key))throw Error('private_locale_duplicate');
        planned.set(key,JSON.stringify(current?.hash===digest?current:{hash:digest,generation:(current?.generation??0)+1}));
    });
    const registryRows=await db.query('SELECT key,value FROM settings WHERE tenant_slug = ? AND (key LIKE ? OR key LIKE ?) ORDER BY key',[tenant,HOMEPAGE_ACTIVE_PREFIX+'%',SURFACE_ACTIVE_PREFIX+'%']);
    const registry=new Map(registryRows.map(row=>[String(row.key),row]));
    for(const [key,value] of planned)registry.set(key,{key,value});
    const ordered=[...registry].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,row])=>row);
    return (sql:string,params:unknown[],rows:Record<string,unknown>[]):Record<string,unknown>[]|null=>{
        if(params[0]!==tenant)return null;
        const registryParams=params[1]===HOMEPAGE_ACTIVE_PREFIX+'%'&&params[2]===SURFACE_ACTIVE_PREFIX+'%';
        if(registryParams&&sql==='SELECT COUNT(*) AS n FROM settings WHERE tenant_slug = ? AND (key LIKE ? OR key LIKE ?)'&&params.length===3)return [{n:ordered.length}];
        if(registryParams&&sql==='SELECT key,value FROM settings WHERE tenant_slug = ? AND (key LIKE ? OR key LIKE ?) ORDER BY key LIMIT ? OFFSET ?'&&params.length===5)return ordered.slice(Number(params[4]),Number(params[4])+Number(params[3]));
        if(sql==='SELECT value FROM settings WHERE tenant_slug = ? AND key = ?'&&params.length===2){
            const value=planned.get(String(params[1]));return value===undefined?null:[{value}];
        }
        if(sql==='SELECT key,value FROM settings WHERE tenant_slug = ? AND key >= ? AND key < ? ORDER BY key'&&params.length===3){
            const matches=[...planned].filter(([key])=>key>=String(params[1])&&key<String(params[2]));
            if(!matches.length)return null;
            const result=new Map(rows.map(row=>[String(row.key),row]));
            for(const [key,value] of matches)result.set(key,{key,value});
            return [...result].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,row])=>row);
        }
        return null;
    };
}
