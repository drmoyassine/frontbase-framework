import { z } from 'zod';
import { requireDirectorySourceConfiguration, parseEditorialBody, detailTextFields, type DirectoryConfiguration } from '@frontbase/edge-core/directory/contract';
import { defineQueries, type QueryRegistry, type QueryDef, type QueryContext } from './defineQueries.js';
import { sitePublicationArtifactSchema, type SitePublicationArtifact } from '@frontbase/edge-core/directory/publication';
import type { DetailBindingColumns } from '@frontbase/edge-core';
import {localizedPageResult,localizedPageSql,recordLocalizationJoin,type RecordLocalizationSql} from './record-localization.js';
export {localizedPageResult,localizedPageSql,recordLocalizationJoin,recordSqlIdentifier,type RecordLocalizationSql,type RecordLocalizationColumn} from './record-localization.js';

const roles = ['institution', 'program', 'city', 'article', 'page'] as const;
const detailOnlyFields = new Set<string>(['body', 'gallery', 'website', ...detailTextFields]);
const programListFields = new Set(['degree', 'duration', 'durationUnit', 'tuition', 'currency', 'intakes']);
const validSlug = (value: unknown): value is string =>
    typeof value === 'string' && value.length <= 120 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const missingPath = (value: unknown) => value == null || typeof value === 'string' && !value.trim();
const localPath = z.string().max(400).refine(v => {
    try { const d = decodeURIComponent(v); return v.startsWith('/') && !d.startsWith('//') && !/[\\?#\s\x00-\x20]/.test(d) && !d.split('/').some(p => p === '.' || p === '..'); }
    catch { return false; }
});
export const directoryPreviewSchema = z.object({
    source: z.enum(['published','connected']).optional(), expectedCapture: z.string().regex(/^[a-f0-9]{64}$/).optional(), expectedRevision: z.number().int().positive(), role: z.enum(roles), mode: z.enum(['list', 'detail']),
    params: z.object({ q: z.string().trim().max(100).optional(), offset: z.number().int().min(0).max(19999).optional(),
        limit: z.number().int().min(1).max(48).optional(), institutionId: z.union([z.string().max(128).min(1), z.number().int().positive()]).optional(),
        recordIds: z.array(z.string().min(1).max(160)).min(1).max(100).optional(), includeRouteTitle: z.literal(true).optional(),
        choices: z.array(z.enum(['degree','intakes'])).min(1).max(2).optional(),
        programFilters: z.array(z.discriminatedUnion('op',[
            z.object({field:z.enum(['degree','intakes']), value:z.string().trim().min(1).max(100), op:z.enum(['eq','contains'])}).strict(),
            z.object({field:z.enum(['degree','intakes']), value:z.array(z.string().trim().min(1).max(100)).min(1).max(24), op:z.literal('in')}).strict(),
        ])).max(2).optional(),
        sort: z.enum(['title-asc','title-desc']).optional(), match: z.enum(['contains','startsWith','equals']).optional(), path: localPath.optional(),
        id:z.union([z.string().min(1).max(128),z.number().int().positive()]).optional() }).strict().default({}),
}).strict();

/** Original identity only: no slug generation, foreign origins or traversal. */
export function directoryOriginalPath(value: unknown, origin: string): string | null {
    if (typeof value !== 'string' || !value) return null;
    try {
        const path = value.startsWith('/') ? value : (() => { const u = new URL(value); return u.origin === origin && !u.search && !u.hash && !u.username && !u.password ? u.pathname : ''; })();
        return localPath.safeParse(path).success ? path : null;
    } catch { return null; }
}

/** Registered, server-only authoring queries. Not a public approval/activation. */
export function createDirectoryQueries(input: DirectoryConfiguration, owner: string, dialect: 'postgres' | 'sqlite',
    query: (sql: string, params: unknown[]) => Promise<Record<string, unknown>[]>, viewScope?: DirectoryViewScope) : QueryRegistry {
    return directoryRegistry(input,owner,dialect,query,true,viewScope);
}

/** Server-side published binding executor. Configuration must come from an owned published
 * layout, never request input. Uses the same parameter, projection and scope compiler as preview. */
export function createLiveDirectoryQueries(input:DirectoryConfiguration,owner:string,dialect:'postgres'|'sqlite',
    query:(sql:string,params:unknown[])=>Promise<Record<string,unknown>[]>,viewScope?:DirectoryViewScope,localePlan?:DirectoryLocalePlan,includeParent=false):QueryRegistry{
    return directoryRegistry(input,owner,dialect,query,false,viewScope,localePlan,includeParent);
}

/** Resolved for the current request by the host from owned Saved Views. */
type DirectoryViewScope=((role:'institution'|'program'|'article',alias:string)=>{sql:string;params:unknown[]}|undefined)
    & {detailColumns?:DetailBindingColumns};

export type DirectoryLocalePlan=(role:'institution'|'program'|'article'|'city'|'page')=>RecordLocalizationSql|undefined;

// Compiled configuration only: never credentials, query results or request identities.
type DirectoryRead=(sql:string,params:unknown[])=>Promise<Record<string,unknown>[]>;
type DirectoryPlan=Record<string,Omit<QueryDef,'execute'>&{execute:(raw:Record<string,unknown>,ctx:QueryContext,read:DirectoryRead,viewScope?:DirectoryViewScope,localePlan?:DirectoryLocalePlan,programValues?:unknown[])=>Promise<Record<string,unknown>[]>}>;
const liveConfigurations=new Map<string,ReturnType<typeof requireDirectorySourceConfiguration>&{plans:Map<string,DirectoryPlan>}>();
function liveConfiguration(input:DirectoryConfiguration){
    const key=JSON.stringify(input),cached=liveConfigurations.get(key);if(cached)return cached;
    const compiled={...requireDirectorySourceConfiguration(input),plans:new Map<string,DirectoryPlan>()};
    if(key.length<=65536){if(liveConfigurations.size>=16)liveConfigurations.delete(liveConfigurations.keys().next().value!);liveConfigurations.set(key,compiled);}
    return compiled;
}

function directoryRegistry(input:DirectoryConfiguration,owner:string,dialect:'postgres'|'sqlite',
    query:(sql:string,params:unknown[])=>Promise<Record<string,unknown>[]>,authoring:boolean,viewScope?:DirectoryViewScope,localePlan?:DirectoryLocalePlan,includeParent=false):QueryRegistry{
    if(!owner)throw Error('directory_configuration_incomplete');
    const compiled=authoring?null:liveConfiguration(input);
    const {configuration:c,sources}=compiled??requireDirectorySourceConfiguration(input);
    const quote = (name: string) => { if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error('invalid_mapping'); return `"${name}"`; };
    const city = sources.city, institution = sources.institution;
    const slugRoute = c.routes.institutionSlug;
    const slugPrefix = slugRoute?.pattern.slice(0, -'{slug}/'.length);
    const setSlugPath = (value: unknown) => slugPrefix !== undefined && validSlug(value)
        ? slugPrefix + value + '/' : null;
    const programRoute = c.routes.programSlug;
    const programPrefix = programRoute?.pattern.slice('{institutionPath}'.length, -'{slug}/'.length) ?? '';
    const logos = c.directoryViewProjection && new Map(c.directoryViewProjection.logoReplacements.map(rule=>[rule.from,rule.to]));
    // Cache only validated compiler definitions. Runners, credentials, principals and
    // rows are injected per call and are never retained in this plan cache.
    const planKey=JSON.stringify([owner,dialect]);
    let registry=compiled?.plans.get(planKey);
    if(!registry){
    registry={} as DirectoryPlan;
    for (const role of roles) for (const mode of (authoring?['list','detail']:['list','detail','count','routes']) as ('list'|'detail'|'count'|'routes')[]) {
        if (role === 'city' && mode === 'detail') continue; // cities have no preserved-path mapping yet
        if(role==='city'&&mode==='routes')continue;
        const mapping = sources[role === 'page' ? 'article' : role];
        if ((role === 'article' || role === 'page') && !mapping.tableName) continue;
        const parameters=directoryPreviewSchema.shape.params.removeDefault().extend({
            translatedTitles:z.array(z.tuple([z.string(),z.string()])).max(1000).optional(),
            sitemap:z.literal(true).optional(),
            withTotal:z.literal(true).optional(),
            offset:z.number().int().min(0).max(mode==='routes'?6399999:19999).optional(),
            limit:z.number().int().min(1).max(mode==='routes'?128:48).optional(),
        });
        const paramsSchema = parameters.default({}).refine(p=>!p.sitemap||!authoring&&(mode==='routes'||mode==='count')).refine(p => (!p.translatedTitles || !authoring && !!p.q && (mode==='list'||mode==='count'))).refine(p => mode === 'detail'
            ? (Number(!!p.path)+Number(p.id!==undefined)===1) && p.q === undefined && p.offset === undefined && p.limit === undefined && p.institutionId === undefined && p.sort === undefined && p.match === undefined
            : p.path === undefined && p.id===undefined && (p.institutionId === undefined || role === 'program') && (mode==='routes' && p.sitemap===true
                || (p.limit ?? c.browsing.pageSize) <= c.browsing.pageSize && (p.offset??0)<=19999));
        registry[`directory.${role}.${mode}`] = { scope: 'tenant', ttlSeconds: 0, params: paramsSchema,
            execute: async (raw, ctx, query, viewScope, localePlan, programValues) => {
                if (ctx.tenant !== owner || authoring&&!ctx.user) throw new Error('principal_context_required');
                const p = programValues ? {} as z.infer<typeof paramsSchema> : paramsSchema.parse(raw);
                if (p.programFilters?.length && (role !== 'program' || !['list','count'].includes(mode))) throw Error('invalid_program_filter');
                const values: unknown[] = programValues?.slice()??[]; const bind = (v: unknown) => { values.push(v); return dialect === 'postgres' ? `$${values.length}` : '?'; };
                const field = (alias: string, name: string) => `${alias}.${quote(name)}`;
                const institutionSlug = role === 'institution' ? slugRoute : undefined;
                const programSlug = role === 'program' && (mode !== 'count' || p.sitemap) ? programRoute : undefined;
                const originalPathMatch = (column: string, path: string) =>
                    `${column} = ${bind(path)} OR ${column} = ${bind(c.site.origin + path)}`;
                const institutionPathMatch = (alias: string, path: string) => {
                    const column = field(alias, institution.fieldMapping.originalPath);
                    let predicate = originalPathMatch(column, path);
                    if (slugRoute && path.startsWith(slugPrefix!)) {
                        const slug = path.slice(slugPrefix!.length, -1);
                        if (setSlugPath(slug) === path)
                            predicate += ` OR (NULLIF(TRIM(${column}), '') IS NULL AND ${field(alias, slugRoute.field)} = ${bind(slug)})`;
                    }
                    return predicate;
                };
                const scoped = (alias: string, m: typeof mapping, recordRole?: 'institution'|'program'|'article') => {
                    const base = `${field(alias, m.filter.column)} = ${bind(m.filter.value)}`;
                    const extra = recordRole && viewScope?.(recordRole, alias);
                    if (!extra?.sql) return base;
                    const offset=values.length;
                    values.push(...extra.params);
                    const predicate=dialect==='postgres'?extra.sql.replace(/\$(\d+)/g,(_,n)=>'$'+(offset+Number(n))):extra.sql;
                    return `(${base} AND (${predicate}))`;
                };

                const cityExists = (alias: string) => `EXISTS (SELECT 1 FROM ${quote(city.tableName)} dc WHERE ${field('dc', city.fieldMapping.id)} = ${field(alias, institution.fieldMapping.cityId)} AND ${scoped('dc', city)})`;
                const where = [scoped('d', mapping, role==='page'?'article':role==='city'?undefined:role)];
                // Canonical editorial records have an explicit public status. Live reads must
                // never replace the former approval fence with unrestricted draft reads.
                if(!authoring&&(role==='article'||role==='page'))where.push(`${field('d','status')} = ${bind('published')}`);
                if (role === 'article' || role === 'page') where.push(`${field('d', mapping.fieldMapping.contentRole)} = ${bind(role)}`, `${field('d', mapping.fieldMapping.sourceOrigin)} = ${bind(c.site.origin)}`);
                if (role === 'institution') where.push(cityExists('d'));
                const programList = role === 'program' && mode === 'list';
                let joins = '';
                if (role === 'program') {
                    const parentKey = `${field('di', institution.fieldMapping.id)} = ${field('d', mapping.fieldMapping.institutionId)}`;
                    if (programList) {
                        joins = ` JOIN ${quote(institution.tableName)} di ON ${parentKey} JOIN ${quote(city.tableName)} dc ON ${field('dc', city.fieldMapping.id)} = ${field('di', institution.fieldMapping.cityId)}`;
                        where.push(scoped('di', institution, 'institution'), scoped('dc', city));
                    } else if (programSlug) {
                        joins = ` JOIN ${quote(institution.tableName)} di ON ${parentKey}`;
                        where.push(scoped('di', institution, 'institution'), cityExists('di'));
                    } else {
                        where.push(`EXISTS (SELECT 1 FROM ${quote(institution.tableName)} di WHERE ${parentKey} AND ${scoped('di', institution, 'institution')} AND ${cityExists('di')})`);
                    }
                }
                const localeScope=dialect==='postgres'&&!authoring&&mode!=='routes'&&!p.sitemap ? localePlan?.(role) : undefined;
                const localized=localeScope ? recordLocalizationJoin(localeScope,'d',bind) : undefined;
                if(localized) joins+=localized.join;
                if(p.withTotal && (mode!=='list'||dialect!=='postgres'||p.choices))throw Error('invalid_localized_page');
                const effective=(column:string,key:string)=>localized?.value(column,key)??field('d',column);
                if (p.sitemap) {
                    // Apply the same URL-candidate predicate before counting or paging.
                    const present = (column: string) => "NULLIF(TRIM(" + column + "), '') IS NOT NULL";
                    const originalPath = (column: string) => {
                        const originPrefix = c.site.origin.toLowerCase() + '/';
                        return "(SUBSTR(" + column + ", 1, 1) = '/' OR LOWER(SUBSTR(" + column + ", 1, " +
                            originPrefix.length + ")) = " + bind(originPrefix) + ")";
                    };
                    const hasUrl = field('d', mapping.fieldMapping.originalPath);
                    const candidates = [originalPath(hasUrl)];
                    if (institutionSlug) candidates.push("(NOT (" + present(hasUrl) + ") AND " + present(field('d',institutionSlug.field)) + ")");
                    if (programSlug) {
                        const parentUrl = field('di', institution.fieldMapping.originalPath);
                        const parent = originalPath(parentUrl) + (slugRoute
                            ? " OR (NOT (" + present(parentUrl) + ") AND " + present(field('di',slugRoute.field)) + ")" : '');
                        candidates.push("(NOT (" + present(hasUrl) + ") AND " + present(field('d',programSlug.field)) + " AND (" + parent + "))");
                    }
                    where.push('(' + candidates.join(' OR ') + ')');
                }
                if (p.institutionId !== undefined) where.push(`${field('d', mapping.fieldMapping.institutionId)} = ${bind(p.institutionId)}`);
                for (const filter of p.programFilters ?? []) {
                    const column = mapping.fieldMapping[filter.field];
                    if (!column) throw Error('unmapped_program_filter');
                    const expression = `LOWER(CAST(${effective(column,filter.field)} AS TEXT))`;
                    if (filter.op === 'in') {
                        // Sources represent month lists as arrays or comma-separated text.
                        const trim = dialect === 'postgres' ? 'BTRIM' : 'TRIM';
                        const list = "(',' || REPLACE(" + trim + "(" + expression + ", '{}[]'), ' ', '') || ',')";
                        const monthList = "REPLACE(" + list + ", '\"', '')";
                        if(filter.field==='intakes' && filter.value.some(item=>item.includes(',')))throw Error('invalid_intake');
                        const alternatives = filter.value.map(item => filter.field === 'intakes'
                            ? (dialect === 'postgres' ? 'STRPOS' : 'INSTR') + '(' + monthList + ', ' + bind(',' + item.toLowerCase().replace(/ /g,'') + ',') + ') > 0'
                            : expression + ' = ' + bind(item.toLowerCase()));
                        where.push('(' + alternatives.join(' OR ') + ')');
                        continue;
                    }
                    const value = filter.value.toLowerCase();
                    where.push(filter.op === 'eq' ? `${expression} = ${bind(value)}`
                        : `${expression} LIKE ${bind('%'+value.replace(/[!%_]/g, ch=>'!'+ch)+'%')} ESCAPE '!'`);
                }
                if(p.q){
                    const sourceMatch=`LOWER(CAST(${effective(mapping.fieldMapping.title,'title')} AS TEXT)) LIKE ${bind((p.match === 'contains' || !p.match ? '%' : '') + p.q.toLowerCase().replace(/[!%_]/g, v => '!' + v) + (p.match === 'equals' ? '' : '%'))} ESCAPE '!'`;
                    if(localized||!p.translatedTitles?.length)where.push(sourceMatch);
                    else{
                        // Confirm both current key and source title in the same scoped list/count query.
                        const candidates=bind(JSON.stringify(p.translatedTitles));
                        const id=field('d',mapping.fieldMapping.id),title=field('d',mapping.fieldMapping.title);
                        const match=dialect==='postgres'
                            ? `SELECT 1 FROM jsonb_array_elements(${candidates}::jsonb) t WHERE t->>0=CAST(${id} AS TEXT) AND t->>1=${title}`
                            : `SELECT 1 FROM json_each(${candidates}) t WHERE json_extract(t.value,'$[0]')=CAST(${id} AS TEXT) AND json_extract(t.value,'$[1]')=${title}`;
                        where.push(`(${sourceMatch} OR EXISTS (${match}))`);
                    }
                }
                if (p.path) {
                    const originalPath = field('d', mapping.fieldMapping.originalPath);
                    let predicate = role === 'institution' ? institutionPathMatch('d', p.path) : originalPathMatch(originalPath,p.path);
                    if (programSlug && p.path.endsWith('/')) {
                        const separator = p.path.lastIndexOf('/',p.path.length-2);
                        const slug = p.path.slice(separator+1,-1);
                        const prefix = p.path.slice(0,separator+1);
                        const parentPath = prefix.slice(0,prefix.length-programPrefix.length);
                        if (parentPath.length>1 && prefix.endsWith(programPrefix) && validSlug(slug)) {
                            predicate += ` OR (NULLIF(TRIM(${originalPath}), '') IS NULL AND ${field('d',programSlug.field)} = ${bind(slug)} AND (${institutionPathMatch('di',parentPath)}))`;
                        }
                    }
                    where.push(`(${predicate})`);
                }
                if(programValues)where.push(field('d',mapping.fieldMapping.id)+' = fb_program."institutionId"');
                if(p.id!==undefined)where.push(`${field('d',mapping.fieldMapping.id)} = ${bind(p.id)}`);
                if (p.recordIds) where.push(field('d', mapping.fieldMapping.id) + ' IN (' + p.recordIds.map(id=>bind(id)).join(', ') + ')');
                if (p.choices) {
                    if (!programList) throw Error('invalid_choice_source');
                    const columns = p.choices.map(key => effective(mapping.fieldMapping[key]!,key) + ' AS ' + quote(key));
                    const choices = await query('SELECT DISTINCT ' + columns.join(', ') + ' FROM ' + quote(mapping.tableName) + ' d' + joins + ' WHERE ' + where.join(' AND ') + ' LIMIT 1001',values);
                    if (choices.length > 1000) throw Error('too_many_filter_choices');
                    return choices;
                }
                if(mode==='count'){
                    const rows=await query(`SELECT COUNT(*) AS total FROM ${quote(mapping.tableName)} d${joins} WHERE ${where.join(' AND ')}`,values);
                    const total=Number(rows[0]?.total);
                    if(!Number.isSafeInteger(total)||total<0)throw Error('directory_count_invalid');
                    return [{total}];
                }
                const selected = new Map(Object.entries(mapping.fieldMapping)
                    .filter(([key, value]) => value && (mode === 'routes' ? ['id', 'originalPath'].includes(key) || (key === 'title' && p.includeRouteTitle)
                        : !['contentRole', 'sourceOrigin'].includes(key) && (mode === 'detail' || !detailOnlyFields.has(key) || programList && programListFields.has(key))))
                    .map(([key, value]) => [key, ['id','originalPath','institutionId','cityId','countryId'].includes(key)?field('d',value!):effective(value!,key)]));
                if (programList) {
                    selected.set('institutionName', field('di', institution.fieldMapping.title));
                    selected.set('location', field('dc', city.fieldMapping.title));
                    if (institution.fieldMapping.country) selected.set('country', field('di', institution.fieldMapping.country));
                    if (institution.fieldMapping.logo) selected.set('logo', field('di', institution.fieldMapping.logo));
                }
                const bindingColumns=mode==='detail'&&(role==='institution'||role==='program')?viewScope?.detailColumns?.[role]??[]:[];
                const projection = [
                    ...[...selected].map(([key, expression]) => `${expression} AS ${quote(key)}`),
                    ...(institutionSlug ? [`${field('d', institutionSlug.field)} AS "fb_institution_slug"`] : []),
                    ...(programSlug ? [
                        `${field('d',programSlug.field)} AS "fb_program_slug"`,
                        `${field('di',institution.fieldMapping.originalPath)} AS "fb_parent_path"`,
                        ...(slugRoute ? [`${field('di',slugRoute.field)} AS "fb_parent_slug"`] : []),
                    ] : []),
                    ...bindingColumns.map((column,index)=>`${effective(column,column)} AS "fb_binding_column_${index}"`),
                ].join(', ');
                const idOrder=field('d',mapping.fieldMapping.id);
                const direction=p.sort==='title-desc'?'DESC':'ASC';
                const order=mode==='routes'&&p.sitemap===true?idOrder:`${effective(mapping.fieldMapping.title,'title')} ${direction}, ${idOrder}`;
                const filtered=`SELECT ${projection} FROM ${quote(mapping.tableName)} d${joins} WHERE ${where.join(' AND ')}`;
                const limit=p.limit??c.browsing.pageSize;
                const combined=p.withTotal ? localizedPageResult(await query(localizedPageSql(filtered,`"title" ${direction}, "id"`,bind(limit),bind(p.offset??0)),values),limit) : undefined;
                const rows=combined?.rows??await query(`${filtered} ORDER BY ${order} LIMIT ${bind(mode==='detail'?2:limit+1)} OFFSET ${bind(p.offset??0)}`,values);
                if (mode === 'detail' && rows.length > 1) throw new Error('directory_path_ambiguous');
                // Enforce a narrow bounded projection even if a driver returns extra columns.
                const keys = [...selected.keys()];
                const result=rows.slice(0, mode === 'detail' ? 1 : limit+1).map(row => {
                    const record:Record<string,unknown> = Object.fromEntries(keys.map(key => {
                    let v = row[key];
                    if (key === 'updatedAt' && v instanceof Date) v = Number.isFinite(v.getTime()) ? v.toISOString() : null;
                    if (key === 'socialProfiles' && v && typeof v === 'object') v = JSON.stringify(v);
                    if (key === 'intakes' && Array.isArray(v)) v = v.slice(0, 100).filter(value => typeof value === 'string').join(',');
                    if(logos&&typeof v==='string'&&(key==='logo'||key==='cover')){
                        v=v.trim()||null;
                        if(key==='logo'&&typeof v==='string')v=logos.get(v)??v;
                    }
                    if ((role === 'article' || role === 'page') && key === 'body') return [key, parseEditorialBody(v)];
                    if (key === 'gallery' && Array.isArray(v)) {
                        const gallery = JSON.stringify(v.slice(0, 24));
                        return [key, gallery.length <= 12000 ? gallery : null];
                    }
                    if (key === 'originalPath') {
                        if (missingPath(v)) {
                            if (institutionSlug) return [key,setSlugPath(row.fb_institution_slug)];
                            if (programSlug && validSlug(row.fb_program_slug)) {
                                const parentPath = missingPath(row.fb_parent_path) ? setSlugPath(row.fb_parent_slug)
                                    : directoryOriginalPath(row.fb_parent_path,c.site.origin);
                                if (parentPath?.endsWith('/'))
                                    return [key,directoryOriginalPath(parentPath+programPrefix+row.fb_program_slug+'/',c.site.origin)];
                            }
                        }
                        return [key,directoryOriginalPath(v,c.site.origin)];
                    }
                    return [key, typeof v === 'string' ? v.slice(0, key === 'body' ? 60000 : key === 'gallery' ? 12000 : key === 'summary' ? 1000 : 2048) : typeof v === 'number' && Number.isFinite(v) ? v : null];
                    }));
                    if(bindingColumns.length)record.columns=Object.fromEntries(bindingColumns.map((column,index)=>{
                        const value=row['fb_binding_column_'+index];
                        return [column,typeof value==='string'?value.slice(0,2048)
                            :typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value)?value:null];
                    }));
                    return record;
                });
                return combined ? [{rows:result,total:combined.total}] : result;
            } };
    }
    if(compiled){if(compiled.plans.size>=8)compiled.plans.delete(compiled.plans.keys().next().value!);compiled.plans.set(planKey,registry);}
    }
    // Share one snapshot for route and parent. Keep the two original scoped
    // SELECTs, including view filters, locale joins and LIMIT 2 ambiguity checks.
    // Only the current request's registry can reuse these unprojected rows.
    const parents=includeParent && !authoring && dialect==='postgres' ? new Map<unknown,Record<string,unknown>[]>() : undefined;
    const parentId='directory.institution.detail';
    const readFor=(id:string,raw:Record<string,unknown>,ctx:QueryContext):DirectoryRead=>{
        if(!parents)return query;
        if(id===parentId && Object.keys(raw).length===1 && parents.has(raw.id)){
            const rows=parents.get(raw.id)!;
            return async()=>rows;
        }
        if(id!=='directory.program.detail'||!raw.path)return query;
        return async (program,values)=>{
            let rows:Record<string,unknown>[]=[];
            await registry![parentId]!.execute({},ctx,async(parent,params)=>{
                const sql='WITH fb_program AS ('+program+') SELECT fb_program.*, '+
                    "(SELECT COALESCE(jsonb_agg(to_jsonb(fb_parent)), '[]'::jsonb) FROM ("+parent+
                    ') fb_parent) AS "__fb_parent" FROM fb_program';
                rows=await query(sql,params);
                return [];
            },viewScope,localePlan,values);
            if(rows.length===1){
                const {institutionId,__fb_parent:nested}=rows[0]!;
                if(!Array.isArray(nested)||nested.length>2||nested.some(r=>!r||typeof r!=='object'||Array.isArray(r)))
                    throw Error('invalid_directory_parent');
                parents.set(institutionId,nested);
            }
            return rows;
        };
    };
    return defineQueries(Object.fromEntries(Object.entries(registry).map(([id,definition])=>[id,{
        ...definition,execute:(raw:Record<string,unknown>,ctx:QueryContext)=>definition.execute(raw,ctx,readFor(id,raw,ctx),viewScope,localePlan),
    }])));
}

/** Same registered-query boundary over an immutable, already-reviewed capture. */
export function createSnapshotDirectoryQueries(input: SitePublicationArtifact, owner: string): QueryRegistry {
    const artifact = sitePublicationArtifactSchema.parse(input), c = artifact.configuration;
    if (!owner) throw new Error('publication_owner_required');
    const collections = { institution: artifact.records.institutions, program: artifact.records.programs,
        city: artifact.records.cities, article: artifact.records.articles };
    const registry: QueryRegistry = {};
    for (const role of roles) for (const mode of ['list', 'detail'] as const) {
        if (role === 'page' || role === 'city' && mode === 'detail') continue;
        const params = directoryPreviewSchema.shape.params.refine(p => mode === 'detail'
            ? !!p.path && p.id===undefined && p.q === undefined && p.offset === undefined && p.limit === undefined && p.institutionId === undefined && p.sort === undefined && p.match === undefined
            : p.path === undefined && p.id===undefined && (p.institutionId === undefined || role === 'program') && (p.limit ?? c.browsing.pageSize) <= c.browsing.pageSize);
        registry[`directory.${role}.${mode}`] = { scope: 'tenant', ttlSeconds: 0, params,
            execute: async (raw, ctx) => {
                if (ctx.tenant !== owner) throw new Error('principal_context_required');
                const p = params.parse(raw);
                let rows: Record<string, unknown>[] = collections[role].map(row => ({ ...row }));
                if (p.path) rows = rows.filter(row => row.originalPath === p.path);
                if (p.q) rows = rows.filter(row => p.match === 'equals' ? String(row.title).toLowerCase() === p.q!.toLowerCase() : p.match === 'startsWith' ? String(row.title).toLowerCase().startsWith(p.q!.toLowerCase()) : String(row.title).toLowerCase().includes(p.q!.toLowerCase()));
                if (p.institutionId !== undefined) rows = rows.filter(row => String(row.institutionId) === String(p.institutionId));
                rows.sort((a,b)=>(String(a.title)<String(b.title)?-1:String(a.title)>String(b.title)?1:0)*(p.sort==='title-desc'?-1:1)||(String(a.id)<String(b.id)?-1:String(a.id)>String(b.id)?1:0));
                rows = rows.slice(p.offset ?? 0, (p.offset ?? 0) + (mode === 'detail' ? 1 : (p.limit ?? c.browsing.pageSize) + 1));
                // Detail-only semantic body never rides list/search responses.
                return rows.map(row => mode === 'list' ? Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'body')) : structuredClone(row));
            } };
    }
    return defineQueries(registry);
}
