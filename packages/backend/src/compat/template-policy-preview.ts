import {documentStructuredData} from './document-structured-data.js';
import {publicImage} from './live-document-seo.js';
import type {DbRunner} from '@frontbase/edge-infra';
import type {TemplatePolicy,TemplatePatch} from '@frontbase/edge-core/template-policy';
import {PagesStore} from './pages-store.js';
import {SitePublicationStore} from './site-publication-store.js';
import {templateUrlSettings} from './template-policy.js';
import {resolvePublicationVersionPage} from './site-publication-runtime.js';
import {publishedLiveQuery} from './published-live-query.js';
import {localizedListRequest} from './translation-homepage-serving.js';
import {freshLocalizedIndexTitles} from './site-publication-chunk-queries.js';
import {LiveLayoutPublicationStore} from './live-layout-publication.js';
import {renderLiveLayoutPublication} from './live-layout-serving.js';
import type {LiveLayoutHost} from './live-layout-reader.js';

/** Administrator-only draft preview through the actual publication renderer/adapters.
 * No activation, source writes, model calls or executable URLs from request input. */
export async function previewTemplateUrl(db:DbRunner,owner:string,pageId:string,input:{revision:string;policy:TemplatePolicy;identity:string;locale:string;path?:string},request:Request,execute:(request:Request)=>Response|Promise<Response>,host?:LiveLayoutHost){
    const liveRelease=host&&await new LiveLayoutPublicationStore(db,owner).activeForServing();
    if(host&&liveRelease){
        const page=await new PagesStore(db,owner).get(pageId);
        if(!page||page.deleted_at||page.content_hash!==input.revision)throw Error('template_changed');
        const path=input.path??(await templateUrlSettings(db,owner,pageId)).records.find(record=>record.identity===input.identity)?.path;
        if(!path||!liveRelease.layout.locales.includes(input.locale))throw Error('record_unavailable');
        const layout=JSON.parse(page.layout_data);
        layout.root={...layout.root,templatePolicy:input.policy};
        const url=new URL(request.url);
        url.pathname=(input.locale===liveRelease.layout.configuration.site.locale?'':'/'+input.locale)+path;
        url.search='';
        const result=await renderLiveLayoutPublication(db,owner,new Request(url),{host,liveQuery:publishedLiveQuery(execute),
            prepared:liveRelease,previewDraft:{pageId,layout},previewSeoIdentity:input.identity});
        if(!result?.ok)throw Error('preview_unavailable');
        return result.json();
    }
    const current=await templateUrlSettings(db,owner,pageId);if(current.revision!==input.revision)throw Error('template_changed');
    const record=current.records.find(row=>row.identity===input.identity);if(!record)throw Error('record_unavailable');
    const active=await new SitePublicationStore(db,owner).activeVersion();if(active?.artifact.schemaVersion!==2)throw Error('publication_required');
    const page=await new PagesStore(db,owner).get(pageId);if(!page||page.content_hash!==input.revision)throw Error('template_changed');
    const artifact=structuredClone(active.artifact),template=artifact.templates.find(template=>template.pageId===pageId);if(!template)throw Error('template_unavailable');
    const layout=JSON.parse(page.layout_data);layout.root={...layout.root,templatePolicy:input.policy};template.layout=layout;
    const live=publishedLiveQuery(execute),localized=input.locale!==current.locale?await localizedListRequest(db,owner,'/'+input.locale+record.path,live):null;
    const plan=localized?.catalog?{catalog:localized.catalog,titles:freshLocalizedIndexTitles(localized.catalog,new Map(artifact.index.map(row=>[`${row.collection}:${row.id}`,row.title])))}:undefined;
    const result=await resolvePublicationVersionPage(artifact,active.pointer.hash,owner,db,new Request(new URL(record.path,request.url),{headers:request.headers}),null,live,plan,input.locale);
    if(!result)throw Error('preview_unavailable');
    const canonical=new URL(input.locale===current.locale?record.path:'/'+input.locale+record.path,artifact.configuration.site.origin).href;
    const route=result.page.layout.root?.publicationRecordContext as {settings?:TemplatePatch}|undefined;
    const structuredData=documentStructuredData(route?.settings??{},{title:result.page.title,description:result.page.description,canonical,locale:input.locale,image:publicImage(result.document.openGraph?.image,canonical)});
    return {structuredData,title:result.page.title,description:result.page.description??'',image:result.document.openGraph?.image??'',socialTitle:result.document.openGraph?.title??'',socialDescription:result.document.openGraph?.description??'',canonical,locale:input.locale};
}
