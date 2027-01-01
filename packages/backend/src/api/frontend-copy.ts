import {z} from 'zod';
import type {DbRunner} from '@frontbase/edge-infra';
import type {PageLayoutData} from '@frontbase/edge-core';
import {homepageDisplayFields,homepageDisplayLayout,applyHomepageDisplayFields,isSourceRecordScalar,type DisplayField,type DisplaySurfacePlan} from '@frontbase/edge-core/localization';
import {publicationHash} from './publication-hash.js';

const hash=z.string().regex(/^[a-f0-9]{64}$/);
const copyEntry=z.object({id:hash,locale:z.string().min(2).max(40),source:hash,text:z.string().min(1).max(12000)}).strict();
const catalogSchema=z.object({version:z.literal(1),operationId:z.string().uuid(),parent:hash.nullable(),actor:z.string().min(1).max(160),at:z.string(),entries:z.array(copyEntry).max(4000)}).strict();
type Catalog=z.infer<typeof catalogSchema>;
const verifiedCopyCatalogs=new Map<string,{raw:string;catalog:Catalog}>();
const ACTIVE='frontend_copy:active:v1',key=(digest:string)=>'frontend_copy:version:v1:'+digest;
export class FrontendCopyConflict extends Error {}
export const frontendEditorRoles=new Set(['owner','admin','tenant_admin','master_admin','master_admin_root']);
export function frontendEditorAllowed(user:unknown):boolean{return !!user&&frontendEditorRoles.has(String((user as {role?:string}).role??''));}
export type CopyField=DisplayField&{id:string;source:string;current:string};

/** Display identities are the existing locale inventory's identities, never arbitrary browser paths.
 * Shared managed menus and keyed records deliberately have no page-position identity. */
export function copyFieldIdentity(pageId:string,field:DisplayField,layout:PageLayoutData):unknown{
    if(field.record)return ['record',field.record.connectionId,field.record.collection,[...field.record.key].sort((a,b)=>a.column.localeCompare(b.column)),field.fieldKey??field.path.at(-1)];
    if(field.blockId.startsWith('managed-menu-')){
        const find=(nodes:PageLayoutData['content']):PageLayoutData['content'][number]|undefined=>{for(const node of nodes){if(node.id===field.blockId)return node;const child=find(node.children??[]);if(child)return child;}return undefined;};
        const node=find(layout.content);let value:any=node,itemId:string|undefined;
        for(const part of field.path){value=value?.[part];if(value&&typeof value==='object'&&typeof value.id==='string')itemId=value.id;}
        if(itemId)return ['menu',field.blockId,itemId,'label'];
        return ['menu',field.blockId,field.path];
    }
    return ['component',pageId,field.blockId,field.versionId??'default',field.identityPath??field.path];
}
export function copyDisplayLayout(input:PageLayoutData):PageLayoutData{
    const layout=homepageDisplayLayout(input);
    if(input.root?.localeMessages)layout.root={...layout.root,localeMessages:input.root.localeMessages};
    return layout;
}
const isCopyField=(field:DisplayField,includeRecords:boolean)=>
    (includeRecords||!field.record)&&(!field.path.includes('initialRows')||!!field.record);

const copyIdentityHashes=new Map<string,string>();
async function projectedCopyId(owner:string,pageId:string,field:DisplayField,layout:PageLayoutData):Promise<string>{
    const identity=copyFieldIdentity(pageId,field,layout);
    if(field.record)return publicationHash(identity);
    const key=JSON.stringify([owner,identity]);
    const cached=copyIdentityHashes.get(key);
    if(cached)return cached;
    const id=await publicationHash(identity);
    // Reuse only settled hashes of named layout fields. The current catalog,
    // source text and record membership still come from each request.
    if(key.length<=768){
        if(copyIdentityHashes.size>=2048)copyIdentityHashes.delete(copyIdentityHashes.keys().next().value!);
        copyIdentityHashes.set(key,id);
    }
    return id;
}

export async function copyFields(pageId:string,layout:PageLayoutData,locale:string,catalog:Catalog|null,includeRecords=true,includeSourceRecordScalars=false):Promise<CopyField[]>{
    const entries=new Map(catalog?.entries.filter(entry=>entry.locale===locale).map(entry=>[entry.id,entry])??[]);
    return Promise.all(homepageDisplayFields(layout,undefined,{includeSourceRecordScalars}).filter(field=>isCopyField(field,includeRecords)).map(async field=>{
        const id=await publicationHash(copyFieldIdentity(pageId,field,layout)),source=await publicationHash(field.sourceValue??field.text),entry=entries.get(id);
        return {...field,id,source,current:!field.sourceOnly&&entry?.source===source?entry.text:field.text};
    }));
}
export class FrontendCopyStore{
    constructor(private db:DbRunner,private owner:string){if(!owner)throw Error('copy_owner_required');}
    async read():Promise<{hash:string|null;catalog:Catalog|null}>{
        const rows=await this.db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[this.owner,ACTIVE]);
        if(!rows.length)return {hash:null,catalog:null};
        const digest=hash.parse(JSON.parse(String(rows[0]!.value)));
        const version=await this.db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[this.owner,key(digest)]);
        const raw=version.length?String(version[0]!.value):null;
        if(raw===null||raw.length>2*1024*1024)throw Error('copy_unavailable');
        const scope=JSON.stringify([this.owner,digest]);
        const cached=verifiedCopyCatalogs.get(scope);
        if(cached?.raw===raw)return {hash:digest,catalog:cached.catalog};
        const catalog=catalogSchema.parse(JSON.parse(raw));
        if(await publicationHash(catalog)!==digest)throw Error('copy_unavailable');
        // Check ownership, the current pointer, and exact bytes on every read.
        // The cached object only avoids revalidating an identical snapshot.
        if(raw.length<=131072){
            for(const entry of catalog.entries)Object.freeze(entry);
            Object.freeze(catalog.entries);
            Object.freeze(catalog);
            if(verifiedCopyCatalogs.size>=8)verifiedCopyCatalogs.delete(verifiedCopyCatalogs.keys().next().value!);
            verifiedCopyCatalogs.set(scope,{raw,catalog});
        }
        return {hash:digest,catalog};
    }
    /** One pointer CAS publishes the complete batch. Prepared versions are immutable recovery receipts. */
    async save(expected:string|null,entries:z.infer<typeof copyEntry>[],operationId:string,actor:string,at:string){
        const prior=await this.read();
        if(prior.hash!==expected)throw new FrontendCopyConflict('copy_changed');
        const merged=new Map(prior.catalog?.entries.map(entry=>[JSON.stringify([entry.locale,entry.id]),entry])??[]);
        for(const entry of entries){copyEntry.parse(entry);merged.set(JSON.stringify([entry.locale,entry.id]),entry);}
        const catalog=catalogSchema.parse({version:1,operationId,parent:expected,actor,at,entries:[...merged.values()].sort((a,b)=>(a.locale+a.id).localeCompare(b.locale+b.id))});
        const raw=JSON.stringify(catalog);if(new TextEncoder().encode(raw).byteLength>2*1024*1024)throw Error('copy_capacity');
        const digest=await publicationHash(catalog);
        await this.db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[this.owner,key(digest),raw,at]);
        const stored=await this.db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[this.owner,key(digest)]);
        if(!stored.length||await publicationHash(catalogSchema.parse(JSON.parse(String(stored[0]!.value))))!==digest)throw Error('copy_unavailable');
        const changed=expected===null?await this.db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[this.owner,ACTIVE,JSON.stringify(digest),at]):await this.db.exec('UPDATE settings SET value=?,updated_at=? WHERE tenant_slug=? AND key=? AND value=?',[JSON.stringify(digest),at,this.owner,ACTIVE,JSON.stringify(expected)]);
        if(changed!==1)throw new FrontendCopyConflict('copy_changed');
        return {hash:digest,operationId,saved:entries.length};
    }
}
export async function projectFrontendCopy(db:DbRunner,owner:string,pageId:string,layout:PageLayoutData,locale:string,includeRecords=true,plan?:DisplaySurfacePlan){
    return applyCurrentCopy(await new FrontendCopyStore(db,owner).read(),owner,pageId,layout,locale,includeRecords,plan);
}

// Keep the verified catalog within this list request. A new request always
// checks the current pointer, including after a project switch or a revocation.
export async function sourceCopyForList(db:DbRunner,owner:string,resolveLocale:()=>Promise<string>){
    const current=await new FrontendCopyStore(db,owner).read();
    if(!current.catalog)return null;
    const locale=await resolveLocale();
    return (pageId:string,layout:PageLayoutData)=>applyCurrentCopy(current,owner,pageId,layout,locale);
}

async function applyCurrentCopy(current:Awaited<ReturnType<FrontendCopyStore['read']>>,owner:string,pageId:string,layout:PageLayoutData,locale:string,includeRecords=true,plan?:DisplaySurfacePlan){
    if(!current.catalog)return {layout,hash:null};
    const display=copyDisplayLayout(layout);
    const entries=new Map(current.catalog.entries.filter(entry=>entry.locale===locale).map(entry=>[entry.id,entry]));
    const values=new Map<string,string>();
    if(!entries.size)return {layout:applyHomepageDisplayFields(display,values,{partial:true,fields:[]}),hash:current.hash};
    const fields=homepageDisplayFields(display,plan).filter(field=>isCopyField(field,includeRecords));
    const matched=await Promise.all(fields.map(async field=>{
        const entry=entries.get(await projectedCopyId(owner,pageId,field,display));
        if(!entry||entry.text===field.text||entry.source!==await publicationHash(field.text))return;
        values.set(JSON.stringify([field.blockId,field.versionId??'default',field.path]),entry.text);
        return field;
    }));
    return {layout:applyHomepageDisplayFields(display,values,{partial:true,fields:matched.filter(field=>field!==undefined)}),hash:current.hash};
}
/** Hydrated list reads use the same record-key identity as initial HTML, never row offsets. */
export async function projectFrontendCopyRows(db:DbRunner,owner:string,binding:Record<string,any>,rows:Record<string,unknown>[],locale:string){
    const {catalog}=await new FrontendCopyStore(db,owner).read();if(!catalog)return rows;
    const entries=new Map(catalog.entries.filter(entry=>entry.locale===locale).map(entry=>[entry.id,entry]));
    return Promise.all(rows.map(async row=>{
        if(typeof row.id!=='string'&&typeof row.id!=='number')return row;
        const result={...row};
        for(const [column,value]of Object.entries(row)){
            if(column==='id'||typeof value!=='string'||isSourceRecordScalar(value,binding.dataSourceId==='frontbase:publication'?column:undefined)||value.length>12000)continue;
            const field:DisplayField={blockId:'',path:['props','initialRows','0',column],text:value,label:column,record:{connectionId:binding.dataSourceId,collection:binding.tableName,key:[{column:'id',value:row.id}]}};
            const id=await publicationHash(copyFieldIdentity('',field,{content:[]})),entry=entries.get(id);
            if(entry&&entry.source===await publicationHash(value))result[column]=entry.text;
        }
        return result;
    }));
}
