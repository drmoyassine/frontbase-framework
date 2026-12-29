import {teamGrants} from '../team-policy.js';
import {stableStringify} from '@frontbase/compiler/manifest';
import {z} from 'zod';
import type {Hono} from 'hono';
import type {DbRunner} from '@frontbase/edge-infra';
import type {ConsoleAuthVars} from '../../mw/auth.js';
import type {PageLayoutData} from '@frontbase/edge-core';
import {validateDetailBindings} from '@frontbase/edge-core';
import {directorySources,sitePageReferenceSchema,liveViewBindings,bookingPaletteSchema} from '@frontbase/edge-core/directory/configuration';
import {PagesStore} from '../pages-store.js';
import {SiteConfigurationStore} from '../site-configuration-store.js';
import {LiveLayoutPublicationStore,liveLayoutPublicationSchema} from '../live-layout-publication.js';
import {consoleDataAdministrator,protectPublishedLiveSource} from '../published-live-access.js';
import {TranslationGenerationStore} from '../translation-generation.js';
import {liveLayoutReader,resolveDirectoryViewScope,type LiveLayoutHost} from '../live-layout-reader.js';
import {renderLiveLayoutPublication} from '../live-layout-serving.js';
import {publicationBindingDiagnostics,publicationUploadIssues} from '../publication-binding-diagnostics.js';
import {publishedLiveQuery} from '../published-live-query.js';

const hash=z.string().regex(/^[a-f0-9]{64}$/);
const prepare=z.object({baseHash:hash.optional(),pageIds:z.array(z.string().uuid()).max(1000),locales:z.array(z.string()).min(1).max(40),expectedConfigurationRevision:z.number().int().positive(),institutionRoutesOnly:z.literal(true).optional(),recordRoutesOnly:z.enum(['institution','program']).optional()}).strict()
    .refine(input=>!(input.institutionRoutesOnly&&input.recordRoutesOnly)
        &&(input.institutionRoutesOnly||input.recordRoutesOnly?!!input.baseHash&&input.pageIds.length===0:input.pageIds.length>0));
const publish=z.object({hash,expected:z.object({hash,generation:z.number().int().positive()}).strict().nullable()}).strict();

/** Publishing stores structure only. Data and translation heads are read at request time. */
export function registerLiveLayoutPublicationRoutes(app:Hono<{Variables:ConsoleAuthVars}>,db:DbRunner,now:()=>string,host:LiveLayoutHost){
    app.use('/api/project/live-layout/*',async(c,next)=>{
        c.header('Cache-Control','no-store');
        if(!consoleDataAdministrator(c.get('principal'))&&!teamGrants((c.get('principal').user as {role?:string})?.role).includes('p'))return c.json({detail:'Administrator access required'},403);
        await next();
    });
    app.get('/api/project/live-layout/',async c=>{
        const active=await new LiveLayoutPublicationStore(db,c.get('tenant')).activeForServing();
        const draft=await new SiteConfigurationStore(db,c.get('tenant')).get();
        const generation=await new TranslationGenerationStore(db,c.get('tenant')).get();
        const source=draft?.configuration.site.locale??'en';
        return c.json({pointer:active?.pointer??null,mode:active?'live':null,pageIds:active?[...active.layout.templates,...active.layout.staticPages].map(page=>page.pageId):[],locales:active?.layout.locales??[source],availableLocales:[...new Set([source,...generation.configuration?.targetLocales??[],...active?.layout.locales??[]])]});
    });
    app.get('/api/project/live-layout/records/:id/',async c=>{
        const offset=Number(c.req.query('offset')??0);
        const q=(c.req.query('q')??'').trim();
        const recordIds=c.req.queries('id');
        if(!Number.isSafeInteger(offset)||offset<0||offset>=20000||q.length>100
            ||recordIds&&(recordIds.length>48||recordIds.some(id=>!/^[^\s:]{1,128}$/.test(id))))return c.json({detail:'Invalid record search'},422);
        const owner=c.get('tenant');
        try {
            const active=await new LiveLayoutPublicationStore(db,owner).activeForServing();
            const template=active?.layout.templates.find(page=>page.pageId===c.req.param('id'));
            if(!active||!template)return c.json({detail:'Published template unavailable'},404);
            const limit=recordIds?.length??Math.min(25,active.layout.configuration.browsing.pageSize);
            const reader=await liveLayoutReader(host,owner,active.layout,publishedLiveQuery(request=>app.fetch(request)));
            try {
                const role=template.role==='editorial'?'page':template.role;
                const query=reader.queries['directory.'+role+'.routes'];
                if(!query)return c.json({detail:'This page has no record URLs'},404);
                const rows=await query.execute({offset,limit,includeRouteTitle:true,...(q?{q}:{}),...(recordIds?{recordIds}:{})},{tenant:owner});
                const records=rows.slice(0,limit).flatMap(row=>typeof row.originalPath==='string'&&row.id!=null?[{id:String(row.id),path:row.originalPath,title:typeof row.title==='string'?row.title:undefined}]:[]);
                return c.json({records,nextOffset:!recordIds&&rows.length>limit&&offset+limit<20000?offset+limit:null});
            } finally {await reader.close?.();}
        } catch {return c.json({detail:'Published record URLs are unavailable. Try again.'},503);}
    });
    app.get('/api/project/live-layout/render/',async c=>{
        try{
            const id=hash.parse(c.req.query('hash')),path=c.req.query('path')??'/';
            const paletteInput=c.req.query('palette');
            if(paletteInput!==undefined&&paletteInput.length>512)return c.json({detail:'Invalid preview palette'},422);
            const previewPalette=paletteInput===undefined?undefined:bookingPaletteSchema.parse(JSON.parse(paletteInput));
            if(path.length>2048||!path.startsWith('/')||path.startsWith('//')||/[\\\u0000-\u0020]/.test(path))return c.json({detail:'Invalid preview path'},422);
            const url=new URL(path,c.req.url);if(url.origin!==new URL(c.req.url).origin)return c.json({detail:'Invalid preview path'},422);
            const release=await new LiveLayoutPublicationStore(db,c.get('tenant')).open(id);if(!release)return c.json({detail:'Prepared layout not found'},404);
            const response=await renderLiveLayoutPublication(db,c.get('tenant'),new Request(url,{headers:c.req.raw.headers}),{host,liveQuery:publishedLiveQuery(request=>app.fetch(request)),prepared:{pointer:{hash:id,generation:1},...release},previewPalette});
            if(!response)return c.json({detail:'Prepared page unavailable'},404);
            const headers=new Headers(response.headers);headers.set('X-Robots-Tag','noindex, nofollow');
            return new Response(response.body,{status:response.status,headers});
        }catch{return c.json({detail:'Prepared page unavailable'},422);}
    });
    for(const action of ['prepare','publish'] as const)app.post('/api/project/live-layout/'+action+'/',async c=>{
        const reader=c.req.raw.body?.getReader(),decoder=new TextDecoder();let text='',size=0;
        if(reader){while(true){const chunk=await reader.read();if(chunk.done)break;size+=chunk.value.byteLength;if(size>65536){await reader.cancel();return c.json({detail:'Request is too large'},413);}text+=decoder.decode(chunk.value,{stream:true});}text+=decoder.decode();}
        let input:unknown;try{input=JSON.parse(text);}catch{return c.json({detail:'Invalid request'},422);}
        const owner=c.get('tenant'),store=new LiveLayoutPublicationStore(db,owner);
        const readResource=async(path:string)=>{
            const headers=new Headers();for(const name of ['cookie','authorization']){const value=c.req.header(name);if(value)headers.set(name,value);}
            const response=await app.fetch(new Request(new URL(path,c.req.url),{headers}));if(!response.ok)throw Error('binding_resource_unavailable');return response.json();
        };
        try{
            if(action==='publish'){
                const parsed=publish.safeParse(input);if(!parsed.success)return c.json({detail:'Invalid publication request'},422);
                const layout=await store.get(parsed.data.hash);if(!layout)return c.json({detail:'Prepared layout not found'},404);
                const uploadIssues=await publicationUploadIssues([...layout.templates,...layout.staticPages].map(page=>({pageId:page.pageId,layout:page.layout as unknown as PageLayoutData})),readResource);
                if(uploadIssues.length)return c.json({detail:'Resolve the listed upload security settings before publishing.',code:'publication_elements_incomplete',elementIssues:uploadIssues},422);
                try{
                    const viewScope=await resolveDirectoryViewScope(host,owner,layout.configuration);
                    for(const page of [...layout.templates,...layout.staticPages]){
                        if(JSON.stringify(page.layout).includes('record.columns.'))
                            validateDetailBindings(page.layout as unknown as PageLayoutData,viewScope?.selectedBindingColumns);
                    }
                }
                catch{return c.json({detail:'A detail layout Saved View changed. Check its source table and schema, then review again.',code:'detail_view_mismatch'},422);}
                const sources=new Set([layout.configuration.datasourceId,...[...layout.templates,...layout.staticPages].flatMap(page=>liveViewBindings(page.layout as unknown as PageLayoutData).map(binding=>binding.dataSourceId))]);
                for(const source of sources)if(source!=='frontbase:publication')await protectPublishedLiveSource(db,owner,source,now());
                const pointer=await store.publish(parsed.data.hash,parsed.data.expected,now());
                return pointer?c.json({pointer,mode:'live'}):c.json({detail:'Publication changed. Review the current layout before retrying.'},409);
            }
            const parsed=prepare.safeParse(input);if(!parsed.success)return c.json({detail:'Invalid layout request'},422);
            const draft=await new SiteConfigurationStore(db,owner).get();
            if(!draft||draft.revision!==parsed.data.expectedConfigurationRevision)return c.json({detail:'Configuration changed. Reload and review.'},409);
            const routeRole=parsed.data.recordRoutesOnly??(parsed.data.institutionRoutesOnly?'institution':undefined);
            if(routeRole){
                const previous=await store.activeForServing();
                if(!previous||previous.pointer.hash!==parsed.data.baseHash)return c.json({detail:'The published layout changed. Review again.'},409);
                if(!previous.layout.templates.some(page=>page.role===routeRole))return c.json({detail:`Publish a ${routeRole} detail layout before reviewing its routes.`},422);
                const saved=draft.configuration;
                const active=previous.layout.configuration;
                const savedSources=directorySources(saved),activeSources=directorySources(active);
                const sourceChanged=(role:'institution'|'program')=>stableStringify(savedSources[role])!==stableStringify(activeSources[role])||saved.detailViews?.[role]!==active.detailViews?.[role];
                if(saved.datasourceId!==active.datasourceId||sourceChanged(routeRole)||routeRole==='program'&&sourceChanged('institution'))
                    return c.json({detail:'A route source has pending changes. Review them in the site publication first.'},409);
                const routeKey=routeRole==='institution'?'institutionSlug':'programSlug';
                const routes={...active.routes};
                const route=saved.routes[routeKey];
                if(route)routes[routeKey]=route;
                else delete routes[routeKey];
                const configuration={...active,routes};
                const prefix=routeRole==='institution'?route?.pattern.split('/')[1]:undefined;
                if(prefix&&[...previous.layout.locales,'api','frontbase-admin','health','static','assets','_frontbase'].includes(prefix))
                    return c.json({detail:'Choose a route outside the language and system URL prefixes.'},422);
                if(route){
                    const routeReader=await liveLayoutReader(host,owner,{...previous.layout,configuration},publishedLiveQuery(request=>app.fetch(request)));
                    try {
                        await routeReader.queries[`directory.${routeRole}.routes`]!.execute({limit:1},{tenant:owner});
                    } catch {
                        return c.json({detail:`The slug field could not be read from the configured ${routeRole} source.`},422);
                    } finally {await routeReader.close?.();}
                }
                const id=await store.prepareRecordRoutes(previous.pointer.hash,configuration,now());
                return c.json({hash:id,mode:'live',pageCount:previous.layout.templates.length+previous.layout.staticPages.length});
            }
            if(new Set(parsed.data.pageIds).size!==parsed.data.pageIds.length)return c.json({detail:'Duplicate page'},422);
            let viewScope;
            try{viewScope=await resolveDirectoryViewScope(host,owner,draft.configuration);}
            catch{return c.json({detail:'A detail layout Saved View is unavailable or uses a different source table or schema. Update its Builder binding.',code:'detail_view_mismatch'},422);}
            const baseHash=parsed.data.baseHash;
            const previous=baseHash?await store.active():null;
            if(baseHash){
                if(previous?.pointer.hash!==baseHash)return c.json({detail:'The published layout changed. Review again.'},409);
                if(parsed.data.pageIds.length!==1)return c.json({detail:'Select one saved page.'},422);
                if(stableStringify(previous.layout.configuration)!==stableStringify(draft.configuration))
                    return c.json({detail:'Shared settings have changed. Review the site publication in Pages before publishing an individual layout.'},409);
            }
            const pages=new PagesStore(db,owner),templates:unknown[]=[],staticPages:unknown[]=[];
            const authoredPages:{pageId:string;layout:PageLayoutData}[]=[];
            for(const id of parsed.data.pageIds){
                const page=await pages.get(id);if(!page||page.deleted_at||!page.is_public)return c.json({detail:'Page is not available for publication'},422);
                const layout=JSON.parse(page.layout_data),base={pageId:id,title:page.title??page.name,description:page.description??'',layout};
                authoredPages.push({pageId:id,layout});
                const reference=sitePageReferenceSchema.safeParse(layout.root?.siteConfiguration);
                if(reference.success)templates.push({...base,role:reference.data.role});
                else if(layout.root?.siteConfiguration!==undefined)return c.json({detail:'Invalid template reference'},422);
                else staticPages.push({...base,originalPath:page.is_homepage?'/':'/'+page.slug.replace(/^\/+|\/+$/g,'')+'/'});
            }
            const elementIssues=await publicationUploadIssues(authoredPages,readResource);
            if(!elementIssues.length)elementIssues.push(...await publicationBindingDiagnostics(authoredPages,readResource,draft.configuration));
            if(elementIssues.length)return c.json({detail:'Resolve the listed element bindings before publishing.',code:'publication_elements_incomplete',elementIssues},422);
            if(previous){
                const selected=parsed.data.pageIds[0];
                for(const [saved,pending] of [[previous.layout.templates,templates],[previous.layout.staticPages,staticPages]] as const){
                    const replacement=pending.pop();
                    for(const page of saved){
                        if(page.pageId!==selected)pending.push(page);
                        else if(replacement)pending.push(replacement);
                    }
                    if(replacement&&!saved.some(page=>page.pageId===selected))pending.push(replacement);
                }
            }
            const layout=liveLayoutPublicationSchema.parse({schemaVersion:3,runtimeVersion:'live-layout-v1',configuration:draft.configuration,templates,staticPages,locales:previous?.layout.locales??parsed.data.locales});
            const institutionColumns=new Set<string>(),programColumns=new Set<string>();
            for(const page of [...layout.templates,...layout.staticPages])if(JSON.stringify(page.layout).includes('record.columns.')){
                const used=validateDetailBindings(page.layout as unknown as PageLayoutData,viewScope?.selectedBindingColumns);
                for(const name of used.institution)institutionColumns.add(name);
                for(const name of used.program)programColumns.add(name);
            }
            const id=await store.prepare({...layout,...(institutionColumns.size?{institutionBindingColumns:[...institutionColumns].sort()}: {}),
                ...(programColumns.size?{programBindingColumns:[...programColumns].sort()}: {})},now());
            return c.json({hash:id,mode:'live',pageCount:templates.length+staticPages.length});
        }catch{return c.json({detail:'Layout publication could not be completed. Check its bindings and configuration.'},422);}
    });
}

/** After migration, legacy captures are history only; never prepare or activate them again. */
export function registerSnapshotRetirement(app:Hono<{Variables:ConsoleAuthVars}>,db:DbRunner){
    const roots=['/api/project/site-configuration/publication/','/api/project/translation-batches/homepage/'];
    for(const root of roots)app.use(root+'*',async(c,next)=>{
        if(!consoleDataAdministrator(c.get('principal'))&&!teamGrants((c.get('principal').user as {role?:string})?.role).includes('p'))return next();
        const action=new URL(c.req.url).pathname.slice(root.length);
        if(['state/','history/','versions/'].includes(action)&&c.req.method==='GET')return next();
        if(root.includes('site-configuration')&&action==='read/'&&c.req.method==='POST')return next();
        const active=await new LiveLayoutPublicationStore(db,c.get('tenant')).activeForServing();
        if(!active)return next();
        c.header('Cache-Control','no-store');
        if(root.includes('homepage')&&action==='workspace/'&&c.req.method==='GET')return c.json({mode:'live',locales:active.layout.locales,sourceLocale:active.layout.configuration.site.locale});
        return c.json({code:'snapshot_publication_retired',detail:'This site serves current records and translations. Publish layout changes from the builder; edit translated text on the page. Data edits do not need republishing.'},410);
    });
}
