import {z} from 'zod';
import {bodyLimit} from 'hono/body-limit';
import {applyLayoutDraftOperation,inlineTemplateSchema,layoutDraftTiles} from '@frontbase/edge-core';
import type {Hono} from 'hono';
import type {DbRunner} from '@frontbase/edge-infra';
import type {ConsoleAuthVars} from '../../mw/auth.js';
import type {PageLayoutData} from '@frontbase/edge-core';
import {PagesStore} from '../pages-store.js';
import {resolveReviewedSitePublication} from '../site-publication-serving.js';
import {resolveHomepageLanguageRequest,localizedListRequest} from '../translation-homepage-serving.js';
import {publicationListResponse} from '../publication-list-source.js';
import {resolveAppMenuLayout,readPublicSiteName} from '../menus-runtime.js';
import {SiteConfigurationStore} from '../site-configuration-store.js';
import {TranslationGenerationStore} from '../translation-generation.js';
import {copyDisplayLayout,copyFields,FrontendCopyStore,frontendEditorAllowed,projectFrontendCopy} from '../frontend-copy.js';
import {publicationHash} from '../publication-hash.js';
import {translationDisplayText} from '../translation-inputs.js';
import {publishedLiveQuery} from '../published-live-query.js';
import {publishFrontendTranslationEdits,readHomepagePointer} from '../translation-homepage.js';
import type {TranslationBatchHost} from '../translation-batches.js';
import {commitFrontendRecordEdits,prepareFrontendRecordEdit} from '../frontend-records.js';
import {applyBlockVersion} from '@frontbase/edge-core/block-versions';
import {publicationPathSchema,publicationTemplateSchema} from '@frontbase/edge-core/directory/publication';
import {resolveLiveLayoutSurface,renderLiveLayoutPublication} from '../live-layout-serving.js';
import {writeLiveRecordTranslations} from '../live-translation.js';
import {isFrontendLiquidVariable} from './variables.js';

const pathSchema=z.string().min(1).max(2048).refine(value=>value.startsWith('/')&&!value.startsWith('//')&&!/[\\#\u0000-\u0020]/.test(value));
const selectionSchema=z.array(z.object({componentId:z.string().min(1).max(200),versionId:z.string().min(1).max(128),ids:z.array(z.string().min(1).max(160)).min(1).max(100)}).strict()).max(8);
const saveSchema=z.object({path:pathSchema,token:z.string().regex(/^[a-f0-9]{64}$/),operationId:z.string().uuid(),selection:selectionSchema.optional(),entries:z.array(z.object({id:z.string().regex(/^[a-f0-9]{64}$/),text:z.string().min(1).max(12000)}).strict()).min(1).max(100)}).strict();
const tileId=z.string().min(1).max(200);
const canvasInput=z.object({path:publicationPathSchema,pageId:z.string().uuid(),layout:publicationTemplateSchema.shape.layout}).strict();
const viewport=z.enum(['desktop','tablet','mobile']);
const styleOperation={kind:z.literal('style'),id:tileId,viewport};
const draftIdentity={path:pathSchema,pageId:tileId,revision:z.string().regex(/^[a-f0-9]{64}$/)};
const draftInput=z.union([z.object({
    ...draftIdentity,checkpoint:z.boolean().optional(),
    operations:z.array(z.union([
        z.object({kind:z.literal('delete'),id:tileId}).strict(),
        z.object({kind:z.literal('move'),id:tileId,siblingId:tileId,placement:z.enum(['before','after'])}).strict(),
        z.object({kind:z.literal('resize'),id:tileId,viewport,width:z.number().min(1).max(100)}).strict(),
        z.object({kind:z.literal('match'),id:tileId,viewport,width:z.number().min(1).max(100),offset:z.number().min(0).max(99)}).strict(),
        z.object({kind:z.literal('text'),id:tileId,value:z.string().max(12000)}).strict(),
        z.object({kind:z.literal('compose'),id:tileId,parts:inlineTemplateSchema}).strict(),
        z.object({kind:z.literal('variable'),id:tileId,position:z.enum(['before','after']),path:z.string().max(110).nullable()}).strict(),
        z.object({...styleOperation,property:z.enum(['horizontalAlign','textAlign']),value:z.enum(['left','center','right'])}).strict(),
        z.object({...styleOperation,property:z.literal('fontWeight'),value:z.enum(['400','700'])}).strict(),
        z.object({...styleOperation,property:z.literal('fontStyle'),value:z.enum(['normal','italic'])}).strict(),
        z.object({kind:z.literal('emphasis'),id:tileId,phrase:z.string().min(1).max(240),mark:z.enum(['bold','italic']),enabled:z.boolean(),
            prefix:z.string().min(1).max(40).optional(),suffix:z.string().min(1).max(40).optional()}).strict(),
    ])).min(1).max(50),
}).strict(),z.object({...draftIdentity,restoreVersionId:z.string().uuid()}).strict()]);
export function sameEditorOrigin(request:Request):boolean{
    try{const raw=request.headers.get('origin');if(!raw)return false;const origin=new URL(raw),target=new URL(request.url);
        // TLS-terminating self-host proxies retain Host but deliver HTTP internally. Permit only
        // that scheme upgrade on the exact host/port; never trust arbitrary forwarded headers.
        return raw===origin.origin&&origin.host===target.host&&(origin.protocol===target.protocol||origin.protocol==='https:'&&target.protocol==='http:');
    }catch{return false;}
}
export async function frontendSourceLocale(db:DbRunner,owner:string){return (await new TranslationGenerationStore(db,owner).get()).configuration?.sourceLocale??(await new SiteConfigurationStore(db,owner).get())?.configuration.site.locale??'en';}
export async function projectSourceFrontendCopy(db:DbRunner,owner:string,pageId:string,layout:PageLayoutData){
    if(!(await new FrontendCopyStore(db,owner).read()).catalog)return {layout,hash:null};
    return projectFrontendCopy(db,owner,pageId,layout,await frontendSourceLocale(db,owner));
}
/** Same public resolver as serving, no draft preview, fabricated owner or credential elevation. */
export async function frontendCopySurface(app:Hono<{Variables:ConsoleAuthVars}>,db:DbRunner,owner:string,request:Request,path:string,selection?:z.infer<typeof selectionSchema>,host?:TranslationBatchHost){
    pathSchema.parse(path);const url=new URL(path,request.url);
    if(url.origin!==new URL(request.url).origin||/^\/(?:api|frontbase-admin|frontbase-setup|builder|static|assets)(?:\/|$)/i.test(url.pathname))throw Error('page_unavailable');
    const pageRequest=new Request(url,{headers:request.headers}),live=publishedLiveQuery(value=>app.fetch(value));
    const liveSurface=host?await resolveLiveLayoutSurface(db,owner,pageRequest,{host,liveQuery:live}):null;
    const localized=liveSurface?null:await resolveHomepageLanguageRequest(db,owner,pageRequest,live);
    const sourceLocale=liveSurface?.sourceLocale??await frontendSourceLocale(db,owner);
    let layout:PageLayoutData,pageId:string,locale=localized?.kind==='page'?localized.locale:sourceLocale,version:string;
    if(localized?.kind==='redirect')throw Error('page_redirect');
    const reviewed=liveSurface||localized?.kind==='page'?null:await resolveReviewedSitePublication(db,owner,pageRequest,null,live);
    if(liveSurface){layout=liveSurface.layout;pageId=liveSurface.pageId;locale=liveSurface.locale;version=liveSurface.version;}
    else if(localized?.kind==='page'||reviewed?.status==='resolved'){
        const result=localized?.kind==='page'?localized.resolved:reviewed?.status==='resolved'?reviewed.result:null;
        if(!result)throw Error('page_unavailable');layout=result.page.layout as unknown as PageLayoutData;version=result.version;pageId=result.sourcePageId;
    }else{
        if(reviewed?.status!=='inactive')throw Error('page_unavailable');
        const pages=new PagesStore(db,owner),page=url.pathname==='/'?await pages.homepage():await pages.getBySlug(decodeURIComponent(url.pathname.replace(/^\/|\/$/g,'')));
        if(!page||!page.is_published)throw Error('page_unavailable');
        layout=await resolveAppMenuLayout(db,owner,JSON.parse(page.layout_data),url.pathname,{authenticated:false},await readPublicSiteName(db,owner),page.id);
        pageId=page.id;version=page.content_hash??await publicationHash(page.layout_data);
    }
    layout=copyDisplayLayout(layout);
    if(selection?.length){
        const localizedRead=liveSurface?null:await localizedListRequest(db,owner,url.pathname,live);
        for(const item of selection){
            if(new Set(item.ids).size!==item.ids.length)throw Error('duplicate_record_selection');
            const headers=new Headers(request.headers);headers.set('X-Frontbase-List',encodeURIComponent(JSON.stringify({componentId:item.componentId,versionId:item.versionId,page:0,pageSize:item.ids.length,sortColumn:'id',direction:'asc',filters:[{column:'id',op:'in',value:item.ids}]})));
            const response=liveSurface?await renderLiveLayoutPublication(db,owner,new Request(url,{headers}),{host:host!,liveQuery:live}):await publicationListResponse(db,owner,new Request(url,{headers}),null,localizedRead??undefined,live);
            if(!response?.ok)throw Error('record_selection_unavailable');const result=await response.json() as {rows:Record<string,unknown>[]};
            if(!Array.isArray(result.rows)||result.rows.length!==item.ids.length||result.rows.some(row=>!item.ids.includes(String(row.id))))throw Error('record_selection_unavailable');
            let installed=false;const visit=(nodes:typeof layout.content)=>{for(const node of nodes){if(node.id===item.componentId){const effective=applyBlockVersion(node,item.versionId);if(!effective.props?.binding)throw Error('record_binding_required');if(item.versionId==='default')node.props={...node.props,initialRows:result.rows};else{const version=node.versions?.find(version=>version.id===item.versionId);if(!version)throw Error('record_version_unavailable');version.overrides.props={...version.overrides.props,initialRows:result.rows};}installed=true;}if(node.children)visit(node.children);for(const version of node.versions??[])if(version.overrides.children)visit(version.overrides.children as typeof nodes);}};visit(layout.content);if(!installed)throw Error('record_selection_unavailable');
        }
    }
    const store=new FrontendCopyStore(db,owner),current=await store.read(),fields=(await copyFields(pageId,layout,locale,current.catalog,true,locale===sourceLocale)).map(field=>liveSurface&&field.record?{...field,current:field.text}:field);
    const translationHash=localized?.kind==='page'?localized.releaseHash:null;
    const token=await publicationHash({owner,path,locale,version,translationHash,copy:current.hash,fields:fields.map(field=>[field.id,field.source,field.current])});
    return {store,current,fields,token,pageId,locale,sourceLocale,version,translationHash,layout,liveData:!!liveSurface};
}
export function registerFrontendEditRoutes(app:Hono<{Variables:ConsoleAuthVars}>,db:DbRunner,now:()=>string,translationHost:TranslationBatchHost){
    app.use('/api/frontend-edit/*',async(c,next)=>{
        c.header('Cache-Control','no-store');c.header('X-Robots-Tag','noindex, nofollow');
        if(!frontendEditorAllowed(c.get('principal')?.user))return c.json({detail:'Frontend editing is unavailable'},403);
        if(c.req.method!=='GET'&&(!sameEditorOrigin(c.req.raw)||c.req.header('x-frontbase-editor')!=='1'||c.req.header('sec-fetch-site')==='cross-site'))return c.json({detail:'Same-origin editor request required'},403);
        return next();
    });
    async function draft(owner:string,request:Request,path:string) {
        const url=new URL(path,request.url);
        const surface=await resolveLiveLayoutSurface(db,owner,new Request(url,{headers:request.headers}),{host:translationHost,bindingEditor:true,liveQuery:publishedLiveQuery(input=>app.fetch(input))}).catch(()=>null);
        // Compatibility pages can serve their mutable row directly. Layout
        // editing requires the independent live publication and draft stores.
        if(!surface)return null;
        const pages=new PagesStore(db,owner);
        const page=await pages.get(surface.pageId);
        if(!page||page.deleted_at||page.is_published)return null;
        const layout=JSON.parse(page.layout_data) as PageLayoutData;
        const projected=new Map<string,PageLayoutData['content'][number]>();
        const visit=(nodes:PageLayoutData['content'],fn:(node:PageLayoutData['content'][number])=>void)=>{for(const node of nodes){fn(node);if(node.children)visit(node.children,fn);}};
        visit(surface.layout.content,node=>projected.set(node.id,node));
        const compositionValues:Record<string,string>=Object.fromEntries(Object.entries(surface.lists??{}).map(([alias,{count}])=>['lists.'+alias+'.count',String(count)]));
        visit(layout.content,node=>{
            const rendered=projected.get(node.id);
            if(node.props?.directoryResultCount===true&&typeof node.props.directoryResultsFor==='string'&&typeof rendered?.props?.text==='string'&&/^\d+$/.test(rendered.props.text))
                compositionValues['query.'+node.props.directoryResultsFor+'.total']=rendered.props.text;
        });
        const detailValues=Object.fromEntries(Object.entries(surface.detailValues??{}).filter(([,value])=>value!=null)
            .map(([column,value])=>['record.columns.'+column,String(value)]));
        const publishedTiles=surface.authored?layoutDraftTiles(surface.authored):[];
        const omitted=(current:PageLayoutData)=>{
            const ids=new Set<string>();
            visit(current.content,node=>ids.add(node.id));
            return publishedTiles.filter(tile=>!ids.has(tile.id)).map(tile=>tile.elementId);
        };
        return {pages,page,layout,omitted,revision:await publicationHash(page.layout_data),source:surface.locale===surface.sourceLocale,
            compositionValues,detailRole:surface.detailRole,detailValues,detailColumns:surface.detailColumns};
    }
    app.post('/api/frontend-edit/canvas-preview/',bodyLimit({maxSize:512*1024}),async c=>{
        const input=canvasInput.safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return c.json({detail:'Invalid record preview'},422);
        const {path,pageId,layout}=input.data;
        const url=new URL(path,c.req.url);
        if(url.origin!==new URL(c.req.url).origin || url.search)return c.json({detail:'Invalid record preview URL'},422);
        const surface=await resolveLiveLayoutSurface(db,c.get('tenant'),new Request(url),{
            host:translationHost,liveQuery:publishedLiveQuery(value=>app.fetch(value)),previewDraft:{pageId,layout:layout as unknown as PageLayoutData},
        }).catch(()=>null);
        if(!surface)return c.json({detail:'This live record could not be loaded for the current layout.'},422);
        return c.json({layout:surface.layout,locale:surface.locale});
    });
    app.get('/api/frontend-edit/layout-draft/',async c=>{
        const path=pathSchema.safeParse(c.req.query('path'));
        if(!path.success)return c.json({detail:'Invalid page path'},400);
        const result=await draft(c.get('tenant'),c.req.raw,path.data);
        if(!result)return c.json({detail:'No separate layout draft is available for this page'},409);
        return c.json({pageId:result.page.id,revision:result.revision,source:result.source,omitted:result.omitted(result.layout),tiles:layoutDraftTiles(result.layout,result.detailColumns),compositionValues:result.compositionValues,detailRole:result.detailRole,detailValues:result.detailValues});
    });
    app.put('/api/frontend-edit/layout-draft/',bodyLimit({maxSize:24000}),async c=>{
        const input=draftInput.safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return c.json({detail:'Invalid layout changes'},400);
        const {path,pageId,revision}=input.data;
        const result=await draft(c.get('tenant'),c.req.raw,path);
        if(!result||result.page.id!==pageId||result.revision!==revision)return c.json({detail:'The layout draft changed. Reload before saving.'},409);
        let layout=result.layout, restoreVersionId:string|undefined;
        let exactLayout:string|undefined;
        if('restoreVersionId' in input.data){
            const previous=await result.pages.getVersion(input.data.restoreVersionId);
            if(!previous||previous.page_id!==pageId||previous.label!=='Before frontend layout edit')return c.json({detail:'Draft checkpoint not found'},404);
            exactLayout=previous.layout_data;
            layout=JSON.parse(exactLayout) as PageLayoutData;
        }else{
            for(const operation of input.data.operations){
                if(operation.kind==='text'&&!result.source||operation.kind==='variable'&&operation.path!==null&&
                    !operation.path.startsWith('record.')&&!isFrontendLiquidVariable(operation.path)||operation.kind==='compose'&&
                    operation.parts.some(part=>'variable' in part&&!/^(record|query|lists)\./.test(part.variable)&&!isFrontendLiquidVariable(part.variable)))
                    return c.json({detail:'The text or variable is unavailable in this layout'},422);
                const changed=applyLayoutDraftOperation(layout,operation,result.detailColumns);
                if(!changed)return c.json({detail:'This change is unavailable for the selected element'},422);
                layout=changed;
            }
            if(layout===result.layout)return c.json({pageId,revision,source:result.source,omitted:result.omitted(layout),tiles:layoutDraftTiles(layout,result.detailColumns),compositionValues:result.compositionValues,detailRole:result.detailRole,detailValues:result.detailValues});
            if(input.data.checkpoint)restoreVersionId=(await result.pages.snapshot(pageId,result.page.layout_data,result.page.content_hash,'Before frontend layout edit',now())).id;
        }
        const saved=await result.pages.setLayout(pageId,exactLayout??layout,now(),result.page.layout_data);
        if(!saved)return c.json({detail:'The layout draft changed. Reload before saving.'},409);
        return c.json({pageId,revision:await publicationHash(saved.layout_data),source:result.source,omitted:result.omitted(layout),tiles:layoutDraftTiles(layout,result.detailColumns),compositionValues:result.compositionValues,detailRole:result.detailRole,detailValues:result.detailValues,restoreVersionId});
    });
    app.get('/api/frontend-edit/inventory/',async c=>{
        try{const path=pathSchema.parse(c.req.query('path')),raw=c.req.query('selection');if(raw&&raw.length>16000)throw Error();const selection=raw?selectionSchema.parse(JSON.parse(raw)):undefined,s=await frontendCopySurface(app,db,c.get('tenant'),c.req.raw,path,selection,translationHost);
            return c.json({token:s.token,pageId:s.pageId,locale:s.locale,revision:s.current.hash,layoutDraft:s.liveData,fields:s.fields.map(field=>({id:field.id,blockId:field.blockId,versionId:field.versionId,path:field.path,text:field.current,label:field.label,...(field.sourceValue!==undefined?{sourceValue:field.sourceValue}:{}),...(field.record?{recordScope:JSON.stringify([field.record.connectionId,field.record.collection]),recordKey:String(field.record.key[0]?.value),fieldKey:field.fieldKey??field.path.at(-1),destination:s.locale===s.sourceLocale?'record':'record-translation'}:{destination:'ui-copy'})}))});
        }catch{return c.json({detail:'This page is unavailable for text editing'},409);}
    });
    app.post('/api/frontend-edit/save/',async c=>{
        if(c.req.header('content-type')?.split(';')[0]!=='application/json')return c.json({detail:'JSON editor request required'},415);
        const reader=c.req.raw.body?.getReader(),decoder=new TextDecoder();let raw='',size=0;
        try{if(!reader)throw Error();for(;;){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.byteLength;if(size>200000){await reader.cancel();return c.json({detail:'Too many text changes'},413);}raw+=decoder.decode(chunk.value,{stream:true});}raw+=decoder.decode();
            const body=saveSchema.parse(JSON.parse(raw));if(new Set(body.entries.map(entry=>entry.id)).size!==body.entries.length)throw Error();
            const s=await frontendCopySurface(app,db,c.get('tenant'),c.req.raw,body.path,body.selection,translationHost);
            if(s.token!==body.token)return c.json({detail:'Copy or source changed. Your edits are retained; reload before merging.',code:'copy_conflict'},409);
            const edits=body.entries.map(entry=>{const field=s.fields.find(field=>field.id===entry.id);if(!field)throw Error();return{field,text:translationDisplayText(field.text,entry.text)};});
            const actor=String((c.get('principal').user as {id?:string}).id??'');if(!actor)throw Error();
            const sourcePath=body.path.startsWith('/'+s.locale+'/')?body.path.slice(s.locale.length+1).split('?')[0]||'/':body.path.split('?')[0]!;
            const records=edits.filter(edit=>edit.field.record),copy=edits.filter(edit=>!edit.field.record);
            if(records.length&&copy.length)return c.json({detail:'Save page text and record fields separately. They use different databases.',code:'editor_atomic_destination_required'},422);
            if(records.length>1&&s.locale!==s.sourceLocale&&!s.liveData)return c.json({detail:'This older publication supports one record translation per save. Publish a live layout to save several together.',code:'editor_atomic_destination_required'},422);
            const prepared=[];
            if(s.locale===s.sourceLocale)for(const edit of records){
                let schema:string|undefined;
                const visit=(nodes:typeof s.layout.content)=>{for(const node of nodes){if(node.id===edit.field.blockId){const effective=applyBlockVersion(node,edit.field.versionId??'default');schema=(effective.props?.binding as any)?.sourceSchema;}if(node.children)visit(node.children);for(const version of node.versions??[])if(version.overrides.children)visit(version.overrides.children as typeof nodes);}};visit(s.layout.content);
                prepared.push(await prepareFrontendRecordEdit(translationHost,db,c.get('tenant'),edit.field,edit.text,schema));
            }
            if(!s.liveData&&records.length&&s.locale!==s.sourceLocale&&(!s.translationHash||(await readHomepagePointer(db,c.get('tenant'),s.locale,sourcePath))?.hash!==s.translationHash))throw Error('record_translation_release_required');
            // A detail-field edit needs the record on this page. Only edits of
            // projected list rows need the additional selection reads.
            const editedLists=new Set(records.filter(({field})=>field.path.includes('initialRows')).map(({field})=>field.blockId));
            const sourceSelection=body.selection?.filter(item=>editedLists.has(item.componentId));
            const additionalRecords=records.length&&s.locale!==s.sourceLocale?[...new Map((await frontendCopySurface(app,db,c.get('tenant'),c.req.raw,body.path.slice(s.locale.length+1)||'/',sourceSelection,translationHost)).fields.filter(field=>field.record&&records.some(edit=>edit.field.id===field.id)).map(field=>[field.id,field])).values()]:[];
            if(records.length&&s.locale!==s.sourceLocale&&additionalRecords.length!==records.length)throw Error('record_source_unavailable');
            const unique=new Map<string,typeof prepared[number]>();for(const edit of prepared){const key=JSON.stringify(edit.identity),prior=unique.get(key);if(prior&&JSON.stringify(prior.after)!==JSON.stringify(edit.after))throw Error('conflicting_record_edits');unique.set(key,edit);}
            const receiptKey='frontend_edit_operation:v1:'+body.operationId,receipt={version:1,token:body.token,actor,state:'saving',saved:[] as string[],entries:body.entries};
            if(records.length){const claimed=await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[c.get('tenant'),receiptKey,JSON.stringify(receipt),now()]);if(claimed!==1)throw Error('editor_operation_already_attempted');}
            if(unique.size){await commitFrontendRecordEdits([...unique.values()]);receipt.saved.push('source-record');}
            if(records.length&&s.locale!==s.sourceLocale){
                const verify=async()=>{const fresh=await frontendCopySurface(app,db,c.get('tenant'),c.req.raw,body.path.slice(s.locale.length+1)||'/',sourceSelection,translationHost);for(const field of additionalRecords)if(!fresh.fields.some(candidate=>candidate.id===field.id&&candidate.source===field.source))throw Error('record_source_changed');};
                if(s.liveData)await writeLiveRecordTranslations(translationHost,db,c.get('tenant'),s.pageId,s.sourceLocale,s.locale,records.map(edit=>({field:additionalRecords.find(field=>field.id===edit.field.id)!,current:edit.field.current,text:edit.text})),verify);
                else await publishFrontendTranslationEdits(translationHost,db,c.get('tenant'),c.req.raw,s.locale,sourcePath,s.translationHash!,records.map(edit=>({...edit.field,replacement:edit.text})),actor,now(),publishedLiveQuery(value=>app.fetch(value)),additionalRecords,verify);
                receipt.saved.push('record-translations');
            }
            // UI text, including a selected UI translation, belongs to active host state.
            if(copy.length)await s.store.save(s.current.hash,copy.map(edit=>({id:edit.field.id,locale:s.locale,source:edit.field.source,text:edit.text})),body.operationId,actor,now());
            if(records.length){
                receipt.state='complete';receipt.saved.push('complete');
                // The remote transaction has already committed. A local receipt
                // failure must not turn a confirmed write into an ambiguous save.
                await db.exec('UPDATE settings SET value=?,updated_at=? WHERE tenant_slug=? AND key=?',[JSON.stringify(receipt),now(),c.get('tenant'),receiptKey]).catch(()=>{});
            }
            return c.json({saved:edits.length,operationId:body.operationId});
        }catch(error){
            if(error instanceof Error&&error.message==='editor_atomic_destination_required')return c.json({detail:'Save one record at a time. This selection crosses transaction boundaries.',code:error.message},422);
            if(error instanceof Error&&error.message==='editor_atomic_conflict')return c.json({detail:'A field changed before the save. No fields were saved. Reload before merging your edits.',code:error.message},409);
            return c.json({detail:'Changes could not be confirmed. Keep your edits and reload in another tab before retrying.',code:'copy_not_confirmed'},409);
        }
    });
}
