import type {FormValues, PublicFormDraft} from '@frontbase/edge-core';
import type {DbRunner} from '@frontbase/edge-infra';
import {datasourceRunner, dialectOf, type Dialect} from '../db/datasource-runner.js';
import type {LiveLayoutHost} from './live-layout-reader.js';
import {mergeAccountConfig} from './providers/merge-account.js';
import { inspectTable } from './query/inspection.js';
import {datasourceSchema} from './datasource-schema.js';
import type {InquiryContext} from './inquiries.js';
import {savedWhere} from './saved-view-query.js';

type Target = NonNullable<PublicFormDraft['recordTarget']>;
const identifier = (name:string) => '"' + name.replace(/"/g,'""') + '"';
export const recordJournal = 'frontbase_form_write_receipts';
const outcomes = 'frontbase_form_write_outcomes';

/** A replay must witness a commit in the destination DB, including after a lost HTTP response. */
export async function commitFormRecord(db:DbRunner, dialect:Dialect, target:Target, fields:Record<string,string|string[]|boolean|null>,
    primary:string|undefined, recordId:string|null, key:string, hash:string, tableColumns?:Parameters<typeof savedWhere>[1]) {
    if (target.table.startsWith('frontbase_') || target.table.startsWith('sqlite_')) throw Error('reserved_target');
    const columns = Object.keys(fields);
    if (!columns.length || target.mode==='edit' && (!primary || recordId===null || columns.includes(primary))) throw Error('invalid_record_match');
    if (target.uniqueColumns?.some(column=>!columns.includes(column) || fields[column]==='' || fields[column]==null)) throw Error('invalid_duplicate_key');
    const pg = dialect==='postgres';
    if (!pg && !db.atomicWrite) throw Error('atomic_form_write_unavailable');
    const marker = pg ? 'frontbase_private.'+recordJournal : recordJournal;
    const result = pg ? 'frontbase_private.'+outcomes : outcomes;
    const param = (index:number) => pg ? '$'+index : '?';
    const table = (pg?'public.':'')+identifier(target.table);
    const read = async () => (await db.query('SELECT digest FROM '+marker+' WHERE id='+param(1),[key]))[0];
    const verify = (receipt:Record<string,unknown>) => {
        if(receipt.digest!==hash) throw Error('record_submission_conflict');
    };
    // Only a signed-in administrator using a published database Form reaches this facility.
    // The private ledger contains no submission values or credentials.
    if(pg) await db.exec('CREATE SCHEMA IF NOT EXISTS frontbase_private');
    await db.exec('CREATE TABLE IF NOT EXISTS '+marker+' (id TEXT PRIMARY KEY, digest TEXT NOT NULL)');
    await db.exec('CREATE TABLE IF NOT EXISTS '+result+' (id TEXT PRIMARY KEY, affected INTEGER NOT NULL CHECK(affected=1))');
    const previous = await read();
    if(previous) {verify(previous);return;}
    const values:unknown[] = columns.map(column=>Array.isArray(fields[column])?JSON.stringify(fields[column]):fields[column]);
    const offset = pg ? 2 : 0;
    const bind = columns.map((_,index)=>param(index+offset+1));
    const conflict = target.uniqueColumns ? ' ON CONFLICT ('+target.uniqueColumns.map(identifier).join(',')+') DO NOTHING' : '';
    let match = '';
    if (target.matchFilters?.length) {
        if (target.mode !== 'edit' || !tableColumns) throw Error('invalid_record_match');
        const predicate = savedWhere(dialect, tableColumns, target.matchFilters);
        const expression = predicate.sql.slice(' WHERE '.length);
        const shifted = pg ? expression.replace(/\$(\d+)/g, (_, index) => '$' + (Number(index) + columns.length + offset + 1)) : expression;
        match = ' AND (' + shifted + ')';
        values.push(recordId, ...predicate.params);
    } else if (target.mode === 'edit') values.push(recordId);
    const sql = target.mode==='create'
        ? 'INSERT INTO '+table+' ('+columns.map(identifier).join(',')+') '+(pg?'SELECT '+bind.join(',')+' FROM claim':'VALUES ('+bind.join(',')+')')+conflict
        : 'UPDATE '+table+' SET '+columns.map((column,index)=>identifier(column)+'='+bind[index]).join(',')+
          ' WHERE '+identifier(primary!)+'='+param(columns.length+offset+1)+match+(pg?' AND EXISTS (SELECT 1 FROM claim)':'');
    try {
        if (pg) {
            // All three writes are one PostgreSQL statement and commit or roll back together.
            await db.exec('WITH claim AS (INSERT INTO '+marker+'(id,digest) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id), '+
                'saved AS ('+sql+' RETURNING 1) INSERT INTO '+result+' SELECT id,(SELECT COUNT(*) FROM saved) FROM claim',[key,hash,...values]);
        } else {
            await db.atomicWrite!([
                {sql:'INSERT INTO '+marker+'(id,digest) VALUES (?,?)',params:[key,hash]},
                {sql,params:values},
                {sql:'INSERT INTO '+result+' VALUES (?,changes())',params:[key]},
            ]);
        }
    } catch (cause) {
        const winner = await read();
        if(!winner) throw cause;
        verify(winner);return;
    }
    const committed = await read();
    if(!committed)throw Error('record_commit_unconfirmed');
    verify(committed);
}

export async function writePublishedForm(host:LiveLayoutHost,target:Target,fields:FormValues,context:InquiryContext,key:string,hash:string) {
    const ds=await host.syncFor(context.owner).getDatasource(target.datasourceId);
    if(!ds || target.mode==='edit' && (context.recordId===null || context.collection!==target.collection)) throw Error('invalid_record_target');
    const config=await mergeAccountConfig(host.accountConfigFor,host.externalFetch,context.owner,ds.kind,ds.config);
    if(ds.kind==='supabase' && datasourceSchema(ds.kind,config,undefined)!=='public')throw Error('unsupported_record_schema');
    const db=datasourceRunner(ds.kind,config,host.externalFetch);
    try {
        const dialect=dialectOf(ds.kind);
        const schema=await inspectTable(db,dialect,target.table,{foreignKeys:false});
        const primary=schema.columns.filter(column=>column.primary_key);
        const mapped:Record<string,string|string[]|boolean|null>=Object.create(null);
        for(const [name,value] of Object.entries(fields)) {
            const column=schema.columns.find(column=>column.name===name);
            if(!column)throw Error('invalid_form_mapping');
            if(value==='' && target.mode==='create' && column.default_value!=null)continue;
            if(value==='' && column.nullable){mapped[name]=null;continue;}
            if(Array.isArray(value) && dialect==='postgres' && String(column.type).toLowerCase()==='array')
                mapped[name]='{'+value.map(item=>'"'+item.replaceAll('\\','\\\\').replaceAll('"','\\"')+'"').join(',')+'}';
            else mapped[name]=value;
        }
        await commitFormRecord(db,dialect,target,mapped,primary.length===1?primary[0]!.name:undefined,context.recordId,key,hash,schema.columns);
    } finally { await db.close?.(); }
}
