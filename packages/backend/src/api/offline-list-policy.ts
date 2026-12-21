import {z} from 'zod';
import type {LiveListRequest} from './publication-list-source.js';

// Deployment owners may opt anonymous, published, single-site lists into storage.
// A datasource rule still names the precise table, route, component and fields.
const name=z.string().min(1).max(200);
const policy=z.object({
    origin:name, deployment:name,
    lists:z.array(z.object({
        path:name, component:name, version:name.default('default'), source:name, table:name,
        schema:name.optional(), view:name.optional(), fields:z.array(z.string().regex(/^[a-zA-Z_][a-zA-Z_0-9]*$/)
            .refine(key=>!['__proto__','prototype','constructor','id'].includes(key))).min(1).max(32),
        coverage:z.enum(['viewed','pinned']).default('viewed'),
        maxRows:z.number().int().min(1).max(2000).default(100),
        maxBytes:z.number().int().min(1024).max(8*1024*1024).default(1024*1024),
        maxAgeMinutes:z.number().int().min(1).max(10080).default(1440),
    }).strict()).max(64),
}).strict();

export function approvedLists(raw:string|undefined,url:URL) {
    if (!raw || raw.length>65536) return;
    try {
        const config=policy.parse(JSON.parse(raw));
        if (url.origin!==config.origin) return;
        const lists=config.lists.filter(item=>item.path===url.pathname+url.search);
        if(lists.length) return {deployment:config.deployment,lists};
    } catch { /* A malformed setting grants no access. */ }
}
type Rules=NonNullable<ReturnType<typeof approvedLists>>;
type Binding={dataSourceId?:string;sourceSchema?:string;viewId?:string;tableName?:string};
export function permittedList(rules:Rules|undefined,component:string,version:string,binding:Binding|undefined,pageSize:number) {
    if (!rules || !binding?.viewId) return;
    const matches=rules.lists.filter(item=>item.component===component && item.version===version &&
        item.source===binding.dataSourceId && item.table===binding.tableName &&
        (item.schema??'')===(binding.sourceSchema??'') && (!item.view||item.view===binding.viewId));
    if(matches.length!==1)return;
    const {path,fields,coverage,maxRows,maxBytes,maxAgeMinutes}=matches[0]!;
    // Changing a binding or policy invalidates every old page of the same list.
    const revision=JSON.stringify([rules.deployment,binding.dataSourceId,binding.sourceSchema,binding.tableName,binding.viewId,fields,coverage,maxRows,maxBytes,maxAgeMinutes]);
    return {path,component,version,fields,coverage,maxRows,maxBytes,maxAgeMinutes,revision,pageSize:Math.min(pageSize,maxRows,20)};
}
type Grant=NonNullable<ReturnType<typeof permittedList>>;
export function offlineRows(grant:Grant,query:LiveListRequest,rows:unknown[],total:number) {
    if(query.choices || query.search || query.sortColumn!=='id' || query.direction!=='asc' ||
       query.pageSize>grant.maxRows || rows.length>query.pageSize || total<rows.length) return;
    let ids:Set<string>|undefined;
    if(grant.coverage==='viewed'){
        const [filter]=query.filters;
        if(query.page || !filter || query.filters.length!==1 || filter.column!=='id'||filter.op!=='in' ||
           !Array.isArray(filter.value)||filter.value.length!==query.pageSize || filter.value.some(id=>typeof id!=='string'||!id||id.length>128))return;
        ids=new Set(filter.value);
        if(ids.size!==query.pageSize || total!==rows.length)return;
    }else if(query.filters.length || query.page*query.pageSize>=grant.maxRows || total>grant.maxRows)return;
    const records=[];
    for(const raw of rows){
        const row=raw as Record<string,unknown>;
        if(!row || !(typeof row.id==='string'||Number.isSafeInteger(row.id)))return;
        const id=String(row.id);
        if(!id||id.length>128||(ids&&!ids.delete(id)))return;
        const values:Record<string,unknown>={};
        for(const field of grant.fields){
            if(!Object.hasOwn(row,field))return;
            const value=row[field];
            if(value!==null && !['boolean','number','string'].includes(typeof value))return;
            values[field]=value;
        }
        records.push({id,values});
    }
    if(new TextEncoder().encode(JSON.stringify(records)).length>grant.maxBytes)return;
    return {records,total,grant};
}
