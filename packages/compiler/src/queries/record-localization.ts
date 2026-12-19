/** Only server-owned, introspected column metadata may enter this plan. */
export type RecordLocalizationColumn = { name: string; kind: 'text' | 'number' | 'boolean' | 'date' };
export type RecordLocalizationSql = {
    tenantId: string;
    projectId: string;
    connectionId: string;
    collection: string;
    locale: string;
    keys: string[];
    fields: RecordLocalizationColumn[];
    legacy?: {collection:string; keyColumn:string};
};

export function recordSqlIdentifier(name: string): string {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(name)) throw Error('invalid_record_localization_identifier');
    return '"' + name + '"';
}

/** The SQL join and overlay are shared by directory detail and general Saved Views. */
export function recordLocalizationJoin(plan: RecordLocalizationSql, alias: string, bind: (value: unknown) => string, translationAlias = 'fb_locale') {
    const source = recordSqlIdentifier(alias), target = recordSqlIdentifier(translationAlias);
    const columns = new Map(plan.fields.map(field => [field.name, field.kind]));
    const ordered = [...plan.keys].sort();
    if (!ordered.length || new Set(ordered).size !== ordered.length) throw Error('record_localization_key_required');
    const makeKey = (label:(name:string)=>string) => 'jsonb_build_array(' + ordered.map(name =>
        "jsonb_build_object('column'," + bind(label(name)) + "::text,'value'," + source + '.' + recordSqlIdentifier(name) + ')'
    ).join(',') + ')';
    const key=makeKey(name=>name);
    const relation = (ref:string, keySql:string, connection:string, collection:string) =>
        ' LEFT JOIN translations.record_localizations_v1 ' + ref
        + ' ON ' + ref + '.tenant_id=' + bind(plan.tenantId)
        + ' AND ' + ref + '.project_id=' + bind(plan.projectId)
        + ' AND ' + ref + '.connection_id=' + bind(connection)
        + ' AND ' + ref + '.collection=' + bind(collection)
        + ' AND ' + ref + ".record_hash=sha256(convert_to((" + keySql + ")::text,'UTF8'))"
        + ' AND ' + ref + '.record_key=' + keySql
        + ' AND ' + ref + '.locale=' + bind(plan.locale);
    const legacy=plan.legacy && ordered.length===1 && ordered[0]===plan.legacy.keyColumn ? plan.legacy : undefined;
    const legacyTarget=recordSqlIdentifier(translationAlias+'_legacy');
    const join=relation(target,key,plan.connectionId,plan.collection) + (legacy
        ? relation(legacyTarget,makeKey(()=> 'id'),'frontbase:publication',legacy.collection) : '');
    const expressions = new Map<string, string>();
    return { join, value(name: string, identity = name) {
        const original = source + '.' + recordSqlIdentifier(name);
        const kind = columns.get(name);
        if (!kind || ordered.includes(name)) return original;
        const cacheKey = name + ':' + identity;
        const cached = expressions.get(cacheKey);
        if (cached) return cached;
        const fieldValue = (ref:string,keyName:string) => '(' + ref + '.fields->' + bind(keyName) + '::text)';
        const primary=fieldValue(target,name);
        const historical=legacy?fieldValue(legacyTarget,identity):undefined;
        const selected=historical ? '(CASE WHEN coalesce(('+primary+"->>'sequence')::bigint,-1)>=coalesce(("
            +historical+"->>'sequence')::bigint,-1) THEN "+primary+' ELSE '+historical+' END)' : primary;
        const value='('+selected+"->'value')";
        const text = '(' + value + " #>> '{}')";
        const types = { text: 'text', number: 'numeric', boolean: 'boolean', date: 'date' } as const;
        const type = types[kind];
        const compatible = kind === 'number' ? "jsonb_typeof(" + value + ")='number'"
            : kind === 'boolean' ? "jsonb_typeof(" + value + ")='boolean'"
            : kind === 'date' ? "jsonb_typeof(" + value + ")='string'"
            : "jsonb_typeof(" + value + ")='string' AND position('{{' in " + text + ")=0 AND position('{%' in " + text + ")=0";
        const parsed=kind==='date'?'coalesce(translations.record_localization_date_v1('+text+'),'+original+')':text+'::'+type;
        const sql = "CASE WHEN " + selected + "->'withdrawn'='true'::jsonb THEN "+original
            +" WHEN "+value+"='null'::jsonb THEN NULL WHEN "+compatible+' THEN '+parsed+' ELSE '+original+' END';
        expressions.set(cacheKey, sql);
        return sql;
    }};
}

/** Keep count present for empty/out-of-range pages, with ordering inside the payload. */
export function localizedPageSql(filtered: string, order: string, limit: string, offset: string, projection = '*') {
    return 'WITH fb_filtered AS MATERIALIZED (' + filtered + '), fb_page AS (SELECT ' + projection
        + ', row_number() OVER (ORDER BY ' + order + ') AS fb_row_position FROM fb_filtered'
        + ' ORDER BY ' + order + ' LIMIT ' + limit + ' OFFSET ' + offset + ')'
        + " SELECT (SELECT count(*) FROM fb_filtered) AS total, coalesce((SELECT jsonb_agg(to_jsonb(fb_page)-'fb_row_position'"
        + " ORDER BY fb_row_position) FROM fb_page),'[]'::jsonb) AS rows";
}

export function localizedPageResult(result: Record<string, unknown>[], limit: number) {
    const total = Number(result[0]?.total), rows = result[0]?.rows;
    if (result.length !== 1 || !Number.isSafeInteger(total) || total < 0 || !Array.isArray(rows)
        || rows.length > limit || rows.length > total || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row)))
        throw Error('record_localization_page_invalid');
    return { total, rows: rows as Record<string, unknown>[] };
}
