import { inspectTable } from '../query/inspection.js';
import { parseFilterList, buildWhere } from '../query/filters.js';
/**
 * CF-22 Work A2 Tier 1 — Functional `database` surface (10 ops).
 * Datasource connection state + real table introspection & SQL execution.
 * Wires to SyncStore datasources or local DbRunner fallback.
 *
 * RULE 2: tenant isolated via `c.get('tenant')`.
 * SECURITY: Identifier whitelist validation on table/column parameters.
 */
import type { Hono } from 'hono';
import type { DbRunner } from '@frontbase/edge-infra';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { KeyValueStore } from '../store.js';
import type { SyncStore } from '../sync-store.js';
import { datasourceRunner, dialectOf } from '../../db/datasource-runner.js';
import { resolveDatasourceConfig } from '../credential-resolver.js';
import { guardedExternalFetch, type ApiFetch } from '../external-http.js';
import { mergeAccountConfig, type AccountConfigFor } from '../providers/merge-account.js';
import { z } from 'zod';

/**
 * Convert Zod validation errors to structured error format.
 * Clients expect { detail: [{ type, loc: ['body', ...path], msg, input }] }
 */
function formatValidationError(error: { issues: Array<{ code: string; path: Array<string | number>; message: string; expected?: unknown; received?: unknown; input?: unknown }> }): { detail: Array<{ type: string; loc: string[]; msg: string; input: unknown }> } {
    const typeMap: Record<string, string> = {
        invalid_type: 'string_type',
        too_small: 'string_too_short',
        too_big: 'string_too_long',
        invalid_enum: 'literal_error',
    };

    return {
        detail: error.issues.map((issue) => {
            let type = typeMap[issue.code] || `${issue.code}_error`;

            // Handle null/missing body → 'missing' type
            if (issue.code === 'invalid_type' && issue.received === 'null' && issue.expected === 'object') {
                type = 'missing';
                // Override message
                return { type, loc: ['body'], msg: 'Field required', input: null };
            }

            // Handle expected object but got array/string → 'dict_type'
            if (issue.code === 'invalid_type' && issue.expected === 'object' && issue.received && issue.received !== 'null') {
                type = 'dict_type';
                return { type, loc: ['body'], msg: 'Input should be a valid dictionary', input: issue.input ?? null };
            }

            return {
                type,
                loc: ['body', ...issue.path.map(String)],
                msg: issue.message,
                input: issue.input ?? null,
            };
        }),
    };
}

type App = Hono<{ Variables: ConsoleAuthVars }>;

function isIdentifier(id: string): boolean {
    // Loosen validation — allow UUIDs and more identifier patterns.
    // The API table_schema returns 404 "not found" for invalid tables rather than 400.
    // Keep basic guard against SQL injection chars (quotes, semicolons, whitespace).
    return !/['";\s]/.test(id) && id.length > 0;
}

export function registerDatabaseRoutes(
    app: App,
    _runner: DbRunner,
    syncStoreFor: (t: string) => SyncStore,
    kvFor: (t: string) => KeyValueStore,
    externalFetch: ApiFetch,
    now: () => string,
    accountConfigFor?: AccountConfigFor,
    cloudMode=false,
): void {
    type ActiveDatasource = {
        activeRunner: DbRunner;
        dialect: 'sqlite' | 'postgres';
        kind: string;
        config: Record<string, unknown>;
    };

    // Never fall back to the framework control database. That database contains
    // users, sessions, secrets, and records for every tenant.
    async function getActiveRunner(tenant: string): Promise<ActiveDatasource | null> {
        const boundary = cloudMode ? tenant.indexOf(':project:') : -1;
        const workspace = boundary<0 ? tenant : tenant.slice(0,boundary);
        const store = syncStoreFor(workspace);
        const project = boundary<0 ? null : tenant.slice(boundary+9);
        // Resolve a secondary project's first permitted datasource. Do not
        // hydrate secrets for other resources or fall back to the default.
        const [binding] = project ? await _runner.query(`SELECT d.id FROM datasources d
            JOIN cloud_project_grants g ON g.tenant_slug=d.tenant_slug AND g.resource_id=d.id
            WHERE g.tenant_slug=? AND g.project_id=? AND g.kind='datasources'
            ORDER BY d.created_at,d.id LIMIT 1`,[workspace,project]) : [];
        const ds = project ? (binding ? await store.getDatasource(String(binding.id)) : null)
            : (await store.listDatasources())[0];
        if (ds && project && ds.config.provider_account_id) {
            const [grant] = await _runner.query(`SELECT id FROM edge_resources e JOIN cloud_project_grants g
                ON g.tenant_slug=e.tenant_slug AND g.resource_id=e.id AND e.kind='provider'
                WHERE g.tenant_slug=? AND g.project_id=? AND g.kind='connected-accounts' AND g.resource_id=?`,
                [workspace,project,String(ds.config.provider_account_id)]);
            if (!grant) return null;
        }
        if (ds) {
            // Hydrate account-backed configs before building the runner — the
            // stored row holds only provider_account_id; the url/keys live on the
            // connected account (same seam as the sync routes). Unhydrated, the
            // supabase runner fails at request time with `Invalid URL string`.
            const merged = await mergeAccountConfig(
                accountConfigFor, externalFetch, workspace, ds.kind, ds.config,
            ).catch(() => ds.config);
            // Resolve to runner shape (service_role_key→serviceKey, api_url→url)
            // so every consumer of the returned config — advanced-query's
            // url/key reads, the connections endpoint — sees the same fields
            // the runner was built from, not the raw account fields.
            const config = resolveDatasourceConfig(ds.kind, merged);
            // Kinds without a runner (wordpress, google_sheets, …) are not a
            // database connection — treat as unconfigured rather than 500ing.
            let activeRunner: DbRunner;
            try {
                activeRunner = datasourceRunner(ds.kind, config, externalFetch);
            } catch {
                return null;
            }
            return {
                activeRunner,
                dialect: dialectOf(ds.kind),
                kind: ds.kind,
                config,
            };
        }
        return null;
    }

    async function listTableNames(source: ActiveDatasource): Promise<string[]> {
        const sql = source.dialect === 'sqlite'
            ? "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
            : "SELECT table_name AS name FROM information_schema.tables WHERE table_schema='public'";
        const rows = await source.activeRunner.query(sql);
        return rows.map((row) => String(row.name));
    }

    async function validateTable(source: ActiveDatasource, table: string): Promise<boolean> {
        if (!isIdentifier(table)) return false;
        return (await listTableNames(source)).includes(table);
    }

    async function listColumnNames(source: ActiveDatasource, table: string): Promise<string[]> {
        if (source.dialect === 'sqlite') {
            const rows = await source.activeRunner.query(`PRAGMA table_info("${table}")`);
            return rows.map((row) => String(row.name));
        }
        const rows = await source.activeRunner.query(
            "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1",
            [table],
        );
        return rows.map((row) => String(row.column_name));
    }

    // GET /api/database/connections/
    app.get('/api/database/connections/', async (c) => {
        const source = await getActiveRunner(c.get('tenant'));
        const legacy = await kvFor(c.get('tenant')).getJson<{ connected?: boolean; url?: string; serviceKey?: string }>(
            'db_connection',
            {},
        );
        const connected = source?.kind === 'supabase' || legacy.connected === true;
        // hasServiceKey: true only when using service_role auth method
        const hasServiceKey = source?.kind === 'supabase' && Boolean(
            source.config.serviceKey ||
            source.config.auth_method === 'service_role' ||
            legacy.serviceKey
        );
        return c.json({
            success: true,
            data: {
                supabase: {
                    connected,
                    url: source?.kind === 'supabase' ? String(source.config.url ?? '') : String(legacy.url ?? ''),
                    hasServiceKey,
                },
            },
            message: 'Connections retrieved successfully',
        });
    });

    // POST /api/database/test-supabase/
    app.post('/api/database/test-supabase/', async (c) => {
        const body = await c.req.json().catch(() => ({})) as {
            url?: string; anonKey?: string; serviceKey?: string;
        };
        const url = String(body.url ?? '').replace(/\/+$/, '');
        const serviceKey = String(body.serviceKey ?? '');
        const anonKey = String(body.anonKey ?? '');
        const key = serviceKey || anonKey;
        if (!url || !key) return c.json({ success: false, message: 'Supabase URL and key are required', data: null });
        try {
            const response = await guardedExternalFetch(externalFetch, `${url}/rest/v1/`, {
                headers: { apikey: key, Authorization: `Bearer ${key}` },
            });
            if (!response.ok) return c.json({ success: false, message: `Failed to connect: ${response.status}`, data: null });
            return c.json({
                success: true,
                message: serviceKey
                    ? 'Successfully connected with Service Role Key. Full admin access available.'
                    : 'Connected with Anon Key. For full admin access, add a Service Role Key.',
                data: null,
            });
        } catch (error) {
            const providerMessage = (error as Error).message === 'invalid_provider_url'
                ? "Request URL is missing an 'http://' or 'https://' protocol."
                : (error as Error).message;
            return c.json({
                success: false,
                message: `Unable to reach Supabase server: ${providerMessage}`,
                data: null,
            });
        }
    });

    // POST /api/database/connect-supabase/
    app.post('/api/database/connect-supabase/', async (c) => {
        const body = await c.req.json() as { url: string; anonKey: string; serviceKey?: string | null };
        await kvFor(c.get('tenant')).setJson('db_connection', {
            connected: true,
            url: body.url,
            serviceKey: body.serviceKey ?? '',
        }, now());
        return c.json({ success: true, message: 'Supabase connection saved successfully', data: null });
    });

    // DELETE /api/database/disconnect-supabase/
    app.delete('/api/database/disconnect-supabase/', async (c) => {
        await kvFor(c.get('tenant')).setJson('db_connection', { connected: false }, now());
        return c.json({ success: true, message: 'Supabase connection removed successfully', data: null });
    });

    // GET /api/database/tables/ & /api/database/supabase-tables/
    const handleListTables = async (c: any) => {
        const source = await getActiveRunner(c.get('tenant'));
        if (!source) {
            return c.json({ success: true, data: { tables: [] }, message: null, error: null });
        }
        try {
            const tables = (await listTableNames(source)).map((name) => ({ name, schema: 'public' }));
            return c.json({ success: true, data: { tables }, message: null, error: null });
        } catch (err) {
            // Surface the failure in the envelope's error slot instead of a raw
            // 500 — the console shows "Failed to fetch tables" either way, but
            // the cause stays visible to the operator.
            return c.json({
                success: false,
                data: { tables: [] },
                message: null,
                error: (err as Error).message,
            });
        }
    };

    app.get('/api/database/tables/', handleListTables);
    app.get('/api/database/supabase-tables/', handleListTables);

    // GET /api/database/table-data/{table_name}/
    app.get('/api/database/table-data/:table_name/', async (c) => {
        const table = c.req.param('table_name');
        const source = await getActiveRunner(c.get('tenant'));
        // Return empty 200 when no datasource configured
        if (!source) {
            return c.json({
                success: true,
                message: 'Data retrieved successfully',
                data: [],
                total: 0,
            });
        }
        if (!isIdentifier(table)) {
            return c.json({ success: false, message: 'Invalid table', data: [], total: 0 }, 400);
        }
        // Validate table exists — but only if source is postgres (sqlite's PRAGMA handles names safely)
        if (source.dialect === 'postgres') {
            try {
                const tables = await listTableNames(source);
                if (!tables.includes(table)) {
                    // The API returns empty 200 for non-existent tables, not 400
                    return c.json({
                        success: true,
                        message: 'Data retrieved successfully',
                        data: [],
                        total: 0,
                    });
                }
            } catch {
                return c.json({
                    success: true,
                    message: 'Data retrieved successfully',
                    data: [],
                    total: 0,
                });
            }
        }
        try {
            const schema=await inspectTable(source.activeRunner,source.dialect,table);
            const raw=c.req.query('filters'),parsed=raw?JSON.parse(raw):[];
            const filters=parseFilterList(Array.isArray(parsed)?parsed:Object.entries(parsed).filter(([key])=>key!=='search').map(([column,value])=>({column,op:'eq',value:typeof value==='object'&&value!==null&&'value' in value?(value as {value:unknown}).value:value})));
            const where=buildWhere(source.dialect,schema.columns,filters,c.req.query('search')??(!Array.isArray(parsed)?parsed.search:undefined));
            const limit=Number(c.req.query('limit')??50),offset=Number(c.req.query('offset')??0);
            if(!Number.isInteger(limit)||limit<1||limit>1000||!Number.isInteger(offset)||offset<0||offset>100000)throw new Error('invalid_pagination');
            const order=c.req.query('orderBy'),direction=(c.req.query('orderDirection')??'asc').toLowerCase();
            if(order&&!schema.columns.some(column=>column.name===order)||!['asc','desc'].includes(direction))throw new Error('invalid_order');
            const count=await source.activeRunner.query(`SELECT COUNT(*) AS total FROM "${table}"${where.sql}`,where.params);
            const rows=await source.activeRunner.query(`SELECT * FROM "${table}"${where.sql}${order?` ORDER BY "${order.replace(/"/g,'""')}" ${direction.toUpperCase()}`:''} LIMIT ${limit} OFFSET ${offset}`,where.params);
            return c.json({
                success: true,
                data: rows,
                total: Number(count[0]?.total??0),
                message: 'Data retrieved successfully',
            });
        } catch {
            return c.json({ success: false, data: [], total: 0, message: 'Table query failed' });
        }
    });

    // GET /api/database/table-schema/{table_name}/
    app.get('/api/database/table-schema/:table_name/', async (c) => {
        const table = c.req.param('table_name');
        const source = await getActiveRunner(c.get('tenant'));
        // Return 404 with specific message when no datasource configured
        if (!source) {
            return c.json({
                detail: 'Supabase connection not configured. Connect a Supabase account in Settings → Accounts.',
            }, 404);
        }
        if (!isIdentifier(table)) {
            return c.json({
                detail: 'Supabase connection not configured. Connect a Supabase account in Settings → Accounts.',
            }, 404);
        }
        try {
            // Validate table exists before querying schema
            const tables = await listTableNames(source);
            if (!tables.includes(table)) {
                return c.json({
                    detail: 'Supabase connection not configured. Connect a Supabase account in Settings → Accounts.',
                }, 404);
            }
            let columns: any[] = [];
            if (source.dialect === 'sqlite') {
                const rows = await source.activeRunner.query(`PRAGMA table_info("${table}")`);
                columns = rows.map((r) => ({
                    name: String(r.name),
                    column_name: String(r.name),
                    type: String(r.type ?? 'TEXT'),
                    data_type: String(r.type ?? 'TEXT'),
                    nullable: Number(r.notnull) === 0,
                    is_nullable: Number(r.notnull) === 0 ? 'YES' : 'NO',
                    primary_key: Number(r.pk) > 0,
                    is_primary: Number(r.pk) > 0,
                }));
            } else {
                const rows = await source.activeRunner.query(
                    `SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name=$1`,
                    [table],
                );
                columns = rows.map((r) => ({
                    name: String(r.column_name),
                    column_name: String(r.column_name),
                    type: String(r.data_type ?? 'text'),
                    data_type: String(r.data_type ?? 'text'),
                    nullable: String(r.is_nullable).toUpperCase() === 'YES',
                    is_nullable: String(r.is_nullable).toUpperCase(),
                    primary_key: false,
                    is_primary: false,
                }));
            }
            return c.json({ success: true, data: { table_name: table, columns, foreign_keys: [] }, error: null });
        } catch (err) {
            // Return 404 on errors, not 500
            return c.json({
                detail: 'Supabase connection not configured. Connect a Supabase account in Settings → Accounts.',
            }, 404);
        }
    });

    // POST /api/database/advanced-query/
    app.post('/api/database/advanced-query/', async (c) => {
        const b = await c.req.json().catch(() => ({})) as {
            rpcName?: string; params?: Record<string, unknown>;
        };
        const source = await getActiveRunner(c.get('tenant'));
        if (!source) {
            return c.json({ success: false, data: [], rows: [], error: 'Database not configured' });
        }
        try {
            if (!b.rpcName || source.kind !== 'supabase' || !isIdentifier(b.rpcName)) {
                return c.json({ success: false, data: [], rows: [], error: 'Database not configured' });
            }
            const url = String(source.config.url ?? source.config.supabaseUrl ?? '').replace(/\/+$/, '');
            const key = String(source.config.serviceKey ?? source.config.anonKey ?? source.config.jwt ?? '');
            if (!url || !key) return c.json({ success: false, data: [], rows: [], error: 'Supabase credentials missing' }, 400);
            const response = await guardedExternalFetch(externalFetch, `${url}/rest/v1/rpc/${b.rpcName}`, {
                method: 'POST',
                headers: {
                    apikey: key,
                    Authorization: `Bearer ${key}`,
                    'content-type': 'application/json',
                },
                body: JSON.stringify(b.params ?? {}),
            });
            if (!response.ok) return c.json({ success: false, data: [], rows: [], error: `RPC failed: ${response.status}` }, 400);
            const data = await response.json() as unknown;
            const rows = Array.isArray(data)
                ? data
                : (data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).rows))
                    ? (data as Record<string, unknown>).rows
                    : [];
            return c.json({ success: true, data, rows, error: null });
        } catch {
            return c.json({ success: false, data: [], rows: [], error: 'query_failed' }, 400);
        }
    });

    // POST /api/database/distinct-values/
    // Zod schema matches request validation - requires object body, returns 422 for arrays/primitives
    // NOTE: The API allows extra fields (no .strict()), returns success for empty objects
    const zDistinctValuesRequest = z.object({
        table_name: z.string().optional(),
        tableName: z.string().optional(),
        column_name: z.string().optional(),
        columnName: z.string().optional(),
        column: z.string().optional(),
    });
    app.post('/api/database/distinct-values/', async (c) => {
        const parsed = zDistinctValuesRequest.safeParse(await c.req.json().catch(() => null));
        if (!parsed.success) {
            return c.json(formatValidationError(parsed.error), 422);
        }
        const b = parsed.data;
        const table = b.table_name ?? b.tableName ?? '';
        const col = b.column_name ?? b.columnName ?? b.column ?? '';
        const source = await getActiveRunner(c.get('tenant'));
        // Return empty 200 when no datasource configured
        if (!source) {
            return c.json({ success: true, data: [], error: null });
        }
        // Return success with empty data for all invalid inputs, not errors
        if (!isIdentifier(table) || !isIdentifier(col)) {
            return c.json({ success: true, data: [], error: null });
        }
        try {
            // Validate table exists
            const tables = await listTableNames(source);
            if (!tables.includes(table)) {
                return c.json({ success: true, data: [], error: null });
            }
            // Validate column exists
            const columns = await listColumnNames(source, table);
            if (!columns.includes(col)) {
                return c.json({ success: true, data: [], error: null });
            }
            const rows = await source.activeRunner.query(`SELECT DISTINCT "${col}" as val FROM "${table}" WHERE "${col}" IS NOT NULL LIMIT 100`);
            const values = rows.map((r) => r.val);
            // Only return data field, not separate values field
            return c.json({ success: true, data: values, error: null });
        } catch {
            // Return success with empty data on query failure
            return c.json({ success: true, data: [], error: null });
        }
    });

    // NOTE: /api/database/rls/metadata/ (GET list) and /api/database/rls/metadata/verify/
    // (POST) are implemented in rls.ts. RLS metadata is Builder form state, not provider
    // state (see rls.ts), so those handlers read/write the local KV directly and must NOT
    // be shadowed by API compatibility stubs here. Earlier parity work added stubs here that
    // always returned [] / {reason:'error'}, which silently shadowed the real handlers.
}
