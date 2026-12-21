import type {DbRunner} from '@frontbase/edge-infra';
import {localizedPageResult,localizedPageSql,recordLocalizationJoin,recordSqlIdentifier} from '@frontbase/compiler/queries/directory';
import {recordLocalizationCollection,type RecordLocalizationPolicy,type RecordLocalizationTarget,type RecordLocalizationLegacy} from './record-localization-policy.js';
import {savedWhere} from './saved-view-query.js';
import { buildWhere, parseFilterList } from './query/filters.js';
import type {RpcQueryPayload} from './rpc-body.js';

/** Only the server's publication executor can attach this context to a Request. */
type ReadContext = {locale:string|null;sourceFilters:Record<string,unknown>[];legacy?:RecordLocalizationLegacy};
const publishedRecordReads=new WeakMap<Request,ReadContext>();
export function setPublishedRecordRead(request:Request, context:ReadContext) {
    publishedRecordReads.set(request,context);
}
export function publishedRecordRead(request:Request) {
    return publishedRecordReads.get(request);
}

/** Schema and membership are installation-owned. End-user filters apply after overlay. */
export async function readLocalizedSavedView(db:DbRunner, scope:{owner:string;projectId:string;locale:string|null},
    target:RecordLocalizationTarget, policy:RecordLocalizationPolicy, approvedColumns:string[],
    query:RpcQueryPayload, sourceFilters:unknown, interactiveFilters:unknown, legacy?:RecordLocalizationLegacy) {
    if (query.joins.length||query.table_name!==target.table||query.page_size<1) throw Error('localized_saved_view_invalid');
    const sqlColumns=policy.columns.map(column=>({...column,default_value:null}));
    const visible=sqlColumns.filter(column=>approvedColumns.includes(column.name));
    const names=new Set(visible.map(column=>column.name));
    if (!visible.length||!policy.keys.every(name=>sqlColumns.some(column=>column.name===name))) throw Error('localized_saved_view_fields_required');
    const q=recordSqlIdentifier;
    const params:unknown[]=[];
    const bind=(value:unknown)=>{params.push(value);return '$'+params.length;};
    const position=(part:{sql:string;params:unknown[]})=>{
        const count=params.length;
        params.push(...part.params);
        return part.sql.replace(/\$(\d+)/g,(_,number)=>'$'+(count+Number(number))).replace(/^ WHERE /,'');
    };
    const member=position(savedWhere('postgres',sqlColumns,sourceFilters,undefined,'d'));
    const localized=scope.locale===null?undefined:recordLocalizationJoin({
        tenantId:scope.owner,projectId:scope.projectId,locale:scope.locale,
        connectionId:target.datasourceId,collection:recordLocalizationCollection(target.schema,target.table),keys:policy.keys,
        fields:policy.fields.filter(field=>field.mode==='localized'&&names.has(field.name)),legacy,
    },'d',bind);
    const projections=visible.map(column=>(localized?.value(column.name,legacy?.fields[column.name]??column.name)??'d.'+q(column.name))+' AS '+q(column.name));
    const orderKeys=policy.keys.map((key,index)=>{
        const alias='fb_row_key_'+index;
        if (names.has(alias)) throw Error('localized_saved_view_reserved_field');
        projections.push('d.'+q(key)+' AS '+q(alias));
        return q(alias);
    });
    const where=position(buildWhere('postgres',visible,parseFilterList(interactiveFilters),query.search_query,query.search_cols));
    const sorted=query.sort_col;
    if(sorted&&!names.has(sorted))throw Error('invalid_column');
    const order=[...(sorted?[q(sorted)+(query.sort_dir==='desc'?' DESC':' ASC')]:[]),...orderKeys].join(', ');
    // The internal key columns only break sorting ties and are stripped from the result.
    const eligible='SELECT '+projections.join(',')+' FROM '+q(target.schema)+'.'+q(target.table)+' d'+(localized?.join??'')+(member?' WHERE '+member:'');
    const filtered='SELECT * FROM ('+eligible+') fb_effective'+(where?' WHERE '+where:'');
    const page=localizedPageResult(await db.query(localizedPageSql(filtered,order,bind(query.page_size),
        bind((query.page-1)*query.page_size)),params),query.page_size);
    const requested=query.columns==='*' ? [...names] : query.columns.split(',').map(column=>{
        const name=/^"([A-Za-z_][A-Za-z0-9_]{0,127})"$/.exec(column.trim())?.[1];
        if (!name||!names.has(name))throw Error('invalid_column');
        return name;
    });
    return {total:page.total,rows:page.rows.map(row=>Object.fromEntries(requested.map(name=>[name,row[name]])))};
}
