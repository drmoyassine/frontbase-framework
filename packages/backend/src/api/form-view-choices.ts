import type { ServingWork } from './live-serving-work.js';
import type { PublicFormDraft } from '@frontbase/edge-core';
import type { LiveLayoutHost } from './live-layout-reader.js';
import { datasourceRunner, dialectOf } from '../db/datasource-runner.js';
import { mergeAccountConfig } from './providers/merge-account.js';
import { scopedDatasourceConfig } from './datasource-schema.js';
import { nativePostgrestInspector } from './postgrest-inspector.js';
import { inspectTable } from './query/inspection.js';
import { savedWhere } from './saved-view-query.js';

type Source = NonNullable<PublicFormDraft['fields'][number]['savedView']>;
const limit = 2000;
const quote = (value: string) => '"' + value.replace(/"/g, '""') + '"';

// Only locale-derived calendar labels survive a render. Never retain the
// record's actual field, its choices, defaults, or a submission context.
const monthNames=new Map<string,string[]>();
const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
function monthLabel(locale:string,index:number){
    let names=monthNames.get(locale);
    if(!names){
        const format=new Intl.DateTimeFormat(locale,{timeZone:'UTC',month:'long',calendar:'gregory'});
        names=months.map((_,i)=>format.format(Date.UTC(2024,i,1)));
        if(monthNames.size>=16)monthNames.delete(monthNames.keys().next().value!);
        monthNames.set(locale,names);
    }
    return names[index]!;
}

export function recordFormChoices(record:Record<string,unknown>,path:string,locale:string){
    const raw=path.split('.').reduce<unknown>(
        (value,key)=>value && typeof value==='object' && Object.hasOwn(value,key)?(value as Record<string,unknown>)[key]:undefined,record);
    const values=[...new Set((Array.isArray(raw)?raw:typeof raw==='string'?raw.split(','):[])
        .filter((item):item is string=>typeof item==='string').map(item=>item.trim()).filter(item=>item && item.length<=80 && item!=='__other__'))].slice(0,64);
    return values.map(value=>{
        const month=path==='intakes'&&/^[a-z]{3,9}$/i.test(value)?months.indexOf(value.toLowerCase().slice(0,3)):-1;
        return {value,label:month>=0?monthLabel(locale,month):value};
    });
}

type Inspector=ReturnType<typeof nativePostgrestInspector>;
type Inspect=(key:string,load:()=>Inspector)=>Inspector;

/** Construct once per eligible public render, after resolving its owner,
 * publication, locale and audience. Nothing here survives a new request.
 * Localized labels can be reused. Dependent filtering and tickets cannot. */
export function requestFormChoices(host:LiveLayoutHost,owner:string,
    localize:(source:Source,rows:Awaited<ReturnType<typeof savedFormChoices>>)=>ReturnType<typeof savedFormChoices>,
    work?:ServingWork){
    const schemas=new Map<string,Inspector>();
    const choices=new Map<string,ReturnType<typeof savedFormChoices>>();
    const inspect:Inspect=(key,load)=>{
        const cached=schemas.get(key);
        if(cached)return cached;
        if(work)work.schemaReads++;
        const pending=load();
        if(schemas.size<4){
            schemas.set(key,pending);
            void pending.catch(()=>schemas.delete(key));
        }
        return pending;
    };
    return async(source:Source)=>{
        const key=JSON.stringify([source.datasourceId,source.schema,source.viewId,source.table,
            source.valueColumn,source.labelColumn,source.dependency?.column]);
        let pending=choices.get(key);
        if(!pending){
            if(work)work.choiceReads++;
            pending=savedFormChoices(host,owner,source,inspect).then(rows=>localize(source,rows));
            if(choices.size<16){
                choices.set(key,pending);
                void pending.catch(()=>choices.delete(key));
            }
        }else if(work)work.choiceReuses++;
        return (await pending).map(row=>({...row}));
    };
}

/** Only a server-resolved published form supplies this mapping. Restrict reads to
 * the owner's current Saved View filters and explicitly exposed binding columns. */
export async function savedFormChoices(host: LiveLayoutHost, owner: string, source: Source, inspect:Inspect=(_,load)=>load()) {
    const store = host.syncFor(owner);
    const [view, ds] = await Promise.all([store.getView?.(source.viewId), store.getDatasource(source.datasourceId)]);
    if (!ds || ds.id!==source.datasourceId || !view || view.id!==source.viewId || view.datasource_id !== ds.id || view.target_table !== source.table ||
        (view.source_schema ?? undefined) !== source.schema) throw Error('form_view_unavailable');
    const columns = [...new Set([source.valueColumn, source.labelColumn, ...(source.dependency ? [source.dependency.column] : [])])];
    if (!columns.every(column => (view.binding_columns ?? view.visible_columns)?.includes(column))) throw Error('form_columns_unavailable');
    const configuration=async()=>scopedDatasourceConfig(ds.kind,
        await mergeAccountConfig(host.accountConfigFor, host.externalFetch, owner, ds.kind, ds.config),source.schema);
    let rows: Record<string, unknown>[] = [];
    if (ds.kind === 'supabase') {
        const reader=await inspect(JSON.stringify([ds.id,source.schema]),async()=>
            nativePostgrestInspector(await configuration(),host.externalFetch));
        let total: number | undefined;
        do {
            const page = await reader.rows(view.target_table, {columns, filters:view.filters, sort:source.valueColumn, limit:500, offset:rows.length});
            if (!Number.isSafeInteger(page.total) || page.total<0 || page.total > limit || total !== undefined && total !== page.total || rows.length+page.records.length>page.total || !page.records.length && rows.length < page.total)
                throw Error('form_view_changed');
            total = page.total;
            rows.push(...page.records);
        } while (rows.length < total);
    } else {
        const runner = datasourceRunner(ds.kind, await configuration(), host.externalFetch);
        try {
            const dialect = dialectOf(ds.kind);
            const table = await inspectTable(runner,dialect,view.target_table,{foreignKeys:false});
            if (!columns.every(key => table.columns.some(column => column.name === key))) throw Error('form_columns_unavailable');
            const where = savedWhere(dialect,table.columns,view.filters,table.table);
            rows = await runner.query(`SELECT ${columns.map(quote).join(',')} FROM ${quote(table.table)}${where.sql} ORDER BY ${quote(source.valueColumn)} LIMIT ${limit + 1}`,where.params);
        } finally { await runner.close?.(); }
    }
    if (rows.length > limit) throw Error('form_view_too_large');
    const seen = new Set<string>();
    return rows.flatMap(row => {
        const id = row[source.valueColumn], label = row[source.labelColumn];
        const parent = source.dependency ? row[source.dependency.column] : undefined;
        if (source.dependency && parent == null) return [];
        if ((typeof id !== 'string' && typeof id !== 'number') || !String(id) || String(id).length > 254 ||
            id === '__other__' || seen.has(String(id)) || typeof label !== 'string' || !label || label.length > 1000 ||
            (parent !== undefined && typeof parent !== 'string' && typeof parent !== 'number')) throw Error('invalid_form_option');
        seen.add(String(id));
        return [{value:String(id), recordKey:id, label, ...(parent !== undefined && {parent:String(parent)})}];
    });
}
