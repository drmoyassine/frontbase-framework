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

/** Only a server-resolved published form supplies this mapping. Restrict reads to
 * the owner's current Saved View filters and explicitly exposed binding columns. */
export async function savedFormChoices(host: LiveLayoutHost, owner: string, source: Source) {
    const store = host.syncFor(owner);
    const [view, ds] = await Promise.all([store.getView?.(source.viewId), store.getDatasource(source.datasourceId)]);
    if (!ds || !view || view.datasource_id !== ds.id || view.target_table !== source.table ||
        (view.source_schema ?? undefined) !== source.schema) throw Error('form_view_unavailable');
    const columns = [...new Set([source.valueColumn, source.labelColumn, ...(source.dependency ? [source.dependency.column] : [])])];
    if (!columns.every(column => (view.binding_columns ?? view.visible_columns)?.includes(column))) throw Error('form_columns_unavailable');
    const merged = await mergeAccountConfig(host.accountConfigFor, host.externalFetch, owner, ds.kind, ds.config);
    const config = scopedDatasourceConfig(ds.kind, merged, source.schema);
    let rows: Record<string, unknown>[] = [];
    if (ds.kind === 'supabase') {
        const reader = await nativePostgrestInspector(config, host.externalFetch);
        let total: number | undefined;
        do {
            const page = await reader.rows(view.target_table, {columns, filters:view.filters, sort:source.valueColumn, limit:500, offset:rows.length});
            if (!Number.isSafeInteger(page.total) || page.total<0 || page.total > limit || total !== undefined && total !== page.total || !page.records.length && rows.length < page.total)
                throw Error('form_view_changed');
            total = page.total;
            rows.push(...page.records);
        } while (rows.length < total);
    } else {
        const runner = datasourceRunner(ds.kind, config, host.externalFetch);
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
