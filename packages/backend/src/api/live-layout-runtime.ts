import type {DbRunner} from '@frontbase/edge-infra';
import type {QueryRegistry} from '@frontbase/compiler';
import {routeBindings} from './published-route-bindings.js';
import type {PageLayoutData,PageEntry,EngineOptions} from '@frontbase/edge-core';
import {applyBlockVersion,selectBlockVersion} from '@frontbase/edge-core/block-versions';
import {contextReader,evaluateCondition} from '@frontbase/edge-core/conditions';
import { listCounts } from '@frontbase/edge-core';
import {directorySources,directoryViewRole,compileDirectoryProjection,restorePublishedDirectoryProjection,projectSharedDirectoryPreview,projectRelativeSiteLinks,projectDirectoryBrowsing,type PublishedDirectoryProjectionPlan} from '@frontbase/edge-core/directory/configuration';
import {publicationPathSchema} from '@frontbase/edge-core/directory/publication';
import {localeDirection} from '@frontbase/edge-core/localization';
import {projectPublicationListRows,type PublishedLiveQuery,type LiveListRequest} from './publication-list-source.js';
import {recordLocalizationLegacy} from './record-localization-policy.js';
import {templatePolicyPresentation} from './template-policy-runtime.js';
import type {LiveLayoutIndex, LoadLiveLayout} from './live-layout-publication.js';

const directoryPlans = new WeakMap<PageLayoutData, ReturnType<typeof compileDirectoryProjection>>();
const listCountPlans = new WeakMap<PageLayoutData, ReturnType<typeof countPlan>>();

function countPlan(layout: PageLayoutData) {
    const counts = listCounts(layout.content);
    const required = new Set<string>();
    const byVariable = new Map(counts.map(list => ['lists.'+list.alias+'.count', list.id]));
    const visit = (nodes: PageLayoutData['content']) => { for (const node of nodes) {
        const props = node.props;
        if (props?.directoryResultCount === true && typeof props.directoryResultsFor === 'string') required.add(props.directoryResultsFor);
        const add = (variable: unknown) => {
            if (typeof variable !== 'string') return;
            const id = byVariable.get(variable) ?? /^query\.([\w-]+)\.total$/.exec(variable)?.[1];
            if (id) required.add(id);
        };
        if (Array.isArray(props?.inlineTemplate)) for (const part of props.inlineTemplate) add(part?.variable);
        for (const key of ['text','label','value','content'] as const) {
            const text = props?.[key];
            if (typeof text === 'string' && text.includes('lists.')) for (const match of text.matchAll(/\blists\.[a-z][a-z0-9_]{0,63}\.count\b/g)) add(match[0]);
        }
        if (node.children) visit(node.children);
    } };
    if (counts.length) visit(layout.content);
    return { counts, required };
}

function directoryPlan(layout: PageLayoutData,published?:PublishedDirectoryProjectionPlan) {
    let plan = directoryPlans.get(layout);
    if (plan) return plan;
    plan = published ? restorePublishedDirectoryProjection(layout,published) : compileDirectoryProjection(layout);
    if (Object.isFrozen(layout)) directoryPlans.set(layout, plan);
    return plan;
}

export class LivePageRequestError extends Error{}
export type LiveRoute={role:'institution'|'program'|'article'|'editorial';row:Record<string,unknown>};
export interface LivePageReader{
    close?():void|Promise<void>;
    queries:QueryRegistry;
    liveQuery:PublishedLiveQuery;
    titleMatches?(collection:string,q:string,match:string):Promise<readonly (readonly [string,string])[]>;
    detailColumns?:import('@frontbase/edge-core').DetailBindingColumns;
    joinedDirectoryRole?(role:'institution'|'program'|'article'):boolean;
    directoryPage?(role:'institution'|'program'|'article',params:Record<string,unknown>):Promise<{rows:Record<string,unknown>[];total:number}|undefined>;
    recordTranslation?(record:{connectionId:string;collection:string},field:string):'source'|'retain'|undefined;
    /** Current eligible records only, with ambiguity refusal. No saved route index. */
    resolveRoute(path:string):Promise<LiveRoute|null>;
}

/** Rendering input contains the published structure plus request-local current records.
 * Neither route selection nor list membership consults a content publication/catalog. */
export async function resolveLiveLayoutPage(
    publication:LiveLayoutIndex,version:string,owner:string,db:DbRunner,request:Request,
    reader:LivePageReader,locale=publication.configuration.site.locale,user:Record<string,unknown>|null=null,list?:LiveListRequest, loadLayout?:LoadLiveLayout,
    previewDraft?:{pageId:string;layout:PageLayoutData},
):Promise<{sourcePageId:string;authored:PageLayoutData;displayPlan?:Awaited<ReturnType<LoadLiveLayout>>['displayPlan'];translationIds?:Awaited<ReturnType<LoadLiveLayout>>['translationIds'];renderPlan?:Awaited<ReturnType<LoadLiveLayout>>['renderPlan'];page:PageEntry;document:NonNullable<EngineOptions['document']>;record:Record<string,unknown>;relatedInstitution?:Record<string,unknown>;context:Record<string,unknown>;lists?:Record<string,{count:number}>;choiceCollection(id:string):string|undefined;readChoices(id:string):Promise<{value:string;label:string;recordKey:string|number}[]>}|null>{
    if(!owner||!publication.locales.includes(locale))throw Error('live_page_context_required');
    const url=new URL(request.url),path=url.pathname,c=publication.configuration;
    if(!publicationPathSchema.safeParse(path).success)return null;
    const routes=routeBindings(publication);
    const pageIndex=routes?.staticPaths.get(path);
    const staticPage=routes?(pageIndex===undefined?undefined:publication.staticPages[pageIndex]):publication.staticPages.find(page=>page.originalPath===path);
    const listing=path===c.routes.directory?'directory':path===c.routes.blog?'article-index':undefined;
    const route=staticPage||listing?null:await reader.resolveRoute(path);
    const role=staticPage?'static':listing??route?.role;
    if(!role)return null;
    const templateIndex=routes?.templateRoles.get(role);
    const template=staticPage??(routes?(templateIndex===undefined?undefined:publication.templates[templateIndex]):publication.templates.find(page=>page.role===role));
    if(!template)return null;
    if(previewDraft && (previewDraft.pageId!==template.pageId || !route))return null;
    const allowed=listing==='directory'?['type','q','page','sort','match']:listing?['q','page','sort','match']:[];
    for(const key of url.searchParams.keys())if(!allowed.includes(key)||url.searchParams.getAll(key).length!==1)throw new LivePageRequestError('invalid_page_query');
    const type=url.searchParams.get('type')??c.browsing.defaultCollection;
    if(listing==='directory'&&!['institution','program'].includes(type))throw new LivePageRequestError('invalid_collection');
    const pageText=url.searchParams.get('page')??'1',search=(url.searchParams.get('q')??'').trim();
    const sort=url.searchParams.get('sort')??'title-asc',match=url.searchParams.get('match')??'contains';
    if(!/^[1-9][0-9]{0,4}$/.test(pageText)||search.length>100||!['title-asc','title-desc'].includes(sort)||!['contains','startsWith','equals'].includes(match))throw new LivePageRequestError('invalid_page_query');
    const page=Number(pageText),limit=c.browsing.pageSize,offset=(page-1)*limit;
    if(offset>19999)throw new LivePageRequestError('invalid_page_query');
    const row=route?.row;
    const context={path,locale,siteName:c.site.name,...(row?{recordId:row.id,parentId:row.institutionId??row.cityId??null,collection:role==='institution'?'institutions':role==='program'?'programs':role==='article'?'articles':'pages'}:{})};
    const searches=new Map<string,ReturnType<NonNullable<LivePageReader['titleMatches']>>>();
    const read=async(id:string,params:Record<string,unknown>)=>{
        const query=reader.queries[id];if(!query)throw Error('live_query_unavailable');
        const [,role,mode]=id.split('.');
        if(reader.titleMatches&&!reader.joinedDirectoryRole?.(role as 'institution'|'program'|'article')&&typeof params.q==='string'&&params.q&&['count','list'].includes(mode!)&&!params.choices){
            const collection=role==='article'?'articles':role==='institution'?'institutions':role==='program'?'programs':undefined;
            if(collection){
                const match=String(params.match??'contains'),key=JSON.stringify([collection,params.q,match]);
                let pending=searches.get(key);
                if(!pending){pending=reader.titleMatches(collection,params.q,match); searches.set(key,pending);}
                const titles=await pending;
                if(titles.length)params={...params,translatedTitles:titles};
            }
        }
        return query.execute(params,{tenant:owner,request,user});
    };
    const artifact = !previewDraft && loadLayout ? await loadLayout(template) : undefined;
    const authored = previewDraft?.layout ?? artifact?.layout ?? ('layout' in template ? template.layout as unknown as PageLayoutData : undefined);
    if (!authored) throw Error('published_layout_artifact_unavailable');
    const layout = publication.siteBindingsCompiled && !previewDraft ? authored : projectSharedDirectoryPreview(authored, c);
    const plan = directoryPlan(layout,artifact?.directoryPlan);
    const records=new Map<string,Record<string,unknown>[]>(),inactive=new Set<string>();
    let counts = listCountPlans.get(layout);
    if (!counts && plan.queries.some(query => query.binding.queryId.endsWith('.list'))) {
        counts = countPlan(layout);
        if (Object.isFrozen(layout)) listCountPlans.set(layout, counts);
    }
    const totals=new Map<string,number>();
    type ListRole='institution'|'program'|'article';
    const directoryPages=new Map<string,ReturnType<NonNullable<LivePageReader['directoryPage']>>>();
    const readDirectoryPage=(collection:ListRole,params:Record<string,unknown>)=>{
        if(!reader.directoryPage)return;
        const key=JSON.stringify([collection,Object.entries(params).sort(([a],[b])=>a<b?-1:a>b?1:0)]);
        let pending=directoryPages.get(key);
        if(!pending){pending=reader.directoryPage(collection,params);directoryPages.set(key,pending);}
        return pending;
    };
    const listingCollection=(listing==='article-index'?'article':type) as ListRole;
    const needsDirectoryCount = listing && (!layout.root?.standardListComponents || plan.queries.some(query => query.binding.queryId.endsWith('.list')));
    const count = needsDirectoryCount ? (async()=>{
        const combined=await readDirectoryPage(listingCollection,{q:search,match,sort,offset,limit});
        return combined?[{total:combined.total}]:read('directory.'+listingCollection+'.count',{q:search,match,sort,limit});
    })() : undefined;
    const [countRows] = await Promise.all([count, ...plan.queries.map(async query=>{
        const [,collection,mode]=query.binding.queryId.split('.');
        if(listing==='directory'&&mode==='list'&&['institution','program'].includes(collection!)&&collection!==type){inactive.add(query.id);return;}
        if(mode==='detail'&&route&&collection===(role==='editorial'?'page':role)){records.set(query.id,[row!]);return;}
        const relatedPrograms = role === 'institution' && collection === 'program' && mode === 'list';
        const relatedLimit = relatedPrograms && 'limit' in query.binding.params ? Math.min(limit, query.binding.params.limit ?? limit) : limit;
        const params:Record<string,unknown>=mode==='detail'?{path}:role==='static'
            ?{...query.binding.params,limit:query.landingLimit??limit}
            :{q:search,sort,match,offset,limit:relatedLimit,...(relatedPrograms?{institutionId:row!.id}:{})};
        if(mode==='detail'&&role==='program'&&collection==='institution'){
            // A related parent comes from a live relationship lookup, never a saved catalog.
            const parent=await read('directory.institution.detail',{id:row!.institutionId});
            records.set(query.id,parent);return;
        }
        if(mode==='list'){
            const combined=await readDirectoryPage(collection as ListRole,params);
            if(combined){totals.set(query.id,combined.total);records.set(query.id,combined.rows);return;}
        }
        if(mode==='list' && counts?.required.has(query.id)){
            const countRequest = listing && (listing==='article-index'?'article':type)===collection && count
                ? count : read('directory.'+collection+'.count',params);
            const [rows,countResult]=await Promise.all([read(query.binding.queryId,params),countRequest]);
            totals.set(query.id,Number(countResult[0]?.total));records.set(query.id,rows.slice(0,Number(params.limit)));return;
        }
        records.set(query.id,(await read(query.binding.queryId,params)).slice(0,mode==='detail'?1:Number(params.limit)));
    })]);
    let projected = plan.project(records, { totals, locale, inactive, liveDetailRecords: true });
    const sourceQuery:PublishedLiveQuery=async(scopedOwner,binding,query)=>{
        if(scopedOwner!==owner)throw Error('live_source_refused');
        const collection=binding.dataSourceId==='frontbase:publication'
            ? ({institutions:'institution',programs:'program',articles:'article'} as Record<string,string>)[binding.tableName]
            : c.directoryViewProjection&&directoryViewRole(c,binding as any);
        if(!collection)throw Error('live_source_refused');
        // Legacy source markers are resolved against the live configured source, never their hash.
        const filters=query.filters??[];
        if(filters.some((filter:any)=>!['title','institutionId','degree','intakes','id'].includes(filter.column)))throw Error('live_source_filter_unsupported');
        const title=filters.find((filter:any)=>filter.column==='title');
        const parent=filters.find((filter:any)=>filter.column==='institutionId');
        if(title&&!['eq','contains','starts_with'].includes(title.op)||parent&&parent.op!=='eq')throw Error('live_source_filter_unsupported');
        // The frontend editor re-reads the visible card IDs after search, sorting or pagination.
        const selection=filters.filter((filter:any)=>filter.column==='id');
        if(selection.length>1||selection.length&&selection[0].op!=='in')throw Error('live_source_filter_unsupported');
        const programFilters=filters.filter((filter:any)=>filter.column==='degree'||filter.column==='intakes')
            .map((filter:any)=>({field:filter.column,op:filter.op,value:filter.value}));
        if(programFilters.length && collection!=='program')throw Error('live_source_filter_unsupported');
        const size=Math.min(query.pageSize,limit);
        const params={q:title?.value??'',match:title?.op==='eq'?'equals':title?.op==='starts_with'?'startsWith':'contains',
            sort:query.direction==='desc'?'title-desc':'title-asc',offset:query.page*size,limit:size,...(parent?{institutionId:parent.value}:{}),...(selection.length?{recordIds:selection[0].value}:{}),...(programFilters.length?{programFilters}:{})};
        if(query.choices){
            const rows=await read('directory.'+collection+'.list',{...params,choices:query.choices});
            return {rows,total:rows.length};
        }
        const joined=await readDirectoryPage(collection as ListRole,params);
        if(joined)return joined;
        const [rows,count]=await Promise.all([read('directory.'+collection+'.list',params),read('directory.'+collection+'.count',params)]);
        return {rows:rows.slice(0,size),total:Number(count[0]!.total)};
    };
    projected=await projectPublicationListRows(projected,db,owner,request,user,reader.liveQuery,undefined,context,{renderPlan:artifact?.renderPlan,sourceQuery,list,recordLocale:locale===c.site.locale?null:locale,recordLegacy:binding=>recordLocalizationLegacy(c,binding),directoryListing:listing==='directory',onListTotal:(id,total)=>totals.set(id,total),
        useDirectoryProjection:binding=>!!c.directoryViewProjection&&!!directoryViewRole(c,binding as any),
        translationCollection:binding=>{
            const role=directoryViewRole(c,binding as any);
            if(!role||!c.directoryViewProjection&&directorySources(c)[role].fieldMapping.id!=='id')return undefined;
            return {institution:'institutions',program:'programs',article:'articles'}[role];
        }});
    if(listing && countRows){
        const total=Number(countRows[0]!.total);
        projected=projectDirectoryBrowsing(projected,[{path,locale,collection:listing==='directory'?type as 'institution'|'program':null,q:search,page,sort:sort as 'title-asc'|'title-desc',match:match as 'contains'|'startsWith'|'equals',pageSize:limit,total,hasNext:offset+limit<total&&offset+limit<=19999,searchEnabled:c.browsing.search}]);
    }
    projected=projectRelativeSiteLinks(plan.projectPresentation(projected,c),c.site.origin);
    const presentation=templatePolicyPresentation(projected,row,row?context.collection+':'+row.id:'',locale,context);
    const title=presentation.values.title||String(row?.title??template.title),description=presentation.values.description||String(row?.summary??template.description);
    const canonicalUrl=new URL(locale===c.site.locale?path:'/'+locale+path,c.site.origin).href;
    const lists = totals.size ? Object.fromEntries((counts?.counts ?? listCounts(layout.content)).flatMap(({id,alias}) => {
        const count = totals.get(id);
        return Number.isSafeInteger(count) && count! >= 0 ? [[alias, { count: count! }]] : [];
    })) : undefined;
    async function readChoices(id:string) {
        // Resolve the same visible block and record scope as the public page.
        const conditions=contextReader({url:Object.fromEntries(url.searchParams),user,page:context});
        function find(nodes:PageLayoutData['content']):PageLayoutData['content'][number]|undefined {
            for(const node of nodes){
                if(node.visibilityCondition && !evaluateCondition(node.visibilityCondition,conditions))continue;
                const active=applyBlockVersion(node,selectBlockVersion(node,conditions));
                if(node.id===id && active.type==='Repeater')return active;
                const child=active.children && find(active.children);
                if(child)return child;
            }
        }
        const source=find(layout.content);
        const query=plan.queries.find(q=>q.id===id && q.binding.queryId.endsWith('.list'));
        if(!source || inactive.has(id))throw Error('form_list_unavailable');
        const binding=(source.props?.binding ?? source.binding) as {sorting?:{column?:string;direction?:'asc'|'desc'}}|undefined;
        if(binding){
            const result:{value:string;label:string;recordKey:string|number}[]=[];
            const seen=new Set<string>();
            for(let index=0;;index++){
                const batch=await projectPublicationListRows({...layout,content:[{...source,children:[],versions:[]}]},db,owner,request,user,reader.liveQuery,undefined,context,{
                    sourceQuery, directoryListing:listing==='directory',useDirectoryProjection:b=>!!c.directoryViewProjection&&!!directoryViewRole(c,b as any),
                    list:{componentId:id,versionId:'default',page:index,pageSize:Math.min(100,limit),sortColumn:binding.sorting?.column??'title',direction:binding.sorting?.direction??'asc',filters:[],search:''}
                });
                const data=batch.content[0]?.props;
                const total=data?.initialTotal;
                if(!Array.isArray(data?.initialRows)||typeof total!=='number'||!Number.isSafeInteger(total)||total<0||total>2000)throw Error('form_list_unavailable');
                for(const item of data!.initialRows){
                    if(typeof item.id!=='number' && typeof item.id!=='string')throw Error('invalid_form_option');
                    const value=String(item.id);
                    if(!value||value==='__other__'||seen.has(value)||typeof item.title!=='string')throw Error('invalid_form_option');
                    seen.add(value);result.push({value,label:item.title,recordKey:item.id});
                }
                if(result.length>=total)return result;
                if(!data!.initialRows.length)throw Error('form_list_changed');
            }
        }
        if(!query)throw Error('form_list_unavailable');
        const [,collection]=query.binding.queryId.split('.');
        const params={...query.binding.params,q:search,match,sort,...(role==='institution' && collection==='program'?{institutionId:row!.id}:{})};
        const total=totals.get(id) ?? Number((await read('directory.'+collection+'.count',params))[0]?.total);
        if(!Number.isSafeInteger(total)||total<0||total>2000)throw Error('form_list_size_unavailable');
        const result:{value:string;label:string;recordKey:string|number}[]=[];
        const seen=new Set<string>();
        for(let offset=0;offset<total;){
            const size=Math.min(limit,total-offset);
            // Directory queries return one lookahead row for pagination. Reuse the
            // first page rendered above and advance only by accepted records.
            const firstPage=offset===0 ? records.get(id) : undefined;
            const rows=firstPage?.length ? firstPage.slice(0,size) : (await read(query.binding.queryId,{...params,limit:size,offset})).slice(0,size);
            if(!rows.length)throw Error('form_list_changed');
            for(const item of rows){
                if(typeof item.id!=='number' && typeof item.id!=='string')throw Error('invalid_form_option');
                const value=String(item.id),label=item.title;
                if(!value||value==='__other__'||seen.has(value)||typeof label!=='string'||!label)throw Error('invalid_form_option');
                seen.add(value);result.push({value,label,recordKey:item.id});
            }
            offset+=rows.length;
        }
        return result;
    }
    const choiceCollection=(id:string)=>{
        const role=plan.queries.find(q=>q.id===id)?.binding.queryId.split('.')[1];
        return role && ({institution:'institutions',program:'programs',article:'articles',city:'cities'} as Record<string,string>)[role];
    };
    const parentQuery=role==='program'?plan.queries.find(query=>query.binding.queryId==='directory.institution.detail'):undefined;
    const relatedInstitution=parentQuery?records.get(parentQuery.id)?.[0]:undefined;
    return {readChoices,choiceCollection,sourcePageId:template.pageId,authored,displayPlan:artifact?.displayPlan,translationIds:artifact?.translationIds,renderPlan:artifact?.renderPlan,record:presentation.record,relatedInstitution,context,lists,
        page:{title,description,slug:path.slice(1),layout:presentation.layout},
        document:{language:locale,direction:localeDirection(locale),canonicalUrl,robots:url.search||presentation.values.indexing==='noindex'?'noindex, follow':'index, follow',
            openGraph:{title,description,url:canonicalUrl,type:role==='article'?'article':'website',siteName:c.site.name,locale}}};
}
