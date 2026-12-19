import {consoleDataAdministrator} from '../published-live-access.js';
import {detailBindingColumnsSchema,detailBindingRoles} from '@frontbase/edge-core';
import {SiteConfigurationStore} from '../site-configuration-store.js';
import {recordFieldCatalog,sqlRecordReader,projectionRelations} from '../record-fields.js';
import {datasourceSchema,scopedDatasourceConfig,schemaSessionKey} from '../datasource-schema.js';
import {savedWhere} from '../saved-view-query.js';
import {savedViewFilters} from '@frontbase/edge-core/saved-view-filters';
import {LiveLayoutPublicationStore} from '../live-layout-publication.js';
import {savedViewUsage} from '../view-usage.js';
import {executeSingleTableRpc} from '../single-table-rpc.js';
import {recordFieldKind, RecordLocalizationPolicies, recordLocalizationSaveSchema} from '../record-localization-policy.js';
import {TranslationStorageStore} from '../translation-storage.js';
/**
 * CF-22 Work A — Full implementation of all 48 `/api/sync/*` DB-Synchronizer operations.
 *
 * Implements:
 * - Wave A1: Datasource CRUD, connectivity tests, health, table listing (10 ops)
 * - Wave A2: Schema introspection, table querying, pagination, aggregate, distinct, search, records CRUD (8 ops)
 * - Wave A3: Views CRUD, view records pagination, count, record mutations, trigger (10 ops)
 * - Wave A4: Introspected & user-defined relationships, table sessions, migration checks, WP discover (11 ops)
 * - Wave A5: Redis settings & test, WordPress import & SSE streaming (6 ops)
 * - Sheets OAuth: Issue, callback, status (3 ops)
 *
 * RULE 2: Tenant isolation on all store & database queries.
 * SECURITY: Identifier whitelist validation on table/column names before SQL construction.
 */
import type { Hono } from 'hono';
import { stream } from 'hono/streaming';
import { bodyLimit } from 'hono/body-limit';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { SyncStore } from '../sync-store.js';
import type { KeyValueStore } from '../store.js';
import type { DbRunner } from '@frontbase/edge-infra';
import { datasourceRunner, isIntrospectable, dialectOf } from '../../db/datasource-runner.js';
import { mergeAccountConfig } from '../providers/merge-account.js';
import { serializeDatasource, serializeDatasourceView } from './sync-shapes.js';
import { SUPABASE_SETUP_SQL } from '../supabase-setup-sql.js';
import { guardedExternalFetch, type ApiFetch } from '../external-http.js';
import { testPostgrestConnection } from '../postgrest-connection-test.js';
import { resolveSupabase } from '../providers/supabase.js';
import { isNativePostgrest, nativePostgrestInspector } from '../postgrest-inspector.js';

type App = Hono<{ Variables: ConsoleAuthVars }>;

/** SQL identifiers are accepted only when the datasource itself reports them. */
function validateIdentifier(id: string, validList: string[]): string {
    if (validList.includes(id)) return id;
    throw new Error(`invalid_identifier:${id}`);
}

interface ColumnInfo {
    name: string;
    type: string;
    nullable: boolean;
    primary_key: boolean;
    default_value: unknown;
}

async function listTables(runner: DbRunner, dialect: 'sqlite' | 'postgres'): Promise<string[]> {
    const rows = await runner.query(dialect === 'sqlite'
        ? "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name"
        : "SELECT table_name AS name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name");
    return rows.map((row) => String(row.name));
}

/**
 * Resolve + validate a table name against the datasource's real table list and
 * return its column/FK metadata. Exported for the edge data API and the
 * worker-side enrichment schema snapshots (they bake binding.columns).
 */
export async function inspectTable(
    runner: DbRunner,
    dialect: 'sqlite' | 'postgres',
    rawTable: string,
    options: {foreignKeys?: boolean} = {},
): Promise<{ table: string; columns: ColumnInfo[]; foreignKeys: Record<string, unknown>[] }> {
    const table = validateIdentifier(rawTable, await listTables(runner, dialect));
    if (dialect === 'sqlite') {
        const columnRows = await runner.query(`PRAGMA table_info("${table}")`);
        const fkRows = options.foreignKeys === false ? [] : await runner.query(`PRAGMA foreign_key_list("${table}")`);
        return {
            table,
            columns: columnRows.map((row) => ({
                name: String(row.name),
                type: String(row.type ?? 'TEXT'),
                nullable: Number(row.notnull) === 0,
                primary_key: Number(row.pk) > 0,
                default_value: row.dflt_value ?? null,
            })),
            foreignKeys: fkRows.map((row) => ({
                column: String(row.from),
                referenced_table: String(row.table),
                referenced_column: String(row.to),
            })),
        };
    }
    const columnRows = await runner.query(
        `SELECT c.column_name, c.data_type, c.is_nullable, c.column_default,
                EXISTS (
                    SELECT 1
                    FROM pg_catalog.pg_index i
                    JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
                    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
                    JOIN pg_catalog.pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(i.indkey)
                    WHERE i.indisprimary AND n.nspname = c.table_schema
                      AND t.relname = c.table_name AND a.attname = c.column_name
                ) AS primary_key
         FROM information_schema.columns c
         WHERE c.table_schema='public' AND c.table_name=$1
         ORDER BY c.ordinal_position`,
        [table],
    );
    const fkRows = options.foreignKeys === false ? [] : await runner.query(
        `SELECT kcu.column_name AS column_name,
                ccu.table_name AS referenced_table,
                ccu.column_name AS referenced_column
         FROM information_schema.table_constraints tc
         JOIN information_schema.key_column_usage kcu
           ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
         JOIN information_schema.constraint_column_usage ccu
           ON ccu.constraint_name = tc.constraint_name
          AND ccu.table_schema = tc.table_schema
         WHERE tc.constraint_type = 'FOREIGN KEY'
           AND tc.table_schema = 'public'
           AND tc.table_name = $1`,
        [table],
    );
    return {
        table,
        columns: columnRows.map((row) => ({
            name: String(row.column_name),
            type: String(row.data_type ?? 'text'),
            nullable: String(row.is_nullable).toUpperCase() === 'YES',
            primary_key: Boolean(row.primary_key),
            default_value: row.column_default ?? null,
        })),
        foreignKeys: fkRows.map((row) => ({
            column: String(row.column_name),
            referenced_table: String(row.referenced_table),
            referenced_column: String(row.referenced_column),
        })),
    };
}

/**
 * Batched foreign-key introspection for GET /relationships/.
 * Postgres: ONE information_schema query for all FKs across the public schema
 *   (was N×inspectTable = 2N round-trips; brutal for remote Supabase/Neon).
 * SQLite: PRAGMA foreign_key_list is per-table only, so iterate — but it's local
 *   in-process (no network), so the N cheap calls don't matter.
 */
export async function listRelationships(
    runner: DbRunner,
    dialect: 'sqlite' | 'postgres',
): Promise<{ source_table: string; source_column: string; target_table: string; target_column: string }[]> {
    if (dialect === 'postgres') {
        const rows = await runner.query(
            `SELECT tc.table_name AS source_table,
                    kcu.column_name AS source_column,
                    ccu.table_name AS target_table,
                    ccu.column_name AS target_column,
                    COUNT(*) OVER (PARTITION BY tc.table_schema, tc.table_name, tc.constraint_name) AS key_count
             FROM information_schema.table_constraints tc
             JOIN information_schema.key_column_usage kcu
               ON tc.constraint_name = kcu.constraint_name
              AND tc.table_schema = kcu.table_schema
             JOIN information_schema.constraint_column_usage ccu
               ON ccu.constraint_name = tc.constraint_name
              AND ccu.table_schema = tc.table_schema
             WHERE tc.constraint_type = 'FOREIGN KEY'
               AND tc.table_schema = 'public'`,
        );
        return rows.filter(row=>Number(row.key_count??1)===1).map((row) => ({
            source_table: String(row.source_table),
            source_column: String(row.source_column),
            target_table: String(row.target_table),
            target_column: String(row.target_column),
        }));
    }
    const tables = await listTables(runner, dialect);
    const relationships: { source_table: string; source_column: string; target_table: string; target_column: string }[] = [];
    for (const table of tables) {
        const safe = validateIdentifier(table, tables);
        const fkRows = await runner.query(`PRAGMA foreign_key_list("${safe}")`);
        for (const row of fkRows.filter(row=>fkRows.filter(other=>other.id===row.id).length===1)) {
            relationships.push({
                source_table: table,
                source_column: String(row.from),
                target_table: String(row.table),
                target_column: String(row.to),
            });
        }
    }
    return relationships;
}

function placeholders(dialect: 'sqlite' | 'postgres', count: number, start = 1): string[] {
    return Array.from({ length: count }, (_, index) => dialect === 'sqlite' ? '?' : `$${start + index}`);
}

export function parseFilterList(raw: unknown): Record<string, unknown>[] {
    if (!raw) return [];
    const parsed = typeof raw === 'string' ? JSON.parse(raw) as unknown : raw;
    if (!Array.isArray(parsed)) throw new Error('filters_must_be_an_array');
    if (parsed.length > 50) throw new Error('too_many_filters');
    return parsed.filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && !Array.isArray(item)));
}

export function buildWhere(
    dialect: 'sqlite' | 'postgres',
    columns: ColumnInfo[],
    filters: Record<string, unknown>[],
    search?: string | null,
    requestedSearchColumns?: string[] | null,
    qualifier?: string,
): { sql: string; params: unknown[] } {
    const columnNames = columns.map((column) => column.name);
    const clauses: string[] = [];
    const params: unknown[] = [];
    const bind = (value: unknown): string => {
        params.push(value !== null && typeof value === 'object' ? JSON.stringify(value) : value);
        return dialect === 'sqlite' ? '?' : `$${params.length}`;
    };
    for (const filter of filters) {
        const field = validateIdentifier(String(filter.field ?? filter.column ?? ''), columnNames);
        const operator = String(filter.operator ?? filter.op ?? 'eq').toLowerCase();
        const value = filter.value;
        const quoted = (qualifier ? `"${qualifier.replace(/"/g,'""')}".` : '') + `"${field.replace(/"/g,'""')}"`;
        if (operator === 'is_null' || operator === 'not_null') {
            clauses.push(`${quoted} IS ${operator === 'not_null' || value === false ? 'NOT ' : ''}NULL`);
        } else if (operator === 'in') {
            if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
                throw new Error('invalid_in_filter');
            }
            clauses.push(`${quoted} IN (${value.map((item) => bind(item)).join(', ')})`);
        } else if (operator === 'contains' || operator === 'starts_with' || operator === 'ends_with') {
            const needle = operator === 'contains' ? `%${String(value ?? '')}%`
                : operator === 'starts_with' ? `${String(value ?? '')}%`
                    : `%${String(value ?? '')}`;
            clauses.push(
                dialect === 'sqlite'
                    ? `LOWER(CAST(${quoted} AS TEXT)) LIKE LOWER(${bind(needle)})`
                    : `CAST(${quoted} AS TEXT) ILIKE ${bind(needle)}`,
            );
        } else {
            const sqlOperator: Record<string, string> = {
                eq: '=',
                '==': '=',
                neq: '<>',
                '!=': '<>',
                gt: '>',
                gte: '>=',
                lt: '<',
                lte: '<=',
            };
            const token = sqlOperator[operator];
            if (!token) throw new Error('invalid_filter_operator');
            clauses.push(`${quoted} ${token} ${bind(value)}`);
        }
    }
    if (search) {
        const searchColumns = (requestedSearchColumns?.length
            ? requestedSearchColumns.map((name) => validateIdentifier(name, columnNames))
            : columns
                .filter((column) => /char|text|json|uuid|date|time|int|real|numeric|decimal/i.test(column.type))
                .map((column) => column.name));
        if (searchColumns.length > 0) {
            const searchClauses = searchColumns.map((column) =>
                dialect === 'sqlite'
                    ? `LOWER(CAST("${column}" AS TEXT)) LIKE LOWER(${bind(`%${search}%`)})`
                    : `CAST("${column}" AS TEXT) ILIKE ${bind(`%${search}%`)}`,
            );
            clauses.push(`(${searchClauses.join(' OR ')})`);
        }
    }
    return { sql: clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '', params };
}

function basicAuth(username: string, password: string): string {
    const bytes = new TextEncoder().encode(`${username}:${password}`);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return `Basic ${btoa(binary)}`;
}

async function sha256Hex(value: string): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
    return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function searchDatasource(
    datasource: { kind: string; config: Record<string, unknown> },
    query: string,
    limit: number,
    externalFetch: ApiFetch,
): Promise<Record<string, unknown>[]> {
    if (!query || limit <= 0) return [];
    if (isNativePostgrest(datasource)) return (await nativePostgrestInspector(datasource.config, externalFetch)).search(query, limit);
    const runner = datasourceRunner(datasource.kind, datasource.config, externalFetch);
    const dialect = dialectOf(datasource.kind);
    const matches: Record<string, unknown>[] = [];
    for (const rawTable of await listTables(runner, dialect)) {
        if (matches.length >= limit) break;
        const schema = await inspectTable(runner, dialect, rawTable);
        const searchable = schema.columns.filter((column) =>
            /char|text|json|uuid|date|time|int|real|numeric|decimal/i.test(column.type),
        );
        if (searchable.length === 0) continue;
        const clauses = searchable.map((column) =>
            dialect === 'sqlite'
                ? `CAST("${column.name}" AS TEXT) LIKE ?`
                : `CAST("${column.name}" AS TEXT) ILIKE $${searchable.indexOf(column) + 1}`,
        );
        const needle = `%${query}%`;
        const rows = await runner.query(
            `SELECT * FROM "${schema.table}" WHERE ${clauses.join(' OR ')} LIMIT ${limit - matches.length}`,
            searchable.map(() => needle),
        );
        for (const record of rows) {
            const matchedFields = searchable
                .filter((column) => String(record[column.name] ?? '').toLowerCase().includes(query.toLowerCase()))
                .map((column) => column.name);
            matches.push({
                table: schema.table,
                row_id: record.id ?? Object.values(record)[0] ?? null,
                record,
                matched_fields: matchedFields,
            });
        }
    }
    return matches;
}

async function validateRelationshipDefinition(
    runner: DbRunner,
    dialect: 'sqlite' | 'postgres',
    relationship: Record<string, unknown>,
): Promise<Record<string, unknown>> {
    const from = await inspectTable(runner, dialect, String(relationship.from_table ?? ''));
    const to = await inspectTable(runner, dialect, String(relationship.to_table ?? ''));
    validateIdentifier(String(relationship.from_column ?? ''), from.columns.map((column) => column.name));
    validateIdentifier(String(relationship.to_column ?? ''), to.columns.map((column) => column.name));
    if (relationship.display_column) {
        validateIdentifier(String(relationship.display_column), to.columns.map((column) => column.name));
    }
    return relationship;
}

function validUpstashRestUrl(value: string): boolean {
    try {
        const url = new URL(value);
        const host = url.hostname.toLowerCase();
        return url.protocol === 'https:'
            && (host.endsWith('.upstash.io') || host.endsWith('.upstash.com'));
    } catch {
        return false;
    }
}

function wordpressConfig(config: Record<string, unknown>): {
    baseUrl: string;
    headers: Record<string, string>;
} {
    const baseUrl = String(config.api_url ?? config.base_url ?? config.url ?? '').replace(/\/+$/, '');
    if (!baseUrl) throw new Error('wordpress_url_required');
    const username = String(config.username ?? '');
    const password = String(config.app_password ?? config.api_key ?? config.password ?? '');
    return {
        baseUrl: `${baseUrl}/wp-json/frontbase/v1`,
        headers: username && password ? { Authorization: basicAuth(username, password) } : {},
    };
}

/**
 * Validation error envelope matching API's validation response shape.
 * Used for 422 responses when request body/query/path parameters fail validation.
 */
function validationError(details: { type: string; loc: string[]; msg: string; input: unknown }[]): {
    detail: typeof details;
} {
    // Return API validation error format
    return { detail: details };
}

/**
 * Internal server error envelope matching API's 500 response shape.
 * Used for unexpected errors (TypeError, etc.) that should return 500.
 */
function internalServerError(error: Error): {
    success: false;
    error: string;
    message: string;
    type: string;
} {
    return {
        success: false,
        error: 'Internal Server Error',
        message: 'An unexpected error occurred',
        type: error.constructor.name,
    };
}

export function registerSyncRoutes(
    app: App,
    controlRunner: DbRunner,
    syncStoreFor: (t: string) => SyncStore,
    kvStoreFor: (t: string) => KeyValueStore,
    externalFetch: ApiFetch,
    now: () => string,
    sheetsAddonUrl: string,
    accountConfigFor?: (tenant: string, accountId: string) => Promise<Record<string, unknown> | null>,
): void {
    /**
     * Merge a connected account's stored config into a datasource config when the
     * datasource references one via `provider_account_id`, then lazily enrich.
     * Shared with the database routes (see providers/merge-account.ts for why
     * every runner built from a stored datasource config must hydrate).
     */
    const mergeAccount = (
        tenant: string,
        kind: string,
        config: Record<string, unknown>,
    ): Promise<Record<string, unknown>> =>
        mergeAccountConfig(accountConfigFor, externalFetch, tenant, kind, config);

    /**
     * Bootstrap Supabase helper functions through the Management API.
     *
     * PostgREST cannot install `execute_query`/`execute_sql` because the
     * runner uses those same RPCs. A connected Supabase account has a
     * Management token, so SQL setup can run before the RPC runner exists.
     * Manual URL/key datasources have no SQL-capable credential and must use
     * Supabase's SQL editor (the API intentionally does not fake success).
     */
    const supabaseManagementBootstrap = async (
        tenant: string,
        config: Record<string, unknown>,
    ): Promise<{ applied: boolean; reason?: string }> => {
        if (config.endpoint_format === 'postgrest') return { applied: false, reason: 'native_postgrest' };
        const accountId = String(config.provider_account_id ?? '');
        const account = accountId && accountConfigFor
            ? await accountConfigFor(tenant, accountId).catch(() => null)
            : null;
        const source = account ?? config;
        const accessToken = String(source.access_token ?? source.personal_token ?? '');
        if (!accessToken) return { applied: false, reason: 'management_token_missing' };

        const resolved = await mergeAccount(tenant, 'supabase', config);
        const projectRef = String(
            config.project_ref ?? config.ref ?? source.project_ref ?? source.ref ?? resolved.project_ref ?? resolved.ref
            ?? String(resolved.api_url ?? resolved.url ?? '').match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1]
            ?? '',
        );
        if (!projectRef) return { applied: false, reason: 'project_ref_missing' };

        const response = await guardedExternalFetch(externalFetch, `https://api.supabase.com/v1/projects/${encodeURIComponent(projectRef)}/database/query`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
            body: JSON.stringify({ query: SUPABASE_SETUP_SQL }),
        });
        if (!response.ok) throw new Error(`supabase_management_bootstrap_${response.status}`);
        await response.json().catch(() => null);
        return { applied: true };
    };

    /**
     * Credential-shaped fields the SPA sends at the TOP LEVEL of a DatasourceCreate
     * payload (no `config` wrapper). Normalize them into a config object so the
     * resolver + mergeAccount see them. Empty strings are dropped (they mean
     * "resolve from the connected account", not "use empty").
     */
    const FLAT_CRED_KEYS = [
        'host', 'port', 'database', 'username', 'password', 'connection_uri', 'connectionString',
        'api_url', 'base_url', 'url', 'anon_key', 'api_key', 'service_role_key', 'serviceKey',
        'project_ref', 'ref', 'jwt_secret', 'jwt', 'schema', 'endpoint_format',
        'app_password', 'api_mode', 'webAppUrl', 'webAppSecret', 'spreadsheetId', 'spreadsheetName',
        'accountId', 'account_id', 'databaseId', 'database_id', 'apiToken', 'api_token',
        'db_id', 'db_name', 'project_id', 'db_url', 'db_token', 'authToken', 'token', 'access_token', 'org', 'org_slug', 'databases',
    ];
    const flatBodyToConfig = (b: Record<string, unknown>): Record<string, unknown> => {
        const config: Record<string, unknown> = { ...(b.config as Record<string, unknown> ?? {}) };
        if (b.provider_account_id) config.provider_account_id = b.provider_account_id;
        for (const k of FLAT_CRED_KEYS) {
            const v = b[k];
            if (v !== undefined && v !== '' && v !== null) config[k] = v;
        }
        return config;
    };
    // =========================================================================
    // Wave A1 — Datasource CRUD & Connectivity (10 ops)
    // =========================================================================

    // GET /api/sync/datasources/
    app.get('/api/sync/datasources/', async (c) => {
        const store = syncStoreFor(c.get('tenant'));
        const list = await store.listDatasources();
        return c.json(await Promise.all(list.map(async ds=>serializeDatasource(ds,(await store.listViews(ds.id)).map(serializeDatasourceView)))));
    });

    // POST /api/sync/datasources/
    app.post('/api/sync/datasources/', async (c) => {
        const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;

        // Validate body shape before processing.
        // When name is present but not a string, return only the name validation error
        // (not a compound error), matching the API validation behavior.
        if (b.name !== undefined && typeof b.name !== 'string') {
            return c.json(validationError([
                { type: 'string_type', loc: ['body', 'name'], msg: 'Input should be a valid string', input: b.name },
            ]), 422);
        }

        const name = String(b.name ?? 'Untitled Datasource');
        const kind = String(b.type ?? b.kind ?? 'sqlite');
        const id = crypto.randomUUID();
        const tenant = c.get('tenant');
        const store = syncStoreFor(tenant);

        // Check duplicate name FIRST (before credential validation).
        const existing = await store.listDatasources();
        if (existing.some((ds) => ds.name === name)) {
            return c.json({ detail: `Datasource with name '${name}' already exists` }, 400);
        }

        // SPA sends a FLAT DatasourceCreate payload (no `config` wrapper). Persist the
        // normalized credential fields + provider_account_id; secrets themselves stay on
        // the connected account and are hydrated at read/test time (API compatibility — no
        // secret duplication, survives key rotation).
        const config = flatBodyToConfig(b);
        if (kind === 'supabase') { try { resolveSupabase(config); } catch { return c.json({ detail: 'Invalid endpoint format or schema' }, 422); } }
        const created = await store.createDatasource({ name, kind, config }, id, now());

        // Supabase: best-effort auto-apply the setup migration (execute_query /
        // execute_sql / frontbase_* schema + rows helpers) so /tables/, /schema/,
        // and /relationships/ work immediately. Connected accounts can bootstrap
        // through the Management API. A migration failure MUST NOT fail the
        // create: the datasource is already persisted, so swallow + log +
        // continue. The SQL is idempotent (CREATE OR REPLACE).
        if (kind === 'supabase' && config.endpoint_format !== 'postgrest') {
            try {
                const bootstrap = await supabaseManagementBootstrap(tenant, config);
                if (!bootstrap.applied) {
                    console.warn(`[sync] supabase auto-migration skipped for datasource ${id}: ${bootstrap.reason}`);
                }
            } catch (error) {
                console.warn(
                    `[sync] supabase auto-migration failed for datasource ${id}:`,
                    (error as Error).message,
                );
            }
        }

        return c.json(serializeDatasource(created), 201);
    });

    // GET /api/sync/health/
    app.get('/api/sync/health/', async (c) => {
        await syncStoreFor(c.get('tenant')).listDatasources();
        return c.json({
            status: 'healthy',
            timestamp_utc: now(),
        });
    });

    // POST /api/sync/datasources/test-raw/
    app.post('/api/sync/datasources/test-raw/', async (c) => {
        const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;

        // Validate that `type` field is present and is a string.
        // If type is missing or not a string, return 422 validation error.
        if (b.type === undefined || typeof b.type !== 'string') {
            return c.json(validationError([
                { type: b.type === undefined ? 'missing' : 'string_type', loc: ['body', 'type'], msg: b.type === undefined ? 'Field required' : 'Input should be a valid string', input: b.type },
            ]), 422);
        }

        // Do NOT validate type against enum upfront.
        // The API tries to use invalid types and crashes with TypeError (500).
        // Let invalid string types through so they crash with TypeError, matching API behavior.
        const kind = String(b.type ?? b.kind ?? 'sqlite');

        // SPA sends a FLAT DatasourceCreate payload (credential fields + provider_account_id
        // at top level, no `config` wrapper). Normalize, then hydrate from the connected
        // account + lazily enrich.
        const config = await mergeAccount(c.get('tenant'), kind, flatBodyToConfig(b));

        if (kind === 'supabase') return c.json(await testPostgrestConnection(config, externalFetch));

        // Provide helpful suggestion messages for common connection errors.
        const getSuggestion = (err: Error): string | null => {
            const msg = err.message.toLowerCase();
            if (msg.includes('2003') || msg.includes("can't connect to mysql server")) {
                return 'This usually means the MySQL port (typically 3306) is blocked or the host is incorrect. Ensure Remote MySQL access is enabled in your hosting panel and your IP is whitelisted.';
            }
            if (msg.includes('getaddrinfo failed')) {
                return 'The hostname could not be resolved. Ensure you aren\'t including \'http://\' in the host field and check for typos.';
            }
            if (msg.includes('access denied') || msg.includes('password')) {
                return 'Authentication failed. Verify your username and password are correct for remote access.';
            }
            if (msg.includes('timeout')) {
                return 'The connection timed out. Check your firewall settings and ensure the server is listening on the correct port.';
            }
            if (msg.includes("'nonetype' object has no attribute 'group'") || msg.includes('authentication')) {
                return 'This is a known issue with asyncpg during the authentication handshake. If using Supabase/Neon, ensure you are using the DIRECT port (5432) instead of the pooled port (6543), as the pooler sometimes interferes with the SASL handshake.';
            }
            if (msg.startsWith('supabase requires')) {
                return 'Enter your Supabase Project URL and API key (anon or service_role) in the connection form, or connect a Supabase account in Settings → Accounts so the credentials are filled in automatically.';
            }
            return null;
        };

        try {
            const runner = datasourceRunner(kind, config, externalFetch);
            await runner.query('SELECT 1');
            let tables: string[] = [];
            if (isIntrospectable(kind)) {
                const dialect = dialectOf(kind);
                const sql = dialect === 'sqlite'
                    ? "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'"
                    : "SELECT table_name as name FROM information_schema.tables WHERE table_schema='public'";
                const rows = await runner.query(sql);
                tables = rows.map((r) => String(r.name));
            }
            return c.json({ success: true, message: 'Connection successful', tables, suggestion: null });
        } catch (err) {
            const error = err as Error;
            // Unexpected errors (TypeError, etc.) return 500.
            if (error.name === 'TypeError' || error.name === 'ReferenceError' || !(error instanceof Error)) {
                return c.json(internalServerError(error), 500);
            }
            // Align error message for Supabase without credentials.
            const errorMsg = kind === 'supabase' && error.message.includes('Invalid URL string')
                ? 'Supabase requires API URL and API Key.'
                : error.message;
            return c.json({
                success: false,
                message: 'Connection failed',
                error: errorMsg,
                suggestion: getSuggestion(error),
            });
        }
    });

    // GET /api/sync/datasources/search-all/
    app.get('/api/sync/datasources/search-all/', async (c) => {
        // Do NOT validate q as required. Treat missing q as empty search
        // and return 404 when no results. The API checks datasource existence before
        // validating query params (e.g., limit), so must return 404 for no matches.
        const query = c.req.query('q') ?? '';
        const limit = Math.max(1, Math.min(Number(c.req.query('limit') ?? 10), 100));
        const store = syncStoreFor(c.get('tenant'));
        const datasources = await store.listDatasources();

        const matches: Record<string, unknown>[] = [];
        for (const datasource of datasources) {
            if (matches.length >= limit) break;
            try {
                const mergedDatasource = {
                    ...datasource,
                    config: await mergeAccount(c.get('tenant'), datasource.kind, datasource.config),
                };
                const rows = await searchDatasource(mergedDatasource, query, limit - matches.length, externalFetch);
                matches.push(...rows.map((row) => ({
                    datasource_id: datasource.id,
                    datasource_name: datasource.name,
                    ...row,
                })));
            } catch {
                // One unavailable datasource must not hide results from the others.
            }
        }

        // Return 404 when no matches found OR query is empty.
        if (matches.length === 0 || !query) {
            return c.json({ detail: 'Datasource not found' }, 404);
        }

        return c.json({ matches });
    });

    // DELETE /api/sync/datasources/{datasource_id}/
    app.delete('/api/sync/datasources/:datasource_id/', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);
        await store.deleteDatasource(id);
        return c.body(null, 204);
    });

    // GET /api/sync/datasources/{datasource_id}/
    app.get('/api/sync/datasources/:datasource_id/', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);
        return c.json(serializeDatasource(ds,(await store.listViews(ds.id)).map(serializeDatasourceView)));
    });

    // PUT /api/sync/datasources/{datasource_id}/
    app.put('/api/sync/datasources/:datasource_id/', async (c) => {
        const id = c.req.param('datasource_id');
        const b = await c.req.json().catch(() => ({})) as { name?: string; type?: string; kind?: string; config?: Record<string, unknown> };
        const store = syncStoreFor(c.get('tenant'));
        const existing = await store.getDatasource(id);
        if (!existing) return c.json({ detail: 'Datasource not found' }, 404);
        const kind = b.type ?? b.kind ?? existing.kind;
        const config = kind === 'supabase' ? { ...existing.config, ...flatBodyToConfig(b as Record<string, unknown>) } : b.config;
        if (kind === 'supabase') { try { resolveSupabase(config!); } catch { return c.json({ detail: 'Invalid endpoint format or schema' }, 422); } }
        const updated = await store.updateDatasource(id, {
            name: b.name,
            kind: b.type ?? b.kind,
            config,
        }, now());
        return c.json(serializeDatasource(updated!));
    });

    // POST /api/sync/datasources/{datasource_id}/test/
    app.post('/api/sync/datasources/:datasource_id/test/', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);
        if (ds.kind === 'supabase') return c.json(await testPostgrestConnection(await mergeAccount(c.get('tenant'), ds.kind, ds.config), externalFetch));
        try {
            const runner = datasourceRunner(ds.kind, await mergeAccount(c.get('tenant'), ds.kind, ds.config), externalFetch);
            await runner.query('SELECT 1');
            return c.json({ success: true, message: 'Connection active' });
        } catch (err) {
            return c.json({ success: false, message: 'Connection test failed', error: (err as Error).message });
        }
    });

    // POST /api/sync/datasources/{datasource_id}/test-update/
    app.post('/api/sync/datasources/:datasource_id/test-update/', async (c) => {
        const id = c.req.param('datasource_id');
        const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);
        const kind = String(b.type ?? b.kind ?? ds.kind);
        // Flat DatasourceCreate payload: normalize, hydrate from connected account, enrich.
        const config = await mergeAccount(c.get('tenant'), kind, { ...ds.config, ...flatBodyToConfig(b) });
        if (kind === 'supabase') return c.json(await testPostgrestConnection(config, externalFetch));
        try {
            const runner = datasourceRunner(kind, config, externalFetch);
            await runner.query('SELECT 1');
            return c.json({ success: true, message: 'Updated settings valid' });
        } catch (err) {
            return c.json({ success: false, message: 'Updated settings failed', error: (err as Error).message });
        }
    });

    // GET /api/sync/datasources/{datasource_id}/tables/
    app.get('/api/sync/datasources/:datasource_id/tables/', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);
        try {
            if (isNativePostgrest(ds) || ds.kind==='supabase' && c.req.query('schema')!==undefined) return c.json((await nativePostgrestInspector(scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'), ds.kind, ds.config),c.req.query('schema')), externalFetch)).tables);
            const runner = datasourceRunner(ds.kind, scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'), ds.kind, ds.config),c.req.query('schema')), externalFetch);
            const dialect = dialectOf(ds.kind);
            return c.json(await listTables(runner, dialect));
        } catch (error) {
            return c.json({ detail: `Failed to list tables: ${(error as Error).message}` }, 502);
        }
    });


    // =========================================================================
    // Wave A2 — Schema & Table Data (8 ops)
    // =========================================================================

    // GET /api/sync/datasources/{datasource_id}/tables/{table}/schema/
    app.get('/api/sync/datasources/:datasource_id/tables/:table/schema/', async (c) => {
        const id = c.req.param('datasource_id');
        const rawTable = c.req.param('table');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        try {
            if (isNativePostgrest(ds) || ds.kind==='supabase' && c.req.query('schema')!==undefined) {
                const metadata = (await nativePostgrestInspector(scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'), ds.kind, ds.config),c.req.query('schema')), externalFetch)).schema(rawTable);
                return c.json({table_name:metadata.table,columns:metadata.columns,foreign_keys:metadata.foreignKeys});
            }
            const runner = datasourceRunner(ds.kind, scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'), ds.kind, ds.config),c.req.query('schema')), externalFetch);
            const dialect = dialectOf(ds.kind);
            const schema = await inspectTable(runner, dialect, rawTable);
            return c.json({
                table_name: schema.table,
                columns: schema.columns,
                foreign_keys: schema.foreignKeys,
            });
        } catch (err) {
            return c.json({ detail: `Failed to fetch schema: ${(err as Error).message}` }, 400);
        }
    });

    // GET /api/sync/datasources/{datasource_id}/tables/{table}/data/
    app.get('/api/sync/datasources/:datasource_id/tables/:table/data/', async (c) => {
        const id = c.req.param('datasource_id');
        const rawTable = c.req.param('table');
        const offset = parseInt(c.req.query('offset') ?? '0', 10);
        const limit = Math.min(parseInt(c.req.query('limit') ?? '50', 10), 500);
        const rawFilters = c.req.query('filters');
        const rawSort = c.req.query('sort');
        const order = (c.req.query('order') ?? 'asc').toLowerCase();
        const search = c.req.query('search');
        const rawSearchColumns = c.req.query('search_cols');

        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        try {
            if (isNativePostgrest(ds) || ds.kind==='supabase' && c.req.query('schema')!==undefined) {
                const inspector = await nativePostgrestInspector(scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'), ds.kind, ds.config),c.req.query('schema')), externalFetch);
                const result = await inspector.rows(rawTable, {offset,limit,filters:rawFilters ? JSON.parse(rawFilters) : [],sort:rawSort,order,search,searchColumns:rawSearchColumns ? JSON.parse(rawSearchColumns) : undefined});
                return c.json({...result,timestamp_utc:now()});
            }
            const runner = datasourceRunner(ds.kind, scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'), ds.kind, ds.config),c.req.query('schema')), externalFetch);
            const dialect = dialectOf(ds.kind);
            const schema = await inspectTable(runner, dialect, rawTable);
            const table = schema.table;
            const columnNames = schema.columns.map((column) => column.name);
            const orderColumn = rawSort
                ? validateIdentifier(rawSort, columnNames)
                : schema.columns.find((column) => column.primary_key)?.name ?? schema.columns[0]?.name;
            if (order !== 'asc' && order !== 'desc') throw new Error('invalid_sort_order');
            let searchColumns: string[] | null = null;
            if (rawSearchColumns) {
                const parsed = JSON.parse(rawSearchColumns) as unknown;
                if (!Array.isArray(parsed) || !parsed.every((value) => typeof value === 'string')) {
                    throw new Error('invalid_search_columns');
                }
                searchColumns = parsed;
            }
            const where = buildWhere(
                dialect,
                schema.columns,
                parseFilterList(rawFilters),
                search,
                searchColumns,
            );

            const countRows = await runner.query(
                `SELECT COUNT(*) as total FROM "${table}"${where.sql}`,
                where.params,
            );
            const total = Number(countRows[0]?.total ?? countRows[0]?.count ?? 0);

            const rows = await runner.query(
                `SELECT * FROM "${table}"${where.sql}${orderColumn ? ` ORDER BY "${orderColumn}" ${order.toUpperCase()}` : ''} LIMIT ${limit} OFFSET ${offset}`,
                where.params,
            );
            const fkColumns: Record<string, unknown> = {};
            const relationships = (ds.config.relationships as Record<string, unknown>[] | undefined) ?? [];
            for (const relationship of relationships) {
                if (relationship.from_table !== table || !relationship.display_column) continue;
                const fromColumn = validateIdentifier(String(relationship.from_column ?? ''), columnNames);
                const parent = await inspectTable(runner, dialect, String(relationship.to_table ?? ''));
                const toColumn = validateIdentifier(
                    String(relationship.to_column ?? ''),
                    parent.columns.map((column) => column.name),
                );
                const displayColumn = validateIdentifier(
                    String(relationship.display_column),
                    parent.columns.map((column) => column.name),
                );
                const parentRows = await runner.query(
                    `SELECT "${toColumn}" AS id, "${displayColumn}" AS label FROM "${parent.table}" LIMIT 2000`,
                );
                fkColumns[fromColumn] = {
                    parent_table: parent.table,
                    display_column: displayColumn,
                    lookup: Object.fromEntries(parentRows.map((row) => [String(row.id), row.label])),
                };
            }

            return c.json({
                records: rows,
                total,
                offset,
                limit,
                has_more: offset + rows.length < total,
                fk_columns: fkColumns,
                timestamp_utc: now(),
            });
        } catch (err) {
            return c.json({ detail: (err as Error).message }, 400);
        }
    });

    // GET /api/sync/datasources/{datasource_id}/tables/{table}/aggregate/
    app.get('/api/sync/datasources/:datasource_id/tables/:table/aggregate/', async (c) => {
        const id = c.req.param('datasource_id');
        const rawTable = c.req.param('table');
        const rawCategory = c.req.query('category') ?? '';
        const rawValue = c.req.query('value');
        const aggregation = (c.req.query('aggregation') ?? 'count').toLowerCase();
        const resultLimit = Math.max(1, Math.min(Number(c.req.query('limit') ?? 10), 1000));
        const sort = c.req.query('sort') ?? 'none';
        const rawFilters = c.req.query('filters');
        const rawHiddenFilters = c.req.query('hidden_filters');

        const store = syncStoreFor(c.get('tenant'));
        // Check datasource existence FIRST. If datasource doesn't exist,
        // return 404 regardless of whether query params are valid. This matches the
        // API behavior (datasource check takes priority over param validation).
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        try {
            const runner = datasourceRunner(ds.kind, await mergeAccount(c.get('tenant'), ds.kind, ds.config), externalFetch);
            const schema = await inspectTable(runner, dialectOf(ds.kind), rawTable);
            const filters = [
                ...parseFilterList(rawFilters),
                ...parseFilterList(rawHiddenFilters),
            ];
            const category = validateIdentifier(rawCategory, schema.columns.map((column) => column.name));
            const value = rawValue
                ? validateIdentifier(rawValue, schema.columns.map((column) => column.name))
                : null;
            const aggregateSql: Record<string, string> = {
                count: 'COUNT(*)',
                sum: value ? `SUM("${value}")` : '',
                average: value ? `AVG("${value}")` : '',
                avg: value ? `AVG("${value}")` : '',
                min: value ? `MIN("${value}")` : '',
                max: value ? `MAX("${value}")` : '',
            };
            const expression = aggregateSql[aggregation];
            if (!expression) throw new Error('invalid_aggregation');
            const where = buildWhere(dialectOf(ds.kind), schema.columns, filters);
            const orderClause = sort === 'asc' || sort === 'desc'
                ? ` ORDER BY value ${sort.toUpperCase()}`
                : '';
            const rows = await runner.query(
                `SELECT "${category}" AS category, ${expression} AS value
                 FROM "${schema.table}"${where.sql}
                 GROUP BY "${category}"${orderClause}
                 LIMIT ${resultLimit}`,
                where.params,
            );
            return c.json({ success: true, data: rows, records: rows });
        } catch (err) {
            // Return 404 for table/schema errors, 400 for validation errors.
            const msg = (err as Error).message;
            if (msg.includes('invalid_identifier') || msg.includes('table') || msg.includes('column')) {
                return c.json({ detail: 'Datasource not found' }, 404);
            }
            return c.json({ detail: msg }, 400);
        }
    });

    // GET /api/sync/datasources/{datasource_id}/tables/{table}/distinct/{column}/
    app.get('/api/sync/datasources/:datasource_id/tables/:table/distinct/:column/', async (c) => {
        const id = c.req.param('datasource_id');
        const rawTable = c.req.param('table');
        const rawCol = c.req.param('column');

        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        try {
            const runner = datasourceRunner(ds.kind, await mergeAccount(c.get('tenant'), ds.kind, ds.config), externalFetch);
            const schema = await inspectTable(runner, dialectOf(ds.kind), rawTable);
            const table = schema.table;
            const col = validateIdentifier(rawCol, schema.columns.map((column) => column.name));
            const limit = Math.max(1, Math.min(Number(c.req.query('limit') ?? 100), 1000));

            const rows = await runner.query(`SELECT DISTINCT "${col}" as val FROM "${table}" WHERE "${col}" IS NOT NULL LIMIT ${limit}`);
            const values = rows.map((r) => r.val);
            return c.json({ success: true, data: values });
        } catch (err) {
            return c.json({ detail: (err as Error).message }, 400);
        }
    });

    // POST /api/sync/datasources/{datasource_id}/tables/{table}/records/
    app.post('/api/sync/datasources/:datasource_id/tables/:table/records/', async (c) => {
        const id = c.req.param('datasource_id');
        const rawTable = c.req.param('table');
        const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;

        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);
        if(ds.kind==='supabase'&&(isNativePostgrest(ds)||c.req.query('schema')!==undefined&&c.req.query('schema')!=='public'||datasourceSchema(ds.kind,ds.config,undefined)!=='public'))return c.json({detail:'Selected-schema record editing is not supported.'},422);
        if (Object.keys(body).length === 0) {
            return c.json({ detail: 'No data provided' }, 400);
        }

        try {
            const runner = datasourceRunner(ds.kind, await mergeAccount(c.get('tenant'), ds.kind, ds.config), externalFetch);
            const dialect = dialectOf(ds.kind);
            const schema = await inspectTable(runner, dialect, rawTable);
            const table = schema.table;
            const columnNames = schema.columns.map((column) => column.name);
            const keys = Object.keys(body).map((key) => validateIdentifier(key, columnNames));
            const vals = Object.values(body);
            if (keys.length === 0) {
                return c.json({ success: false, message: 'No record fields supplied' }, 400);
            }

            const valuePlaceholders = placeholders(dialect, keys.length).join(', ');
            const colList = keys.map((k) => `"${k}"`).join(', ');
            const sql = `INSERT INTO "${table}" (${colList}) VALUES (${valuePlaceholders})`;

            await runner.exec(sql, vals);
            const recordId = body.id ?? crypto.randomUUID();

            return c.json({
                success: true,
                record_id: recordId as string | number,
                record: body,
                message: 'Record created',
            });
        } catch (err) {
            return c.json({ success: false, message: (err as Error).message }, 400);
        }
    });

    // PATCH /api/sync/datasources/{datasource_id}/tables/{table}/records/{record_id}
    app.patch('/api/sync/datasources/:datasource_id/tables/:table/records/:record_id', async (c) => {
        const id = c.req.param('datasource_id');
        const rawTable = c.req.param('table');
        const recordId = c.req.param('record_id');
        const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;

        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);
        if(ds.kind==='supabase'&&(isNativePostgrest(ds)||c.req.query('schema')!==undefined&&c.req.query('schema')!=='public'||datasourceSchema(ds.kind,ds.config,undefined)!=='public'))return c.json({detail:'Selected-schema record editing is not supported.'},422);

        try {
            const runner = datasourceRunner(ds.kind, await mergeAccount(c.get('tenant'), ds.kind, ds.config), externalFetch);
            const dialect = dialectOf(ds.kind);
            const schema = await inspectTable(runner, dialect, rawTable);
            const table = schema.table;
            const columnNames = schema.columns.map((column) => column.name);
            const keyColumn = schema.columns.find((column) => column.primary_key)?.name;
            if (!keyColumn) throw new Error('primary_key_required');
            const keys = Object.keys(body).map((key) => validateIdentifier(key, columnNames));
            const vals = Object.values(body);
            if (keys.length > 0) {
                const binds = placeholders(dialect, keys.length + 1);
                const setClause = keys.map((key, index) => `"${key}" = ${binds[index]}`).join(', ');
                const sql = `UPDATE "${table}" SET ${setClause} WHERE "${keyColumn}" = ${binds[keys.length]}`;
                await runner.exec(sql, [...vals, recordId]);
            }

            return c.json({
                success: true,
                record_id: recordId,
                record: body,
                message: 'Record updated',
            });
        } catch (err) {
            return c.json({ success: false, message: (err as Error).message }, 400);
        }
    });

    // GET /api/sync/datasources/{datasource_id}/search
    app.get('/api/sync/datasources/:datasource_id/search', async (c) => {
        const id = c.req.param('datasource_id');
        const query = c.req.query('q') ?? '';
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);
        const limit = Math.max(1, Math.min(Number(c.req.query('limit') ?? 10), 100));
        try {
            const mergedDs = { ...ds, config: scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'), ds.kind, ds.config),c.req.query('schema')) };
            return c.json({ matches: c.req.query('schema')!==undefined && ds.kind==='supabase' ? await (await nativePostgrestInspector(mergedDs.config,externalFetch)).search(query,limit) : await searchDatasource(mergedDs, query, limit, externalFetch) });
        } catch (error) {
            return c.json({ detail: `Search failed: ${(error as Error).message}` }, 502);
        }
    });


    // =========================================================================
    // Wave A3 — Datasource Views (10 ops)
    // =========================================================================

    const detailViews=async(owner:string)=>{
        const linked=(await new SiteConfigurationStore(controlRunner,owner).get())?.configuration.detailViews;
        return new Set(detailBindingRoles.map(role=>linked?.[role]));
    };
    app.get('/api/sync/views/',async c=>{
        const owner=c.get('tenant'),store=syncStoreFor(owner),usage=await savedViewUsage(controlRunner,owner);
        const storage=await controlRunner.query('SELECT key,value FROM settings WHERE tenant_slug=? AND key LIKE ?',[owner,'view_selection_storage:v1:%']);
        const linkedViews=await detailViews(owner);
        const groups=await Promise.all((await store.listDatasources()).map(async ds=>(await store.listViews(ds.id)).map(view=>({...serializeDatasourceView(view),datasource_name:ds.name,usage:usage[view.id]??[],...(linkedViews.has(view.id)?{detail_binding:true}:{}),selection_storage:!view.target_table.startsWith('fb_live_')||storage.some(row=>row.key===`view_selection_storage:v1:${view.id}`&&row.value==='saved-filters')?'saved-filters':'legacy-sql'}))));
        return c.json(groups.flat());
    });
    app.post('/api/sync/views/:view_id/preview/',bodyLimit({maxSize:2_100_000}),async c=>{
        c.header('Cache-Control','no-store');
        try{
            const store=syncStoreFor(c.get('tenant')),view=await store.getView(c.req.param('view_id'));
            if(!view)return c.json({detail:'View not found'},404);
            const ds=await store.getDatasource(view.datasource_id);if(!ds)return c.json({detail:'Datasource not found'},404);
            const input=await c.req.json(),page=Number(input.page??1);
            if(!Number.isSafeInteger(page)||page<1||page>10000)throw Error('invalid_page');
            if(input.filters!==undefined&&!Array.isArray(input.filters))throw Error('invalid_filters');
            const filters=input.filters===undefined?view.filters:savedViewFilters(input.filters);
            if((isNativePostgrest(ds) || ds.kind==='supabase' && view.source_schema!=null)){
                const inspector=await nativePostgrestInspector(scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'),ds.kind,ds.config),view.source_schema),externalFetch);
                const result=await inspector.rows(view.target_table,{offset:(page-1)*25,limit:25,filters,sort:view.default_sort?.column,order:view.default_sort?.direction});
                return c.json({rows:result.records,total:result.total,page,pageSize:25});
            }
            const runner=datasourceRunner(ds.kind,scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'),ds.kind,ds.config),view.source_schema),externalFetch);
            const result=await executeSingleTableRpc(runner,dialectOf(ds.kind),{table_name:view.target_table,columns:'*',joins:[],page,page_size:25,filters:[],sort_col:view.default_sort?.column??null,sort_dir:view.default_sort?.direction??'asc',search_query:'',search_cols:[]},filters);
            return c.json({...result,page,pageSize:25});
        }catch{return c.json({detail:'View preview unavailable. Check filters and datasource.'},422);}
    });

    // GET /api/sync/datasources/{datasource_id}/views/
    app.get('/api/sync/datasources/:datasource_id/views/', async (c) => {
        const dsId = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        if (!await store.getDatasource(dsId)) {
            return c.json({ detail: 'Datasource not found' }, 404);
        }
        const views = await store.listViews(dsId);
        return c.json(views.map(serializeDatasourceView));
    });

    // POST /api/sync/datasources/{datasource_id}/views/
    app.post('/api/sync/datasources/:datasource_id/views/', async (c) => {
        const dsId = c.req.param('datasource_id');
        const b = await c.req.json().catch(() => ({})) as any;
        const id = crypto.randomUUID();
        const store = syncStoreFor(c.get('tenant'));
        const datasource = await store.getDatasource(dsId);
        if (!datasource) return c.json({ detail: 'Datasource not found' }, 404);
        let sourceSchema:string|undefined;
        try{
            sourceSchema=datasourceSchema(datasource.kind,datasource.config,b.source_schema);
            if(sourceSchema!==undefined){
                const config=scopedDatasourceConfig(datasource.kind,await mergeAccount(c.get('tenant'),datasource.kind,datasource.config),sourceSchema);
                (await nativePostgrestInspector(config,externalFetch)).schema(b.target_table??b.table??'users');
            }
        }catch{return c.json({detail:'Schema or table unavailable. Check API exposure and permissions.'},422);}
        const created = await store.createView({
            datasource_id: dsId,
            source_schema: sourceSchema,
            name: b.name ?? 'New View',
            target_table: b.target_table ?? b.table ?? 'users',
            visible_columns: b.visible_columns,
            column_order: b.column_order,
            pinned_columns: b.pinned_columns,
            filters: b.filters,
            field_mappings: b.field_mappings,
            webhooks: b.webhooks,
            linked_views: b.linked_views,
            description: b.description,
        }, id, now());
        return c.json(serializeDatasourceView(created), 201);
    });

    // GET /api/sync/views/{view_id}/
    app.get('/api/sync/views/:view_id/', async (c) => {
        const viewId = c.req.param('view_id');
        const store = syncStoreFor(c.get('tenant'));
        const view = await store.getView(viewId);
        if (!view) return c.json({ detail: 'View not found' }, 404);
        const selection=(await controlRunner.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[c.get('tenant'),`view_selection_storage:v1:${view.id}`]))[0]?.value;
        return c.json({...serializeDatasourceView(view),...((await detailViews(c.get('tenant'))).has(viewId)?{detail_binding:true}:{}),
            selection_storage:!view.target_table.startsWith('fb_live_')||selection==='saved-filters'?'saved-filters':'legacy-sql'});
    });

    // Per-table policy is shared by every Saved View scoped to this table.
    const localizationTarget = async (tenant:string, viewId:string) => {
        const store=syncStoreFor(tenant);
        const view=await store.getView(viewId);
        const source=view && await store.getDatasource(view.datasource_id);
        if (!view || !source) return null;
        const schema=datasourceSchema(source.kind, source.config, view.source_schema)??'public';
        return {view,source,target:{datasourceId:source.id,schema,table:view.target_table}};
    };
    app.get('/api/sync/views/:view_id/localization/',async c=>{
        if (!consoleDataAdministrator(c.get('principal'))) return c.json({detail:'Administrator access required'},403);
        const owner=c.get('tenant'), resolved=await localizationTarget(owner,c.req.param('view_id'));
        if (!resolved) return c.json({detail:'Saved View not found'},404);
        const policy=await new RecordLocalizationPolicies(controlRunner,owner).get(resolved.target);
        return c.json({revision:policy?.revision??0,fields:policy?.fields??[],joined:!!policy?.joinedProjectId,supported:resolved.source.kind==='supabase'});
    });
    app.put('/api/sync/views/:view_id/localization/',async c=>{
        if (!consoleDataAdministrator(c.get('principal'))) return c.json({detail:'Administrator access required'},403);
        const request=recordLocalizationSaveSchema.safeParse(await c.req.json().catch(()=>null));
        if (!request.success) return c.json({detail:'Invalid localization fields'},422);
        const owner=c.get('tenant'), resolved=await localizationTarget(owner,c.req.param('view_id'));
        if (!resolved) return c.json({detail:'Saved View not found'},404);
        const {source,target,view}=resolved;
        if (source.kind!=='supabase') return c.json({detail:'Field localization requires a Supabase Saved View'},422);
        try {
            const config=scopedDatasourceConfig(source.kind,await mergeAccount(owner,source.kind,source.config),view.source_schema);
            const schema=source.kind==='supabase' && (isNativePostgrest(source)||view.source_schema!=null)
                ? (await nativePostgrestInspector(config,externalFetch)).schema(target.table)
                : await inspectTable(datasourceRunner(source.kind,config,externalFetch),dialectOf(source.kind),target.table,{foreignKeys:false});
            const keys=schema.columns.filter(column=>column.primary_key).map(column=>column.name).sort();
            if (!keys.length) return c.json({detail:'The table needs a primary key to localize records'},422);
            const fields=request.data.fields.map(field=>{
                const column=schema.columns.find(item=>item.name===field.name);
                const kind=column&&recordFieldKind(column.type);
                if (!kind||keys.includes(field.name))
                    throw Error('invalid_localization_column');
                return {...field,kind};
            });
            const storage=source.kind==='supabase'?await new TranslationStorageStore(controlRunner,owner).get():undefined;
            let joinedProjectId:string|null=null;
            if(storage?.projectId&&storage.configuration?.datasourceId===source.id&&fields.some(field=>field.mode==='localized')){
                const sqlRunner=datasourceRunner(source.kind,config,externalFetch);
                try {
                    const ready=await sqlRunner.query('SELECT project_id FROM translations.record_localization_ready_v1 WHERE tenant_id=$1 AND project_id=$2',[owner,storage.projectId]);
                    if(ready.length===1&&ready[0]?.project_id===storage.projectId)joinedProjectId=storage.projectId;
                }catch{ /* A legacy or separate store uses the approved-head fallback. */ }
                finally{await sqlRunner.close?.();}
            }
            const columns=schema.columns.filter(column=>/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(column.name)
                &&!['__proto__','prototype','constructor'].includes(column.name)).map(({name,type,nullable,primary_key})=>({name,type,nullable,primary_key}));
            const saved=await new RecordLocalizationPolicies(controlRunner,owner).save(target,{keys,fields,columns,joinedProjectId},request.data.expectedRevision,now());
            return saved ? c.json({revision:saved.revision,fields:saved.fields,joined:!!saved.joinedProjectId}) : c.json({detail:'Localization settings changed. Reload before saving.'},409);
        } catch {
            return c.json({detail:'Check the field types and primary key configuration.'},422);
        }
    });

    // PATCH /api/sync/views/{view_id}/
    async function publishedDetailView(owner:string,id:string){
        const active=await new LiveLayoutPublicationStore(controlRunner,owner).activeForServing();
        return Object.values(active?.layout.configuration.detailViews??{}).includes(id);
    }

    app.patch('/api/sync/views/:view_id/', async (c) => {
        const viewId = c.req.param('view_id');
        const b = await c.req.json().catch(() => ({})) as any;
        const store = syncStoreFor(c.get('tenant'));
        const existing = await store.getView(viewId);
        if (!existing) return c.json({ detail: 'View not found' }, 404);
        const datasource = await store.getDatasource(existing.datasource_id);
        if (!datasource) return c.json({ detail: 'Datasource not found' }, 404);
        if(b.binding_columns!==undefined&&!consoleDataAdministrator(c.get('principal')))return c.json({detail:'Administrator access required'},403);
        if(b.binding_columns!==undefined&&!(await detailViews(c.get('tenant'))).has(viewId))return c.json({detail:'Link this view to a detail template before choosing its binding fields.'},422);
        if(b.expected_updated_at!==undefined&&b.expected_updated_at!==existing.updated_at)return c.json({detail:'View changed. Reload before saving.'},409);
        try{
            b.source_schema=datasourceSchema(datasource.kind,datasource.config,b.source_schema??existing.source_schema);
            const config=scopedDatasourceConfig(datasource.kind,await mergeAccount(c.get('tenant'),datasource.kind,datasource.config),b.source_schema);
            const sourceChanged=(b.target_table??existing.target_table)!==existing.target_table
                || b.source_schema!==datasourceSchema(datasource.kind,datasource.config,existing.source_schema);
            if(sourceChanged&&await publishedDetailView(c.get('tenant'),viewId))return c.json({detail:'This Saved View serves a published detail layout. Publish a different binding before changing its source.'},409);
            const schema=isNativePostgrest(datasource)||b.source_schema!=null ? (await nativePostgrestInspector(config,externalFetch)).schema(b.target_table??existing.target_table) : await inspectTable(datasourceRunner(datasource.kind,config,externalFetch),dialectOf(datasource.kind),b.target_table??existing.target_table);
            if(sourceChanged&&b.binding_columns===undefined&&existing.binding_columns!=null)b.binding_columns=[];
            if(b.binding_columns!==undefined&&b.binding_columns!==null){
                b.binding_columns=detailBindingColumnsSchema.parse(b.binding_columns);
                if(!b.binding_columns.every((name:string)=>schema.columns.some(column=>column.name===name)))throw Error('invalid_binding_columns');
            }
            if(b.filters!==undefined){b.filters=savedViewFilters(b.filters);savedWhere(dialectOf(datasource.kind),schema.columns,b.filters);}
            if(b.default_sort!==undefined&&b.default_sort!==null&&(!schema.columns.some(column=>column.name===b.default_sort.column)||!['asc','desc'].includes(b.default_sort.direction)))throw Error('invalid_sort');
            for(const key of ['visible_columns','column_order'])if(b[key]!==undefined&&(!Array.isArray(b[key])||!b[key].every((name:unknown)=>schema.columns.some(column=>column.name===name))))throw Error('invalid_columns');
        }catch{return c.json({detail:'Invalid view filters, columns or ordering'},422);}
        const updated = await store.updateView(viewId, b, now(),b.expected_updated_at??existing.updated_at);
        if (!updated) return c.json({ detail: 'View changed or unavailable. Reload before saving.' }, b.expected_updated_at!==undefined?409:404);
        return c.json(serializeDatasourceView(updated));
    });

    // DELETE /api/sync/views/{view_id}/
    app.delete('/api/sync/views/:view_id/', async (c) => {
        const viewId = c.req.param('view_id');
        const store = syncStoreFor(c.get('tenant'));
        const existing = await store.getView(viewId);
        if (!existing) return c.json({ detail: 'View not found' }, 404);
        const usage=await savedViewUsage(controlRunner,c.get('tenant'));
        if(usage[viewId]?.length)return c.json({detail:'This Saved View is used by a page. Remove its page bindings before deleting it.'},409);
        await store.deleteView(viewId);
        return c.body(null, 204);
    });

    // GET /api/sync/views/{view_id}/records/
    app.get('/api/sync/views/:view_id/records/', async (c) => {
        const viewId = c.req.param('view_id');
        const page = parseInt(c.req.query('page') ?? '1', 10);
        const perPage = parseInt(c.req.query('per_page') ?? '25', 10);

        const store = syncStoreFor(c.get('tenant'));
        const view = await store.getView(viewId);
        if (!view) return c.json({ detail: 'View not found' }, 404);

        const ds = await store.getDatasource(view.datasource_id);
        if (ds && (isNativePostgrest(ds) || ds.kind==='supabase' && view.source_schema!=null)) {
            try {
                const inspector=await nativePostgrestInspector(scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'),ds.kind,ds.config),view.source_schema),externalFetch);
                const result=await inspector.rows(view.target_table,{offset:(page-1)*perPage,limit:perPage,filters:view.filters,sort:view.default_sort?.column,order:view.default_sort?.direction});
                return c.json({records:result.records,total_records:result.total,current_page:page,total_pages:Math.max(1,Math.ceil(result.total/perPage)),per_page:perPage,view_name:view.name,datasource_name:ds.name,target_table:view.target_table,visible_columns:view.visible_columns??[],timestamp_utc:now()});
            } catch { return c.json({detail:'Native saved-view read failed. Check table, filters and schema permissions.'},502); }
        }
        let records: Record<string, unknown>[] = [];
        let total = 0;

        if (ds) {
            try {
                const runner = datasourceRunner(ds.kind, scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'), ds.kind, ds.config),view.source_schema), externalFetch);
                const schema = await inspectTable(runner, dialectOf(ds.kind), view.target_table);
                const table = schema.table;
                const offset = (page - 1) * perPage;
                const orderColumn = schema.columns.find((column) => column.primary_key)?.name
                    ?? schema.columns[0]?.name;
                const where = buildWhere(
                    dialectOf(ds.kind),
                    schema.columns,
                    parseFilterList(view.filters),
                );

                const countRows = await runner.query(
                    `SELECT COUNT(*) as total FROM "${table}"${where.sql}`,
                    where.params,
                );
                total = Number(countRows[0]?.total ?? countRows[0]?.count ?? 0);
                records = await runner.query(
                    `SELECT * FROM "${table}"${where.sql}${orderColumn ? ` ORDER BY "${orderColumn}"` : ''} LIMIT ${perPage} OFFSET ${offset}`,
                    where.params,
                );
            } catch (error) {
                return c.json({ detail: `Failed to read view records: ${(error as Error).message}` }, 502);
            }
        }

        const totalPages = Math.max(1, Math.ceil(total / perPage));

        return c.json({
            records,
            total_records: total,
            current_page: page,
            total_pages: totalPages,
            per_page: perPage,
            view_name: view.name,
            datasource_name: ds?.name ?? 'Unknown',
            target_table: view.target_table,
            visible_columns: view.visible_columns ?? [],
            timestamp_utc: now(),
        });
    });

    // GET /api/sync/views/{view_id}/count
    app.get('/api/sync/views/:view_id/count', async (c) => {
        const viewId = c.req.param('view_id');
        const store = syncStoreFor(c.get('tenant'));
        const view = await store.getView(viewId);
        if (!view) return c.json({ detail: 'View not found' }, 404);

        const ds = await store.getDatasource(view.datasource_id);
        if (ds && (isNativePostgrest(ds) || ds.kind==='supabase' && view.source_schema!=null)) {
            try {
                const inspector=await nativePostgrestInspector(scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'),ds.kind,ds.config),view.source_schema),externalFetch);
                const result=await inspector.rows(view.target_table,{limit:1,filters:view.filters,countOnly:true});
                return c.json({view_id:viewId,total_records:result.total,view_name:view.name,datasource_name:ds.name,target_table:view.target_table,timestamp_utc:now()});
            } catch { return c.json({detail:'Native saved-view count failed.'},502); }
        }
        let count = 0;
        if (ds) {
            try {
                const runner = datasourceRunner(ds.kind, scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'), ds.kind, ds.config),view.source_schema), externalFetch);
                const schema = await inspectTable(runner, dialectOf(ds.kind), view.target_table);
                const where = buildWhere(
                    dialectOf(ds.kind),
                    schema.columns,
                    parseFilterList(view.filters),
                );
                const rows = await runner.query(
                    `SELECT COUNT(*) as total FROM "${schema.table}"${where.sql}`,
                    where.params,
                );
                count = Number(rows[0]?.total ?? rows[0]?.count ?? 0);
            } catch (error) {
                return c.json({ detail: `Failed to count view records: ${(error as Error).message}` }, 502);
            }
        }

        return c.json({
            view_id: viewId,
            total_records: count,
            view_name: view.name,
            datasource_name: ds?.name ?? 'Unknown',
            target_table: view.target_table,
            timestamp_utc: now(),
        });
    });

    // POST /api/sync/views/{view_id}/records/  (slashed → 405)
    //
    // The contract declares POST/PATCH on the SLASHLESS `/records` and GET on the
    // SLASHED `/records/`. The API therefore answers 405 for a write aimed at the
    // slashed path (the path exists, but only for GET). The real writes live on the
    // slashless paths below — restored 2026-08-06: the loop had 405'd all four,
    // removing a contract-declared write-through-a-view capability the framework
    // intentionally implemented (the public spec still declares create/patch_view_record).
    app.post('/api/sync/views/:view_id/records/', (c) =>
        c.json({ detail: 'Method Not Allowed' }, 405));

    // POST /api/sync/views/{view_id}/records  (slashless → insert a row via the view's target_table)
    app.post('/api/sync/views/:view_id/records', async (c) => {
        const viewId = c.req.param('view_id');
        const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;

        const store = syncStoreFor(c.get('tenant'));
        const view = await store.getView(viewId);
        if (!view) return c.json({ detail: 'View not found' }, 404);

        const ds = await store.getDatasource(view.datasource_id);
        if (!ds) return c.json({ success: false, message: 'Datasource not found' }, 400);

        if (ds.kind==='supabase' && (isNativePostgrest(ds) || (view.source_schema??datasourceSchema(ds.kind,ds.config,undefined))!=='public'))return c.json({detail:'Selected-schema record editing is not supported.'},422);
        try {
            const runner = datasourceRunner(ds.kind, await mergeAccount(c.get('tenant'), ds.kind, ds.config), externalFetch);
            const dialect = dialectOf(ds.kind);
            const schema = await inspectTable(runner, dialect, view.target_table);
            const table = schema.table;
            const columnNames = schema.columns.map((column) => column.name);
            const keys = Object.keys(body).map((key) => validateIdentifier(key, columnNames));
            const vals = Object.values(body);
            if (keys.length > 0) {
                const valuePlaceholders = placeholders(dialect, keys.length).join(', ');
                const colList = keys.map((k) => `"${k}"`).join(', ');
                await runner.exec(`INSERT INTO "${table}" (${colList}) VALUES (${valuePlaceholders})`, vals);
            }

            return c.json({
                success: true,
                message: 'Record created successfully',
            }, 201);
        } catch (err) {
            return c.json({ success: false, message: (err as Error).message }, 400);
        }
    });

    // PATCH /api/sync/views/{view_id}/records/  (slashed → 405, see POST above)
    app.patch('/api/sync/views/:view_id/records/', (c) =>
        c.json({ detail: 'Method Not Allowed' }, 405));

    // PATCH /api/sync/views/{view_id}/records  (slashless → update a row via the view's target_table)
    app.patch('/api/sync/views/:view_id/records', async (c) => {
        const viewId = c.req.param('view_id');
        const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;

        const store = syncStoreFor(c.get('tenant'));
        const view = await store.getView(viewId);
        if (!view) return c.json({ detail: 'View not found' }, 404);
        const datasource = await store.getDatasource(view.datasource_id);
        if (!datasource) return c.json({ detail: 'Associated datasource not found' }, 404);
        if (datasource.kind==='supabase' && (isNativePostgrest(datasource) || (view.source_schema??datasourceSchema(datasource.kind,datasource.config,undefined))!=='public'))return c.json({detail:'Selected-schema record editing is not supported.'},422);
        try {
            const runner = datasourceRunner(datasource.kind, await mergeAccount(c.get('tenant'), datasource.kind, datasource.config), externalFetch);
            const dialect = dialectOf(datasource.kind);
            const schema = await inspectTable(runner, dialect, view.target_table);
            const columnNames = schema.columns.map((column) => column.name);
            const keyColumn = validateIdentifier(c.req.query('key_column') ?? 'id', columnNames);
            if (!(keyColumn in body)) return c.json({ detail: `Missing key column: ${keyColumn}` }, 400);
            const updateKeys = Object.keys(body)
                .filter((key) => key !== keyColumn)
                .map((key) => validateIdentifier(key, columnNames));
            if (updateKeys.length === 0) return c.json({ detail: 'No fields to update' }, 400);
            const binds = placeholders(dialect, updateKeys.length + 1);
            const setClause = updateKeys.map((key, index) => `"${key}" = ${binds[index]}`).join(', ');
            await runner.exec(
                `UPDATE "${schema.table}" SET ${setClause} WHERE "${keyColumn}" = ${binds[updateKeys.length]}`,
                [...updateKeys.map((key) => body[key]), body[keyColumn]],
            );
            return c.json({ success: true, message: 'Record patched successfully' });
        } catch (error) {
            return c.json({ success: false, message: (error as Error).message }, 400);
        }
    });

    // POST /api/sync/views/{view_id}/trigger/
    app.post('/api/sync/views/:view_id/trigger/', async (c) => {
        const viewId = c.req.param('view_id');
        const payload = await c.req.json().catch(() => ({})) as Record<string, unknown>;
        const store = syncStoreFor(c.get('tenant'));
        const view = await store.getView(viewId);
        if (!view) return c.json({ detail: 'View not found' }, 404);

        const transformed: Record<string, unknown> = {};
        if (view.field_mappings && Object.keys(view.field_mappings).length > 0) {
            for (const [target, source] of Object.entries(view.field_mappings)) {
                transformed[target] = typeof source === 'string' && source in payload
                    ? payload[source]
                    : source;
            }
        } else {
            Object.assign(transformed, payload);
        }
        const webhooks = (view.webhooks ?? []).filter((item): item is { url: string } =>
            Boolean(item && typeof item === 'object' && typeof (item as { url?: unknown }).url === 'string'),
        );
        let delivered = 0;
        const failures: string[] = [];
        for (const webhook of webhooks) {
            try {
                const response = await guardedExternalFetch(externalFetch, webhook.url, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify(transformed),
                });
                if (!response.ok) throw new Error(`webhook_${response.status}`);
                delivered += 1;
            } catch (error) {
                failures.push((error as Error).message);
            }
        }
        if (failures.length > 0) {
            return c.json({
                success: false,
                message: `Delivered ${delivered}/${webhooks.length} webhooks`,
                data: transformed,
                errors: failures,
            }, 502);
        }
        return c.json({
            success: true,
            message: `Processed and routed to ${delivered} webhooks`,
            data: transformed,
        });
    });


    // =========================================================================
    // Wave A4 — Relationships, Sessions & Migration Checks (11 ops)
    // =========================================================================

    app.get('/api/sync/datasources/:datasource_id/tables/:table/fields/',async c=>{
        if(!consoleDataAdministrator(c.get('principal')))return c.json({detail:'Administrator access required'},403);
        const owner=c.get('tenant'),ds=await syncStoreFor(owner).getDatasource(c.req.param('datasource_id'));
        if(!ds)return c.json({detail:'Datasource not found'},404);
        try{
            const config=scopedDatasourceConfig(ds.kind,await mergeAccount(owner,ds.kind,ds.config),c.req.query('schema'));
            const extra=await projectionRelations(controlRunner,owner,ds.id,c.req.param('table'),ds.kind==='supabase'?datasourceSchema(ds.kind,ds.config,c.req.query('schema')):undefined);
            if(isNativePostgrest(ds)||ds.kind==='supabase'&&c.req.query('schema')!==undefined){
                const inspector=await nativePostgrestInspector(config,externalFetch);
                return c.json(await recordFieldCatalog({schema:async table=>inspector.schema(table),relationships:async()=>inspector.relationships().filter(edge=>{const keys=inspector.schema(edge.target_table).columns.filter(column=>column.primary_key);return keys.length===1&&keys[0]!.name===edge.target_column;}),read:async()=>{throw Error('metadata_only');}},c.req.param('table'),extra,c.req.query('relationship')));
            }
            return c.json(await recordFieldCatalog(sqlRecordReader(datasourceRunner(ds.kind,config,externalFetch),dialectOf(ds.kind)),c.req.param('table'),extra,c.req.query('relationship')));
        }catch{return c.json({detail:'Record fields unavailable. Check selected schema and relationship permissions.'},502);}
    });

    // GET /api/sync/datasources/{datasource_id}/relationships/
    app.get('/api/sync/datasources/:datasource_id/relationships/', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        try {
            if (isNativePostgrest(ds) || ds.kind==='supabase' && c.req.query('schema')!==undefined) {
                const inspector=await nativePostgrestInspector(scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'),ds.kind,ds.config),c.req.query('schema')),externalFetch);
                return c.json({tables:inspector.tables,relationships:inspector.relationships()});
            }
            const runner = datasourceRunner(ds.kind, scopedDatasourceConfig(ds.kind,await mergeAccount(c.get('tenant'), ds.kind, ds.config),c.req.query('schema')), externalFetch);
            const dialect = dialectOf(ds.kind);
            const tables = await listTables(runner, dialect);
            // Batched: one FK query (Postgres) or local per-table pragma (SQLite) — was N inspectTable calls.
            const relationships = (await listRelationships(runner, dialect)).map((r) => ({
                source_table: r.source_table,
                source_column: r.source_column,
                target_table: r.target_table,
                target_column: r.target_column,
                relationship_type: 'many_to_one',
            }));
            return c.json({ tables, relationships });
        } catch (error) {
            return c.json({ detail: `Failed to fetch relationships: ${(error as Error).message}` }, 502);
        }
    });

    // POST /api/sync/datasources/{datasource_id}/relationships/
    app.post('/api/sync/datasources/:datasource_id/relationships/', async (c) => {
        const id = c.req.param('datasource_id');
        const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        const customRels = [...((ds.config.relationships as Record<string, unknown>[] | undefined) ?? [])];
        if (customRels.some((relationship) =>
            relationship.from_table === b.from_table
            && relationship.from_column === b.from_column
            && relationship.to_table === b.to_table
            && relationship.to_column === b.to_column,
        )) {
            return c.json({ detail: 'Relationship already exists' }, 400);
        }
        const relationship = {
            ...b,
            relationship_type: b.relationship_type ?? 'many_to_one',
            label: b.label ?? null,
            display_column: b.display_column ?? null,
            cascade_delete: b.cascade_delete ?? false,
        };
        customRels.push(relationship);
        const index = customRels.length - 1;

        await store.updateDatasource(id, {
            config: { ...ds.config, relationships: customRels },
        }, now());

        return c.json({
            index,
            relationship,
        }, 201);
    });

    // GET /api/sync/datasources/{datasource_id}/relationships/user-defined/
    app.get('/api/sync/datasources/:datasource_id/relationships/user-defined/', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        const customRels = (ds.config.relationships as Record<string, unknown>[] | undefined) ?? [];
        const indexed = customRels.map((r, idx) => ({ index: idx, ...r }));

        return c.json({
            relationships: indexed,
            total: indexed.length,
        });
    });

    // PUT /api/sync/datasources/{datasource_id}/relationships/{index}/
    app.put('/api/sync/datasources/:datasource_id/relationships/:index/', async (c) => {
        try {
            const id = c.req.param('datasource_id');
            const rawIndex = c.req.param('index');
            const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;

            const store = syncStoreFor(c.get('tenant'));
            const ds = await store.getDatasource(id);
            // Check datasource existence FIRST. If datasource doesn't
            // exist, return 404 regardless of whether index is valid. This matches
            // the API behavior (datasource check takes priority over index validation).
            if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

            // Validate required body fields AFTER datasource check.
            // The API returns 422 for missing required fields, but only after
            // confirming the datasource exists.
            const requiredFields = ['from_column', 'from_table', 'to_column', 'to_table'];
            const missingFields = requiredFields.filter((field) => b[field] === undefined || b[field] === null || b[field] === '');
            if (missingFields.length > 0) {
                return c.json(validationError(
                    missingFields.map((field) => ({
                        type: 'missing',
                        loc: ['body', field],
                        msg: 'Field required',
                        input: null,
                    })),
                ), 422);
            }

            const index = parseInt(rawIndex, 10);
            // If index is not a valid integer, return 422 with validation
            // error (not 404). The API validates path params and returns 422 for type
            // mismatches like "unable to parse string as an integer". This validation
            // happens AFTER datasource existence check.
            if (isNaN(index)) {
                return c.json(validationError([
                    { type: 'int_parsing', loc: ['path', 'index'], msg: 'Input should be a valid integer, unable to parse string as an integer', input: rawIndex },
                ]), 422);
            }

            const customRels = [...((ds.config.relationships as Record<string, unknown>[] | undefined) ?? [])];
            if (index < 0 || index >= customRels.length) {
                return c.json({ detail: 'Relationship index out of range' }, 400);
            }
            try {
                await validateRelationshipDefinition(
                    datasourceRunner(ds.kind, await mergeAccount(c.get('tenant'), ds.kind, ds.config), externalFetch),
                    dialectOf(ds.kind),
                    b,
                );
            } catch (error) {
                return c.json({ detail: (error as Error).message }, 400);
            }

            customRels[index] = b;
            await store.updateDatasource(id, {
                config: { ...ds.config, relationships: customRels },
            }, now());

            return c.json({
                index,
                relationship: b,
            });
        } catch (err) {
            const error = err as Error;
            // Unexpected errors (TypeError, etc.) return 500.
            if (error.name === 'TypeError' || error.name === 'ReferenceError' || !(error instanceof Error)) {
                return c.json(internalServerError(error), 500);
            }
            // Database connection errors and other unexpected errors also return 500.
            return c.json({ detail: error.message || 'Internal server error' }, 500);
        }
    });

    // DELETE /api/sync/datasources/{datasource_id}/relationships/{index}/
    app.delete('/api/sync/datasources/:datasource_id/relationships/:index/', async (c) => {
        const id = c.req.param('datasource_id');
        const rawIndex = c.req.param('index');

        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        // Check datasource existence FIRST. If datasource doesn't
        // exist, return 404 regardless of whether index is valid. This matches
        // the API behavior (datasource check takes priority over index validation).
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        const index = parseInt(rawIndex, 10);
        // If index is not a valid integer, return 422 with validation
        // error (not 404). The API validates path params and returns 422 for type
        // mismatches like "unable to parse string as an integer". This validation
        // happens AFTER datasource existence check.
        if (isNaN(index)) {
            return c.json(validationError([
                { type: 'int_parsing', loc: ['path', 'index'], msg: 'Input should be a valid integer, unable to parse string as an integer', input: rawIndex },
            ]), 422);
        }

        const customRels = [...((ds.config.relationships as Record<string, unknown>[] | undefined) ?? [])];
        if (index < 0 || index >= customRels.length) {
            return c.json({ detail: 'Relationship index out of range' }, 400);
        }
        const [removed] = customRels.splice(index, 1);
        await store.updateDatasource(id, {
            config: { ...ds.config, relationships: customRels },
        }, now());

        return c.json({
            success: true,
            removed,
        });
    });

    // GET /api/sync/datasources/{datasource_id}/tables/{table_name}/session/
    app.get('/api/sync/datasources/:datasource_id/tables/:table_name/session/', async (c) => {
        const id = c.req.param('datasource_id');
        const table = c.req.param('table_name');
        const datasource = await syncStoreFor(c.get('tenant')).getDatasource(id);
        if (!datasource) return c.json({ detail: 'Datasource not found' }, 404);
        const kv = kvStoreFor(c.get('tenant'));
        const sessionKey = schemaSessionKey(id,table,c.req.query('schema')===undefined?undefined:datasourceSchema(datasource.kind,datasource.config,c.req.query('schema')));
        const session = await kv.getJson<Record<string, unknown> | null>(sessionKey, null);

        return c.json(session ?? {});
    });

    // POST /api/sync/datasources/{datasource_id}/tables/{table_name}/session/
    app.post('/api/sync/datasources/:datasource_id/tables/:table_name/session/', async (c) => {
        const id = c.req.param('datasource_id');
        const table = c.req.param('table_name');
        const datasource = await syncStoreFor(c.get('tenant')).getDatasource(id);
        if (!datasource) return c.json({ detail: 'Datasource not found' }, 404);
        const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
        const kv = kvStoreFor(c.get('tenant'));
        const sessionKey = schemaSessionKey(id,table,c.req.query('schema')===undefined?undefined:datasourceSchema(datasource.kind,datasource.config,c.req.query('schema')));
        await kv.setJson(sessionKey, body, now());

        return c.json({
            status: 'saved',
            persisted: true,
            message: 'Session saved',
        });
    });

    // DELETE /api/sync/datasources/{datasource_id}/tables/{table_name}/session/
    app.delete('/api/sync/datasources/:datasource_id/tables/:table_name/session/', async (c) => {
        const id = c.req.param('datasource_id');
        const table = c.req.param('table_name');
        const datasource = await syncStoreFor(c.get('tenant')).getDatasource(id);
        if (!datasource) return c.json({ detail: 'Datasource not found' }, 404);
        const kv = kvStoreFor(c.get('tenant'));
        const sessionKey = schemaSessionKey(id,table,c.req.query('schema')===undefined?undefined:datasourceSchema(datasource.kind,datasource.config,c.req.query('schema')));
        await kv.setJson(sessionKey, null, now());

        return c.json({ status: 'ok' });
    });

    // GET /api/sync/datasources/{datasource_id}/check-migration
    app.get('/api/sync/datasources/:datasource_id/check-migration', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        if (ds.kind !== 'supabase') {
            return c.json({
                applicable: false,
                reason: 'Migration only applies to Supabase datasources',
            });
        }
        const url = String(ds.config.url ?? '').replace(/\/+$/, '');
        const serviceKey = String(ds.config.serviceKey ?? ds.config.service_key ?? '');
        if (!url || !serviceKey) {
            return c.json({ applicable: true, applied: false, error: 'Supabase URL and service key are required' });
        }
        try {
            const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' };
            const [schemaResponse, aggregateResponse] = await Promise.all([
                guardedExternalFetch(externalFetch, `${url}/rest/v1/rpc/frontbase_get_schema_info`, {
                    method: 'POST', headers, body: '{}',
                }),
                guardedExternalFetch(externalFetch, `${url}/rest/v1/rpc/frontbase_aggregate`, {
                    method: 'POST', headers, body: '{}',
                }),
            ]);
            const missing = [
                schemaResponse.status === 404 ? 'frontbase_get_schema_info' : null,
                aggregateResponse.status === 404 ? 'frontbase_aggregate' : null,
            ].filter(Boolean);
            return c.json({
                applicable: true,
                applied: missing.length === 0,
                error: missing.length > 0 ? `Missing functions: ${missing.join(', ')}` : null,
            });
        } catch (error) {
            return c.json({ applicable: true, applied: false, error: (error as Error).message });
        }
    });

    // POST /api/sync/datasources/{datasource_id}/apply-migration
    app.post('/api/sync/datasources/:datasource_id/apply-migration', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);
        if (ds.kind !== 'supabase') {
            return c.json({ detail: 'Migration only applies to Supabase datasources' }, 400);
        }
        const url = String(ds.config.url ?? '').replace(/\/+$/, '');
        const serviceKey = String(ds.config.serviceKey ?? ds.config.service_key ?? '');
        const migrationSql = String(ds.config.migrationSql ?? ds.config.migration_sql ?? '');
        if (!url || !serviceKey || !migrationSql) {
            return c.json({
                applicable: true,
                applied: false,
                error: 'Supabase URL, service key, and migration SQL are required',
            }, 503);
        }
        try {
            const response = await guardedExternalFetch(externalFetch, `${url}/rest/v1/rpc/exec_sql`, {
                method: 'POST',
                headers: {
                    apikey: serviceKey,
                    Authorization: `Bearer ${serviceKey}`,
                    'content-type': 'application/json',
                },
                body: JSON.stringify({ query: migrationSql }),
            });
            if (!response.ok) throw new Error(`supabase_migration_${response.status}`);
            return c.json({ applicable: true, applied: true });
        } catch (error) {
            return c.json({ applicable: true, applied: false, error: (error as Error).message }, 502);
        }
    });

    // GET /api/sync/datasources/{datasource_id}/wordpress/discover/
    app.get('/api/sync/datasources/:datasource_id/wordpress/discover/', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);
        if (ds.kind !== 'wordpress_plugin') {
            return c.json({
                detail: `Datasource '${ds.name}' is of type ${ds.kind}, not wordpress_plugin.`,
            }, 400);
        }
        try {
            const wp = wordpressConfig(ds.config);
            const response = await guardedExternalFetch(externalFetch, `${wp.baseUrl}/discover`, {
                headers: wp.headers,
            });
            if (!response.ok) throw new Error(`wordpress_${response.status}`);
            const manifest = await response.json() as unknown;
            return c.json(manifest && typeof manifest === 'object' ? manifest : {});
        } catch (error) {
            return c.json({ detail: `WordPress discovery failed: ${(error as Error).message}` }, 502);
        }
    });


    // =========================================================================
    // Wave A5 — Settings, Redis & WordPress Import (6 ops)
    // =========================================================================

    // GET /api/sync/settings/redis/
    app.get('/api/sync/settings/redis/', async (c) => {
        const kv = kvStoreFor(c.get('tenant'));
        const redisConf = await kv.getJson<Record<string, unknown>>('sync_redis_settings', {});
        // When no saved type, default to 'self-hosted'.
        const savedType = String(redisConf.redis_type ?? 'self-hosted');
        const isUpstash = savedType === 'upstash' && Boolean(redisConf.redis_url && redisConf.redis_token);
        return c.json({
            redis_url: isUpstash ? String(redisConf.redis_url) : 'http://redis-http:80',
            redis_token: null,
            redis_type: isUpstash ? 'upstash' : 'self-hosted',
            redis_enabled: Boolean(redisConf.redis_enabled ?? false),
            cache_ttl_data: Number(redisConf.cache_ttl_data ?? 60),
            cache_ttl_count: Number(redisConf.cache_ttl_count ?? 300),
        });
    });

    // PUT /api/sync/settings/redis/
    app.put('/api/sync/settings/redis/', async (c) => {
        const b = await c.req.json().catch(() => ({})) as Record<string, unknown>;
        const kv = kvStoreFor(c.get('tenant'));
        const existing = await kv.getJson<Record<string, unknown>>('sync_redis_settings', {});
        const rawToken = b.redis_token ? String(b.redis_token) : '';
        const tokenCiphertext = rawToken
            ? await syncStoreFor(c.get('tenant')).encryptSecret(rawToken)
            : existing.redis_token_ciphertext ?? null;
        const updated = {
            redis_enabled: Boolean(b.redis_enabled ?? false),
            redis_type: String(b.redis_type ?? 'upstash'),
            redis_url: b.redis_url ? String(b.redis_url) : null,
            redis_token_ciphertext: tokenCiphertext,
            cache_ttl_data: Number(b.cache_ttl_data ?? 60),
            cache_ttl_count: Number(b.cache_ttl_count ?? 300),
        };
        await kv.setJson('sync_redis_settings', updated, now());
        // Return response with same field order as API.
        return c.json({
            redis_url: updated.redis_url,
            redis_token: null,
            redis_type: updated.redis_type,
            redis_enabled: updated.redis_enabled,
            cache_ttl_data: updated.cache_ttl_data,
            cache_ttl_count: updated.cache_ttl_count,
        });
    });

    // POST /api/sync/settings/redis/test/
    app.post('/api/sync/settings/redis/test/', async (c) => {
        const kv = kvStoreFor(c.get('tenant'));
        const stored = await kv.getJson<Record<string, unknown>>('sync_redis_settings', {});
        const b = await c.req.json().catch(() => ({})) as { redis_url?: string; redis_token?: string };
        const redisUrl = b.redis_url ?? (stored.redis_url ? String(stored.redis_url) : '');
        let redisToken = b.redis_token ?? '';
        if (!redisToken && stored.redis_token_ciphertext) {
            redisToken = await syncStoreFor(c.get('tenant')).decryptSecret(
                String(stored.redis_token_ciphertext),
            );
        }
        if (!redisUrl) {
            return c.json({ success: false, message: 'Redis URL is empty' });
        }
        if (!validUpstashRestUrl(redisUrl) || !redisToken) {
            return c.json({ success: false, message: 'Valid Upstash REST URL and token required' });
        }
        try {
            const response = await guardedExternalFetch(externalFetch, `${redisUrl.replace(/\/+$/, '')}/ping`, {
                headers: { authorization: `Bearer ${redisToken}` },
            });
            if (!response.ok) {
                return c.json({ success: false, message: 'Redis connection failed' });
            }
            return c.json({ success: true, message: 'Redis connection test succeeded' });
        } catch {
            return c.json({ success: false, message: 'Redis connection failed' });
        }
    });

    // POST /api/sync/wordpress/import/
    app.post('/api/sync/wordpress/import/', async (c) => {
        const body = await c.req.json().catch(() => ({})) as {
            datasource_id?: string;
            options?: Record<string, unknown>;
        };

        // Validate datasource_id type before processing.
        if (body.datasource_id !== undefined && typeof body.datasource_id !== 'string') {
            return c.json(validationError([
                { type: 'string_type', loc: ['body', 'datasource_id'], msg: 'Input should be a valid string', input: body.datasource_id },
            ]), 422);
        }

        const datasource = await syncStoreFor(c.get('tenant')).getDatasource(String(body.datasource_id ?? ''));
        if (!datasource) return c.json({ detail: 'Datasource not found' }, 404);
        if (datasource.kind !== 'wordpress_plugin') {
            return c.json({ detail: `Datasource is not wordpress_plugin` }, 400);
        }
        const postTypes = Array.isArray(body.options?.postTypes)
            ? body.options.postTypes.filter((value): value is string =>
                typeof value === 'string' && /^[a-zA-Z0-9_-]{1,50}$/.test(value))
            : [];
        if (postTypes.length === 0 || postTypes.length > 20) {
            return c.json({ detail: 'options.postTypes must list 1-20 valid post types' }, 400);
        }
        const importId = crypto.randomUUID();
        const kv = kvStoreFor(c.get('tenant'));
        const state: Record<string, unknown> = {
            importId,
            datasourceId: datasource.id,
            status: 'running',
            startedAt: now(),
            totalRecords: 0,
            processedRecords: 0,
            failedRecords: 0,
            postTypes: {},
            records: {},
            errors: [],
        };
        await kv.setJson(`wp_import:${importId}`, state, now());
        try {
            const wp = wordpressConfig(datasource.config);
            const pageSize = Math.max(1, Math.min(Number(body.options?.pageSize ?? 100), 100));
            let processed = 0;
            for (const postType of postTypes) {
                const imported: unknown[] = [];
                for (let page = 1; page <= 100; page += 1) {
                    const url = new URL(`${wp.baseUrl}/extract/${encodeURIComponent(postType)}`);
                    url.searchParams.set('page', String(page));
                    url.searchParams.set('per_page', String(pageSize));
                    const response = await guardedExternalFetch(externalFetch, url.toString(), { headers: wp.headers });
                    if (!response.ok) throw new Error(`wordpress_extract_${response.status}`);
                    const payload = await response.json() as { records?: unknown[]; total?: number };
                    const records = Array.isArray(payload.records) ? payload.records : [];
                    imported.push(...records);
                    processed += records.length;
                    state.currentPostType = postType;
                    state.currentPage = page;
                    state.totalRecords = Number(state.totalRecords ?? 0) + (page === 1 ? Number(payload.total ?? records.length) : 0);
                    state.processedRecords = processed;
                    (state.records as Record<string, unknown[]>)[postType] = imported;
                    await kv.setJson(`wp_import:${importId}`, state, now());
                    if (records.length < pageSize) break;
                    if (page === 100) throw new Error('wordpress_import_page_limit');
                }
                (state.postTypes as Record<string, unknown>)[postType] = {
                    postType,
                    imported: imported.length,
                    failed: 0,
                };
            }
            state.status = 'completed';
            state.completedAt = now();
            state.successful = processed;
            await kv.setJson(`wp_import:${importId}`, state, now());
            return c.json({ import_id: importId });
        } catch (error) {
            state.status = 'failed';
            state.completedAt = now();
            state.errors = [{ message: (error as Error).message }];
            await kv.setJson(`wp_import:${importId}`, state, now());
            return c.json({ detail: 'Failed to import WordPress content' }, 502);
        }
    });

    // GET /api/sync/wordpress/import/{import_id}/
    app.get('/api/sync/wordpress/import/:import_id/', async (c) => {
        const importId = c.req.param('import_id');
        const kv = kvStoreFor(c.get('tenant'));
        const record = await kv.getJson<Record<string, unknown> | null>(`wp_import:${importId}`, null);
        return record ? c.json(record) : c.json({ detail: 'Import not found' }, 404);
    });

    // GET /api/sync/wordpress/import/{import_id}/progress/
    app.get('/api/sync/wordpress/import/:import_id/progress/', async (c) => {
        const importId = c.req.param('import_id');
        const kv = kvStoreFor(c.get('tenant'));

        c.header('Content-Type', 'text/event-stream');
        c.header('Cache-Control', 'no-cache');
        c.header('Connection', 'keep-alive');

        return stream(c, async (stream) => {
            // Always start streaming (return 200), even if import not found.
            // Ping for a grace period (5 seconds) before declaring import not found.
            let misses = 0;
            const maxMisses = 20;  // 20 * 0.25s = 5 seconds grace period

            while (misses <= maxMisses) {
                const record = await kv.getJson<Record<string, unknown> | null>(`wp_import:${importId}`, null);

                if (!record) {
                    misses += 1;
                    if (misses > maxMisses) {
                        // Grace period expired - import not found
                        await stream.write(`event: complete\ndata: ${JSON.stringify({ status: 'failed', errors: [{ message: 'Import not found or access denied' }] })}\n\n`);
                        return;
                    }
                    // Send keepalive ping
                    await stream.write(': ping\n\n');
                    await new Promise((resolve) => setTimeout(resolve, 250));
                    continue;
                }

                // Import found - send progress
                misses = 0;
                await stream.write(`event: progress\ndata: ${JSON.stringify(record)}\n\n`);

                const isComplete = ['completed', 'failed', 'partial'].includes(String(record.status));
                if (isComplete) {
                    await stream.write(`event: complete\ndata: ${JSON.stringify(record)}\n\n`);
                    return;
                }

                // Wait before next poll
                await new Promise((resolve) => setTimeout(resolve, 500));
            }
        });
    });


    // =========================================================================
    // Sheets OAuth (3 ops)
    // =========================================================================

    // POST /api/sync/datasources/sheets/connect/issue/
    // Mint a single-use bearer capability. Only the SHA-256 of the token is persisted;
    // the raw token is returned to the SPA (which never sees the hash) and is later
    // presented by the Google Sheets add-on at /callback. The callback claims it
    // atomically via `WHERE consumed_at IS NULL`, making it single-use across isolates.
    // A 122-bit randomUUID is ample entropy for a 15-minute, CAS-protected, single-use
    // capability. addonInstallUrl is the fixed Google Workspace Marketplace listing;
    // the host overrides via deps.sheetsAddonUrl (empty default => SPA uses its bundled
    // fallback, matching the FRONTBASE_SHEETS_ADDON_URL env semantics).
    app.post('/api/sync/datasources/sheets/connect/issue/', async (c) => {
        const body = await c.req.json().catch(() => ({})) as { datasource_id?: string | null };
        const tenant = c.get('tenant');
        // Preserve existing reconnect-target validation.
        if (body.datasource_id && !await syncStoreFor(tenant).getDatasource(body.datasource_id)) {
            return c.json({ detail: 'Datasource not found' }, 404);
        }
        const token = crypto.randomUUID();
        const tokenHash = await sha256Hex(token);
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        await controlRunner.exec(
            `INSERT INTO sheets_connect_tokens
                (token_hash, tenant_slug, datasource_id, expires_at, consumed_at, created_at)
             VALUES (?,?,?,?,NULL,?)`,
            [tokenHash, tenant, body.datasource_id ?? null, expiresAt, now()],
        );
        return c.json({
            token,
            addonInstallUrl: sheetsAddonUrl,
            expiresAt,
        });
    });

    // POST /api/sync/datasources/sheets/connect/callback/
    app.post('/api/sync/datasources/sheets/connect/callback/', async (c) => {
        // Collect all validation errors before returning.
        const details: { type: string; loc: string[]; msg: string; input: unknown }[] = [];

        // Validate required query parameter local_kw.
        const localKw = c.req.query('local_kw');
        if (localKw === undefined || localKw === null) {
            details.push({ type: 'missing', loc: ['query', 'local_kw'], msg: 'Field required', input: null });
        }

        const body = (await c.req.json().catch(() => ({})) ?? {}) as {
            token?: string;
            spreadsheetId?: string;
            spreadsheetName?: string | null;
            webAppUrl?: string;
            webAppSecret?: string;
        };

        // Validate token body parameter type.
        if (body.token !== undefined && typeof body.token !== 'string') {
            details.push({ type: 'string_type', loc: ['body', 'token'], msg: 'Input should be a valid string', input: body.token });
        }

        if (details.length > 0) {
            return c.json(validationError(details), 422);
        }
        const tokenHash = await sha256Hex(String(body.token ?? ''));
        const rows = await controlRunner.query(
            `SELECT tenant_slug, datasource_id, expires_at, consumed_at
             FROM sheets_connect_tokens WHERE token_hash = ?`,
            [tokenHash],
        );
        const pending = rows[0];
        if (!pending || pending.consumed_at || Date.parse(String(pending.expires_at)) <= Date.now()) {
            // Return 422 with validation shape for invalid/expired/used tokens.
            return c.json(validationError([
                { type: 'value_error', loc: ['body', 'token'], msg: 'Connect token is invalid, expired, or already used', input: body.token ?? null },
            ]), 422);
        }
        const claimed = await controlRunner.exec(
            `UPDATE sheets_connect_tokens SET consumed_at = ?
             WHERE token_hash = ? AND consumed_at IS NULL`,
            [now(), tokenHash],
        );
        if (claimed !== 1) {
            return c.json(validationError([
                { type: 'value_error', loc: ['body', 'token'], msg: 'Connect token is invalid, expired, or already used', input: body.token ?? null },
            ]), 422);
        }

        const tenant = String(pending.tenant_slug);
        const store = syncStoreFor(tenant);
        const accountId = pending.datasource_id ? String(pending.datasource_id) : crypto.randomUUID();
        const config = {
            spreadsheetId: body.spreadsheetId,
            webAppUrl: body.webAppUrl,
            webAppSecret: body.webAppSecret,
        };
        if (pending.datasource_id) {
            await store.updateDatasource(accountId, {
                name: body.spreadsheetName ?? 'Google Sheet',
                kind: 'google_sheets',
                config,
            }, now());
        } else {
            await store.createDatasource({
                name: body.spreadsheetName ?? 'Google Sheet',
                kind: 'google_sheets',
                config,
            }, accountId, now());
        }
        const result = {
            connected: true,
            accountId,
            spreadsheetName: body.spreadsheetName ?? 'Google Sheet',
        };
        await controlRunner.exec(
            'UPDATE sheets_connect_tokens SET result = ? WHERE token_hash = ?',
            [JSON.stringify(result), tokenHash],
        );
        return c.json({ ok: true, accountId });
    });

    // GET /api/sync/datasources/sheets/connect/status/
    app.get('/api/sync/datasources/sheets/connect/status/', async (c) => {
        const token = c.req.query('token');
        // If token is missing from query, return 422 with validation shape.
        if (token === undefined || token === '') {
            return c.json(validationError([
                { type: 'missing', loc: ['query', 'token'], msg: 'Field required', input: null },
            ]), 422);
        }
        if (token.length < 10) {
            return c.json(validationError([
                { type: 'value_error', loc: ['query', 'token'], msg: 'Invalid token', input: token },
            ]), 422);
        }
        const rows = await controlRunner.query(
            `SELECT result FROM sheets_connect_tokens
             WHERE token_hash = ? AND tenant_slug = ? AND expires_at > ?`,
            [await sha256Hex(token), c.get('tenant'), now()],
        );
        if (!rows[0]?.result) return c.json({ connected: false });
        try {
            return c.json(JSON.parse(String(rows[0].result)) as {
                connected: boolean;
                accountId?: string;
                spreadsheetName?: string;
            });
        } catch {
            return c.json({ connected: false });
        }
    });

    // =========================================================================
    // Supabase Migration Endpoints (ported from backend)
    // =========================================================================

    // GET /api/sync/datasources/{datasource_id}/check-migration
    app.get('/api/sync/datasources/:datasource_id/check-migration/', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        // Only applicable for Supabase
        if (ds.kind !== 'supabase') {
            return c.json({ applicable: false, reason: 'Migration only applies to Supabase datasources' });
        }

        try {
            const runner = datasourceRunner(ds.kind, await mergeAccount(c.get('tenant'), ds.kind, ds.config), externalFetch);
            // Check if execute_query function exists
            const rows = await runner.query(`
                SELECT EXISTS (
                    SELECT 1 FROM pg_proc
                    WHERE proname = 'execute_query'
                    AND pronamespace = 'public'::regnamespace
                ) AS exists
            `);
            const hasExecuteQuery = rows[0]?.exists === true;

            return c.json({
                applicable: true,
                applied: hasExecuteQuery,
                functions: hasExecuteQuery ? ['execute_query', 'execute_sql'] : [],
            });
        } catch (error) {
            return c.json({ applicable: true, applied: false, error: (error as Error).message });
        }
    });

    // POST /api/sync/datasources/{datasource_id}/apply-migration
    app.post('/api/sync/datasources/:datasource_id/apply-migration/', async (c) => {
        const id = c.req.param('datasource_id');
        const store = syncStoreFor(c.get('tenant'));
        const ds = await store.getDatasource(id);
        if (!ds) return c.json({ detail: 'Datasource not found' }, 404);

        // Only applicable for Supabase
        if (ds.kind !== 'supabase') {
            return c.json({ detail: 'Migration only applies to Supabase datasources' }, 400);
        }

        try {
            // SQL comes from the request body when provided (SPA may carry a custom
            // migration). Default to the canonical setup SQL so a bodyless POST
            // (re)applies execute_query / execute_sql / frontbase_* helpers — the
            // same migration auto-applied at create time.
            const body = await c.req.json().catch(() => ({})) as { sql?: string };
            const migrationSql = (body.sql && typeof body.sql === 'string' && body.sql.trim())
                ? body.sql
                : SUPABASE_SETUP_SQL;

            const runner = datasourceRunner(ds.kind, await mergeAccount(c.get('tenant'), ds.kind, ds.config), externalFetch);
            const { successCount, errors } = await applyMigrationStatements(runner, migrationSql);

            if (errors.length > 0) {
                return c.json({
                    success: false,
                    message: `Migration completed with ${errors.length} errors`,
                    errors: errors.slice(0, 5), // Return first 5 errors
                }, 500);
            }

            return c.json({
                success: true,
                message: 'Migration applied successfully',
                statementsExecuted: successCount,
            });
        } catch (error) {
            return c.json({ detail: `Failed to apply migration: ${(error as Error).message}` }, 500);
        }
    });
}

/**
 * Split SQL into individual statements, respecting $$ dollar-quoted blocks.
 * Basic implementation for migration purposes.
 */
function splitSqlStatements(sql: string): string[] {
    const statements: string[] = [];
    let current = '';
    let inDollarQuote = false;
    let dollarQuoteTag = '';
    let i = 0;

    while (i < sql.length) {
        // Check for dollar quote start/end
        if (sql[i] === '$') {
            const tagMatch = sql.substring(i).match(/^(\$(\$?[a-zA-Z_][a-zA-Z0-9_]*)?\$)/);
            if (tagMatch && tagMatch[1]) {
                const tag = tagMatch[1];
                if (inDollarQuote && tag === dollarQuoteTag) {
                    inDollarQuote = false;
                    dollarQuoteTag = '';
                    current += tag;
                    i += tag.length;
                    continue;
                } else if (!inDollarQuote) {
                    inDollarQuote = true;
                    dollarQuoteTag = tag;
                    current += tag;
                    i += tag.length;
                    continue;
                }
            }
        }

        // Split by semicolon only when not in dollar quote
        if (!inDollarQuote && sql[i] === ';') {
            statements.push(current.trim());
            current = '';
            i++;
            continue;
        }

        current += sql[i];
        i++;
    }

    if (current.trim()) {
        statements.push(current.trim());
    }

    return statements.filter(s => s.length > 0);
}

/**
 * Apply a multi-statement SQL migration through a DbRunner, one statement at a
 * time. Shared by the create-time auto-apply (Supabase) and the explicit
 * /apply-migration endpoint.
 *
 * - Splits with `splitSqlStatements` (respects `$$` dollar-quoting).
 * - Strips LEADING full-line `--` comments from each statement. The setup SQL
 *   interleaves a comment header above every `CREATE FUNCTION`, so without this
 *   strip every statement would start with `--` and be skipped as "just a
 *   comment". Comments INSIDE a `$$` body are never leading, so they survive.
 * - Tolerates idempotent re-runs: CREATE OR REPLACE is the norm, and any error
 *   mentioning "already exists" / "duplicate" is swallowed (re-applying on an
 *   already-migrated project is a no-op, not a failure).
 *
 * Returns `{ successCount, errors }` and never throws — callers decide whether
 * the collected errors are fatal (the create path ignores them entirely).
 */
async function applyMigrationStatements(
    runner: DbRunner,
    sql: string,
): Promise<{ successCount: number; errors: string[] }> {
    const statements = splitSqlStatements(sql);
    const errors: string[] = [];
    let successCount = 0;
    for (const stmt of statements) {
        const lines = stmt.split('\n');
        let i = 0;
        while (i < lines.length && lines[i]!.trim().startsWith('--')) i += 1;
        const cleaned = lines.slice(i).join('\n').trim();
        if (!cleaned) continue;
        try {
            await runner.exec(cleaned);
            successCount += 1;
        } catch (err) {
            const msg = String((err as Error)?.message ?? err);
            if (!/already exists|duplicate/i.test(msg)) errors.push(msg);
        }
    }
    return { successCount, errors };
}
