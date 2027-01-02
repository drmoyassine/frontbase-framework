import {measureWait,type ServingWork} from './live-serving-work.js';
import {localizationSettings} from './live-page-settings.js';
import {routeBindings} from './published-route-bindings.js';
import {savedViewFilters,type SavedFilter} from '@frontbase/edge-core/saved-view-filters';
import {detailBindingColumnsSchema,detailBindingRoles,validateDetailBindings,type DetailBindingColumns,type PageLayoutData} from '@frontbase/edge-core';
import {savedWhere} from './saved-view-query.js';
import {datasourceSchema} from './datasource-schema.js';
import {directorySources,isValidatedEditorialBody} from '@frontbase/edge-core/directory/configuration';
import {createLiveDirectoryQueries,type DirectoryLocalePlan,type RecordLocalizationSql} from '@frontbase/compiler/queries/directory';
import {RecordLocalizationPolicies,recordLocalizationCollection} from './record-localization-policy.js';
import {TranslationStorageStore} from './translation-storage.js';
import type {DbRunner} from '@frontbase/edge-infra';
import {datasourceRunner,dialectOf} from '../db/datasource-runner.js';
import {mergeAccountConfig,type AccountConfigFor} from './providers/merge-account.js';
import type {ApiFetch} from './external-http.js';
import type {SyncStore} from './sync-store.js';
import type {PublishedLiveQuery} from './publication-list-source.js';
import {programParentReads} from './published-request-plan.js';
import type {LiveLayoutIndex} from './live-layout-publication.js';
import type {LivePageReader,LiveRoute} from './live-layout-runtime.js';
import {liveQueryBatch} from './live-query-batch.js';

export interface LiveLayoutHost{
    syncFor(owner:string):Pick<SyncStore,'getDatasource'> & Partial<Pick<SyncStore,'getView'|'getViewScopes'>>;
    accountConfigFor:AccountConfigFor;
    externalFetch:ApiFetch;
}

/** Clone current connection settings per consumer within one request. */
export function requestLiveLayoutHost(host:LiveLayoutHost):LiveLayoutHost{
    const sources=new Map<string,ReturnType<SyncStore['getDatasource']>>();
    // Preserve the adapter functions and refresh hook exactly. In particular,
    // Workers' native fetch rejects a wrapper that invokes it as a host method.
    return {accountConfigFor:host.accountConfigFor,externalFetch:host.externalFetch,syncFor:owner=>{
        const store=host.syncFor(owner);
        return {getView:store.getView?.bind(store),getViewScopes:store.getViewScopes?.bind(store),getDatasource:async id=>{
        const key=JSON.stringify([owner,id]);
        let pending=sources.get(key);
        if(!pending){
            pending=store.getDatasource(id);
            if(sources.size<32){
                sources.set(key,pending);
                void pending.catch(()=>sources.delete(key));
            }
        }
        return structuredClone(await pending);
    }};}};
}

/** Called with an owned published layout, never a browser-provided table/configuration.
 * Resolves the same current encrypted account and guarded datasource adapter as the builder. */
export async function liveLayoutReader(host:LiveLayoutHost,owner:string,layout:LiveLayoutIndex,liveQuery:PublishedLiveQuery,previewDraft?:PageLayoutData,localization?:{db:DbRunner;locale:string;pageKeys?:string[]},work?:ServingWork):Promise<LivePageReader>{
    if(!owner)throw Error('layout_owner_required');
    // All owner and view checks precede content SQL.
    const current=measureWait(work,'source',host.syncFor(owner).getDatasource(layout.configuration.datasourceId));
    const roles=['institution','program','article'] as const;
    const [[source,config,localized],viewScope]=await Promise.all([
        current.then(async source=>{
            if(!source)throw Error('live_datasource_unavailable');
            const config=await measureWait(work,'account',mergeAccountConfig(host.accountConfigFor,host.externalFetch,owner,source.kind,source.config));
            if(!localization||source.kind!=='supabase')return [source,config,undefined] as const;
            // The owned settings snapshot is independent of view resolution.
            const mappings=directorySources(layout.configuration);
            const schema=datasourceSchema(source.kind,config,undefined)??'public';
            const targets=roles.map(role=>({datasourceId:source.id,schema,table:mappings[role].tableName}));
            if(work)work.settingsBatches++;
            const settings=await measureWait(work,'policy',localizationSettings(localization.db,owner,targets,localization.pageKeys));
            return [source,config,{mappings,schema,targets,settings}] as const;
        }),
        measureWait(work,'views',resolveDirectoryViewScope(host,owner,layout.configuration,current)),
    ]);
    const detailColumns=viewScope?.selectedBindingColumns;
    const requested=previewDraft&&JSON.stringify(previewDraft).includes('record.columns.')?validateDetailBindings(previewDraft,detailColumns):undefined;
    const projections:DetailBindingColumns=requested?{institution:[...requested.institution],program:[...requested.program]}:{
        institution:layout.institutionBindingColumns?.filter(column=>detailColumns?.institution?.includes(column)),
        program:layout.programBindingColumns?.filter(column=>detailColumns?.program?.includes(column)),
    };
    const runner=datasourceRunner(source.kind,config,host.externalFetch);
    const localizedPlans=new Map<string,RecordLocalizationSql>();
    const dispositions=new Map<string,Map<string,'source'|'retain'>>();
    const translationSettings=localized?.settings;
    if(localized&&localization&&translationSettings){
        const {mappings,schema,targets}=localized;
        const policies=new RecordLocalizationPolicies(translationSettings,owner);
        const configuredRoles=await Promise.all(roles.map(async (role,i)=>[role,await policies.get(targets[i]!)] as const));
        const storage=configuredRoles.some(([,policy])=>policy)?await new TranslationStorageStore(translationSettings,owner).get():undefined;
        for(const [role,policy] of configuredRoles){
            if(!policy)continue;
            const sourceMapping=mappings[role].fieldMapping;
            const collection={institution:'institutions',program:'programs',article:'articles'}[role];
            const protectedColumns=new Set([sourceMapping.id,sourceMapping.originalPath,sourceMapping.institutionId,
                sourceMapping.cityId,sourceMapping.countryId,sourceMapping.contentRole,sourceMapping.sourceOrigin,
                mappings[role].filter.column,layout.configuration.routes.institutionSlug?.field,
                layout.configuration.routes.programSlug?.field,'status']);
            const fields=policy.fields.filter(field=>!protectedColumns.has(field.name));
            const selected=fields.filter(field=>field.mode==='localized');
            const joined=selected.length>0&&!!storage?.projectId&&policy.joinedProjectId===storage.projectId&&storage.configuration?.datasourceId===source.id;
            if(joined&&storage?.projectId){
                localizedPlans.set(role,{
                    tenantId:owner,projectId:storage.projectId,locale:localization.locale,
                    connectionId:source.id,collection:recordLocalizationCollection(schema,mappings[role].tableName),keys:policy.keys,fields:selected,
                    legacy:{collection,keyColumn:sourceMapping.id},
                });
            }
            const byField=new Map<string,'source'|'retain'>();
            for(const field of fields){
                const mode=field.mode==='source'||joined?'source':'retain';
                byField.set(field.name,mode);
                for(const [key,column] of Object.entries(sourceMapping))if(column===field.name)byField.set(key,mode);
            }
            dispositions.set(collection,byField);
            dispositions.set(mappings[role].tableName,byField);
        }
    }
    const localePlan:DirectoryLocalePlan=role=>localizedPlans.get(role==='page'?'article':role);
    const queries=createLiveDirectoryQueries(layout.configuration,owner,dialectOf(source.kind),liveQueryBatch(runner,work),
        viewScope&&Object.assign(viewScope,{detailColumns:projections}),localePlan,!previewDraft && programParentReads.has(layout));
    // Request-local only.
    const pending=new Map<string,Promise<Record<string,unknown>[]>>();
    for(const [id,query] of Object.entries(queries)){
        const execute=query.execute;
        query.execute=(params,context)=>{
            if(context.tenant!==owner)throw Error('principal_context_required');
            const key=JSON.stringify([id,params]);
            let result=pending.get(key);
            if(!result){
                if(work)work.directoryQueries++;
                result=execute(params,context);
                if(pending.size<128){
                    pending.set(key,result);
                    void result.catch(()=>pending.delete(key));
                }
            }else if(work)work.directoryReuses++;
            return result.then(rows => rows.map(row => {
                // Validated editorial data is deeply frozen and can be shared safely.
                if (!isValidatedEditorialBody(row.body)) return structuredClone(row);
                const {body, ...fields} = row;
                return {...structuredClone(fields), body};
            }));
        };
    }
    const preparedQueries=routeBindings(layout)?.detailQueries;
    return {queries,liveQuery,detailColumns,translationSettings,offlineViewScope:viewScope?.offlineViewScope,close:()=>runner.close?.(),
        directoryPage:async (role,params)=>{
            // A translated search must first resolve matching source IDs. Ordinary
            // pages can always return the visible source rows and total together.
            if(dialectOf(source.kind)!=='postgres'||(localization&&!localePlan(role)&&params.q))return;
            const result=await queries['directory.'+role+'.list']!.execute({...params,withTotal:true},{tenant:owner});
            return result[0] as {rows:Record<string,unknown>[];total:number};
        },
        joinedDirectoryRole:role=>!!localePlan(role),
        recordTranslation:(record,field)=>record.connectionId==='frontbase:publication'||record.connectionId===source.id
            ? dispositions.get(record.collection)?.get(field) : undefined,
        resolveRoute:async path=>{
        const bindings=preparedQueries??layout.templates.map(page=>page.role).filter((role):role is LiveRoute['role']=>['institution','program','article','editorial'].includes(role)).map(role=>[role,'directory.'+(role==='editorial'?'page':role)+'.detail'] as const);
        const matches=await measureWait(work,'route',Promise.all(bindings.map(async ([role,queryId])=>{
            const query=queries[queryId];
            if(!query)return null;
            const rows=await query.execute({path},{tenant:owner});
            return rows[0]?{role,row:rows[0]}:null;
        })));
        const found=matches.filter((value):value is LiveRoute=>value!==null);
        if(found.length>1)throw Error('live_route_ambiguous');
        return found[0]??null;
    }};
}

/** The directory adapter must resolve the same table and schema as the Builder's
 * Saved View. Reject mismatched or deleted views before executing content SQL. */
export async function resolveDirectoryViewScope(host:LiveLayoutHost, owner:string,
    config:LiveLayoutIndex['configuration'], source?:NonNullable<Awaited<ReturnType<SyncStore['getDatasource']>>>|ReturnType<SyncStore['getDatasource']>){
    const references=config.detailViews;
    if(!references)return undefined;
    const roles=['institution','program','article'] as const;
    const selected=roles.filter(role=>references[role]);
    if(!selected.length)return undefined;
    const store=host.syncFor(owner);
    if(!(store.getViewScopes||store.getView))throw Error('detail_view_unavailable');
    const mappings=directorySources(config);
    const ids=selected.map(role=>references[role]!);
    const [ds,views]=await Promise.all([
        source??store.getDatasource(config.datasourceId),
        store.getViewScopes?store.getViewScopes(ids):Promise.all(ids.map(id=>store.getView!(id))),
    ]);
    if(!ds)throw Error('detail_view_unavailable');
    const plans=selected.map((role,index)=>{
        const view=store.getViewScopes?views.find(view=>view?.id===ids[index]):views[index];
        if(!view||view.datasource_id!==ds.id||view.target_table!==mappings[role].tableName
            ||datasourceSchema(ds.kind,ds.config,view.source_schema)!==datasourceSchema(ds.kind,ds.config,undefined))throw Error('detail_view_mismatch');
        const bindingColumns=role==='article'?undefined:detailBindingColumnsSchema.parse(view.binding_columns??[]);
        const rules=savedViewFilters(view.filters);
        const fields=new Set<string>();
        const collect=(rule:SavedFilter):void=>{
            if('logic' in rule)rule.conditions.forEach(collect);
            else fields.add(rule.field);
        };
        rules.forEach(collect);
        const columns=[...fields].map(name=>({name,type:'',nullable:true,primary_key:false,default_value:null}));
        const dialect=dialectOf(ds.kind);
        const compile=(alias:string)=>{
            const {sql,params}=savedWhere(dialect,columns,rules,undefined,alias);
            return {sql:sql.slice(7),params};
        };
        return [role,{d:compile('d'),di:compile('di'),bindingColumns}] as const;
    });
    const byRole=new Map(plans);
    const resolve=(role:typeof roles[number],alias:string)=>{
        if(alias!=='d'&&alias!=='di')throw Error('detail_view_alias_invalid');
        return byRole.get(role)?.[alias];
    };
    const selectedBindingColumns:DetailBindingColumns=Object.fromEntries(detailBindingRoles.flatMap(role=>{
        const columns=byRole.get(role)?.bindingColumns;
        return columns?[ [role,columns] ]:[];
    }));
    return Object.assign(resolve,{selectedBindingColumns,offlineViewScope:(sourceId:string,id:string)=>{
        if(sourceId!==ds.id)return
        const view=views.find(v=>v?.id===id)
        return view&&[ds.updated_at,view.source_schema,view.target_table,view.filters,view.binding_columns]
    }});
}
