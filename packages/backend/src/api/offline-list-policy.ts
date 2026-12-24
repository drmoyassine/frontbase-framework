import type {DbRunner} from '@frontbase/edge-infra';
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
        allowPin:z.boolean().optional(), coverage:z.enum(['viewed','pinned']).default('viewed'),
        maxRows:z.number().int().min(1).max(2000).default(100),
        maxBytes:z.number().int().min(1024).max(8*1024*1024).default(1024*1024),
        maxAgeMinutes:z.number().int().min(1).max(10080).default(1440),
    }).strict()).max(64),
}).strict();

// Stable across ordinary policy edits. Never serialize the tenant or deployment name.
export async function offlineSite(owner:string,origin:string,deployment:string){
    return fingerprint([owner,origin,deployment])
}
async function fingerprint(parts:unknown[]){
    const input=new TextEncoder().encode(JSON.stringify(parts))
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',input)),b=>b.toString(16).padStart(2,'0')).join('')
}

export function approvedLists(raw:string|undefined,url:URL) {
    if (!raw || raw.length>65536) return;
    try {
        const config=policy.parse(JSON.parse(raw));
        if (url.origin!==config.origin) return;
        const lists=config.lists.filter(item=>item.path===url.pathname+url.search);
        if(lists.length) return {deployment:config.deployment,lists};
    } catch { /* A malformed setting grants no access. */ }
}
type Rules=NonNullable<ReturnType<typeof approvedLists>> & {entries?:Document['entries'];site:string};
type Binding={dataSourceId?:string;sourceSchema?:string;viewId?:string;tableName?:string};
export function permittedList(rules:Rules|undefined,component:string,version:string,binding:Binding|undefined,pageSize:number) {
    if (!rules || !binding?.viewId) return;
    const matches=rules.lists.filter(item=>item.component===component && item.version===version &&
        item.source===binding.dataSourceId && item.table===binding.tableName &&
        (item.schema??'')===(binding.sourceSchema??'') && (!item.view||item.view===binding.viewId));
    if(matches.length!==1)return;
    const {path,fields,maxRows,maxBytes,maxAgeMinutes}=matches[0]!;
    const coverage=effective(matches[0]!,binding.viewId,rules.entries??[]);
    if(coverage==='off')return;
    // Changing a binding or policy invalidates every old page of the same list.
    const revision=JSON.stringify([rules.deployment,binding.dataSourceId,binding.sourceSchema,binding.tableName,binding.viewId,fields,coverage,maxRows,maxBytes,maxAgeMinutes]);
    return {site:rules.site,path,component,version,fields,coverage,maxRows,maxBytes,maxAgeMinutes,revision,pageSize:Math.min(pageSize,maxRows,20)};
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

// Stateless read checkpoints. The caller must run offlineRows on the current
// authorized, localized projection first. A revision can only suppress a value.
// It never chooses a table, relaxes a filter or grants access to a record.
const digest=z.string().regex(/^[a-f0-9]{64}$/)
const checkpointSchema=z.object({
    scope:digest.nullable(),revisions:z.array(digest.nullable()).min(1).max(20),
}).strict()
export async function offlineDelta(data:NonNullable<ReturnType<typeof offlineRows>>,query:LiveListRequest,
    publication:string,locale:string,viewScope:unknown,header:string){
    const {grant,records}=data
    const ids=query.filters[0]?.value
    if(grant.coverage!=='viewed'||!Array.isArray(ids)||!viewScope||header.length>1536)return
    let prior
    try{prior=checkpointSchema.parse(JSON.parse(header))}catch{return}
    if(prior.revisions.length!==ids.length||(!prior.scope&&prior.revisions.some(Boolean)))return
    const scope=await fingerprint(['anonymous-viewed-v1',grant.site,publication,locale,grant.path,
        grant.component,grant.version,grant.revision,grant.pageSize,viewScope,'id:in:asc'])
    if(prior.scope&&prior.scope!==scope)return
    const byId=new Map(records.map(r=>[r.id,r]))
    // Align to requested IDs, never to database result order. Null explicitly
    // withdraws a deleted, filtered or otherwise unavailable record.
    const revisions=await Promise.all(ids.map(id=>{
        const row=byId.get(String(id))
        return row?fingerprint([scope,row.id,grant.fields.map(field=>row.values[field])]):null
    }))
    const changed=records.filter(row=>{
        const at=ids.indexOf(row.id)
        return revisions[at]!==prior.revisions[at]
    })
    return {...data,records:changed,checkpoint:{scope,revisions}}
}

// A deployment grants the maximum scope. Builder manages coverage only.
// Keep all overrides in a single tenant-specific document for one read per
// eligible request and use compare-and-swap across both inspector entry points.
const target=z.object({source:name,table:name,schema:name.optional(),view:name.optional()}).strict()
const mode=z.enum(['inherit','off','viewed','pinned'])
const documentSchema=z.object({revision:z.number().int().nonnegative(),entries:z.array(
    target.extend({mode:mode.exclude(['inherit'])}).strict()
).max(256)}).strict()
type Document=z.infer<typeof documentSchema>
type Target=z.infer<typeof target>
type Rule=z.infer<typeof policy>['lists'][number]
export const coverageTarget=target
export const coverageChange=z.object({revision:z.number().int().nonnegative(),mode}).strict()
const tableMatches=(a:Target,b:Target)=>a.source===b.source&&a.table===b.table&&(a.schema??'')===(b.schema??'')
const matches=(a:Target,b:Target)=>tableMatches(a,b)&&a.view===b.view
const mayPin=(item:Rule)=>item.coverage==='pinned'||item.allowPin===true
function effective(item:Rule,view:string|undefined,entries:Document['entries']) {
    const table=entries.find(e=>!e.view&&tableMatches(item,e))
    const local=view&&entries.find(e=>e.view===view&&tableMatches(item,e))
    if(table?.mode==='off')return 'off'
    const chosen=(local&&local.mode)||table?.mode||item.coverage
    return chosen==='pinned'&&!mayPin(item)?'viewed':chosen
}
async function snapshot(db:DbRunner,owner:string,deployment:string,origin:string){
    const key='offline_coverage:v1:'+JSON.stringify([origin,deployment])
    const row=(await db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[owner,key]))[0]
    const raw=row?String(row.value):null
    const value:Document=raw===null?{revision:0,entries:[]}:documentSchema.parse(JSON.parse(raw))
    return {key,raw,value}
}

export async function readApprovedLists(db:DbRunner,owner:string,raw:string|undefined,url:URL){
    const rules=approvedLists(raw,url)
    if(!rules)return
    try {
        return {...rules,site:await offlineSite(owner,url.origin,rules.deployment),entries:(await snapshot(db,owner,rules.deployment,url.origin)).value.entries}
    } catch { return null } // Distinguish temporary storage failure from revocation.
}

export async function manageCoverage(db:DbRunner,owner:string,raw:string|undefined,scope:Target,now:string,change?:z.infer<typeof coverageChange>,defaultSchema?:string){
    let config:z.infer<typeof policy>
    try{
        if(!raw||raw.length>65536)return
        config=policy.parse(JSON.parse(raw))
    }catch{return}
    // The inspector resolves the connection default. Older bindings can omit
    // it. Match both representations only for the actual default schema.
    const selected=config.lists.filter(r=>tableMatches(scope,{...r,schema:r.schema??defaultSchema})&&
        (!scope.view||!r.view||r.view===scope.view))
    if(!selected.length)return
    const {key,raw:before,value}=await snapshot(db,owner,config.deployment,config.origin)
    const canPin=selected.every(mayPin)
    const scopes=[...new Set(selected.map(r=>r.schema))].map(schema=>({...scope,schema}))
    const applies=(e:Target)=>scopes.some(s=>matches(e,s))
    const disabled=!!scope.view&&value.entries.some(e=>!e.view&&scopes.some(s=>tableMatches(e,s))&&e.mode==='off')
    if(change){
        if(change.revision!==value.revision)return 'conflict'
        if((change.mode==='pinned'&&!canPin)||(disabled&&change.mode!=='inherit'))return 'restricted'
        value.entries=value.entries.filter(e=>!applies(e))
        if(change.mode!=='inherit')for(const s of scopes)value.entries.push({...s,mode:change.mode})
        if(value.entries.length>256)return 'restricted'
        value.revision++
        const next=JSON.stringify(value)
        const written=before===null
          ?await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[owner,key,next,now])
          :await db.exec('UPDATE settings SET value=?,updated_at=? WHERE tenant_slug=? AND key=? AND value=?',[next,now,owner,key,before])
        if(written!==1)return 'conflict'
    }
    return {revision:value.revision,canPin,disabled,mode:value.entries.find(applies)?.mode??'inherit',
        rules:selected.map(r=>({path:r.path,component:r.component,version:r.version,fields:r.fields,
            coverage:effective(r,scope.view??r.view,value.entries),maxRows:r.maxRows,maxAgeMinutes:r.maxAgeMinutes,maxBytes:r.maxBytes}))}
}
