import {z} from 'zod';
import type {DbRunner} from '@frontbase/edge-infra';
import {directorySource,directoryViewRole,type DirectoryConfiguration} from '@frontbase/edge-core/directory/configuration';
import type {RecordLocalizationColumn} from '@frontbase/compiler/queries/directory';

const columnName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/)
    .refine(value=>!['__proto__','prototype','constructor'].includes(value));
const fieldsSchema = z.array(z.object({name:columnName,mode:z.enum(['source','localized'])}).strict()).max(128)
    .refine(fields=>new Set(fields.map(field=>field.name)).size===fields.length);
export const recordLocalizationSaveSchema = z.object({expectedRevision:z.number().int().safe().nonnegative(),fields:fieldsSchema}).strict();
const stored = z.object({
    revision:z.number().int().safe().positive(),
    joinedProjectId:z.string().max(200).nullable(),
    columns:z.array(z.object({name:columnName,type:z.string().max(160),nullable:z.boolean(),primary_key:z.boolean()}).strict()).max(512),
    keys:z.array(columnName).min(1).max(16),
    fields:z.array(z.object({name:columnName,mode:z.enum(['source','localized']),kind:z.enum(['text','number','boolean','date'])}).strict()).max(128),
}).strict();
export type RecordLocalizationPolicy = z.infer<typeof stored>;
export type RecordLocalizationTarget = {datasourceId:string;schema:string;table:string};
export type RecordLocalizationLegacy = {collection:string;keyColumn:string;fields:Record<string,string>};

/** Only the published Saved View identity can opt into its historical record keys. */
export function recordLocalizationLegacy(config:DirectoryConfiguration,binding:{dataSourceId:unknown;viewId:unknown;tableName:unknown}):RecordLocalizationLegacy|undefined {
    const role=directoryViewRole(config,binding);
    if(!role)return;
    const {fieldMapping}=directorySource(config,role);
    if(!fieldMapping.id)return;
    const fields=new Map<string,string>();
    for(const [legacy,column] of Object.entries(fieldMapping)){
        if(column&&!fields.has(column))fields.set(column,legacy);
    }
    return {collection:{institution:'institutions',program:'programs',article:'articles'}[role],keyColumn:fieldMapping.id,fields:Object.fromEntries(fields)};
}
export const recordLocalizationCollection=(schema:string,table:string)=>schema==='public'?table:schema+'.'+table;
export const recordPolicyKey=(target:RecordLocalizationTarget)=>'record_localization:v1:'+JSON.stringify([target.datasourceId,target.schema,target.table]);

export function recordFieldKind(type:string):RecordLocalizationColumn['kind']|undefined {
    const t=type.toLowerCase();
    if (['text','varchar','character varying','character','char'].includes(t)) return 'text';
    if (['smallint','integer','bigint','numeric','decimal','real','double precision'].includes(t)) return 'number';
    if (t==='boolean') return 'boolean';
    if (t==='date') return 'date';
}

export class RecordLocalizationPolicies {
    constructor(private readonly db:DbRunner,private readonly owner:string) {}

    private async raw(target:RecordLocalizationTarget) {
        const rows=await this.db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[this.owner,recordPolicyKey(target)]);
        return rows.length ? String(rows[0]!.value) : null;
    }

    async get(target:RecordLocalizationTarget) {
        const raw=await this.raw(target);
        return raw===null ? null : stored.parse(JSON.parse(raw));
    }

    async save(target:RecordLocalizationTarget, values:Omit<RecordLocalizationPolicy,'revision'>, expectedRevision:number, now:string) {
        const raw=await this.raw(target);
        if ((raw===null?0:stored.parse(JSON.parse(raw)).revision)!==expectedRevision) return null;
        const next=stored.parse({revision:expectedRevision+1,...values});
        const value=JSON.stringify(next), key=recordPolicyKey(target);
        const written=raw===null
            ? await this.db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[this.owner,key,value,now])
            : await this.db.exec('UPDATE settings SET value=?,updated_at=? WHERE tenant_slug=? AND key=? AND value=?',[value,now,this.owner,key,raw]);
        return written===1 ? next : null;
    }
}
