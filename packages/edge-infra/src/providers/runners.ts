import {postgresPlaceholders} from './postgres-parameters.js';
/**
 * DbRunner factories (M-DB.0, Decision B1/B9) — the single seam every host uses
 * to obtain a DbRunner, regardless of backend. The console store, migrations,
 * and the public-data providers all consume these. RULE 6: one source of truth —
 * no hand-rolled drivers elsewhere.
 *
 *   sqliteRunner(url)            — :memory: / file: / libsql:// (Turso) via @libsql/client
 *   d1RunnerFromBinding(binding) — a Cloudflare D1 binding (env.DB), the CF default
 *   d1RunnerFromRest(opts)       — D1 REST API (accountId/databaseId/apiToken)
 *   supabaseRunner(opts)         — Supabase Postgres via PostgREST (CF-20)
 *
 * `exec` returns affected-rows count where the driver reports it (A-17 portable).
 */
import { createClient, type Client } from '@libsql/client';
import { supabasePostgrestClient, type SupabaseOpts } from './supabase-http.js';
export { supabasePostgrestClient } from './supabase-http.js';
export type { SupabaseOpts } from './supabase-http.js';
import type { DbRunner } from './types.js';
import type { ServiceFetch } from '../cache/types.js';
import { libsqlHttpConfig } from './libsql-http.js';

/** Operations consumed by the D1 adapter; self-contained on every host. */
export interface D1PreparedStatementBinding {
    bind(...values: unknown[]): D1PreparedStatementBinding;
    all(): Promise<{ results?: Record<string, unknown>[] }>;
    run(): Promise<{ meta?: { changes?: number | { count?: number } } }>;
}
export interface D1DatabaseBinding {
    prepare(sql: string): D1PreparedStatementBinding;
    batch?(statements:D1PreparedStatementBinding[]):Promise<unknown>;
}

/** A libsql client as a DbRunner (:memory:, file:, libsql://). */
export function sqliteRunner(url: string, authToken?: string, fetchImpl?: ServiceFetch): DbRunner & {close():void} {
    const client=createClient(libsqlHttpConfig(url,authToken,fetchImpl));
    const runner = libsqlRunner(client);
    // Native libSQL detaches its connection when starting a transaction.
    // Only ordinary persistent files can safely reopen after migration.
    if (client.protocol === 'file' && /^file:[^%?#]+$/.test(url) && !url.includes(':memory:')) {
        runner.sqliteMigrationTransaction = libsqlWriteTransaction(client);
    }
    return {...runner, close: () => client.close()};
}

/** Build a DbRunner from an existing libsql client (shared by sqliteRunner + turso). */
export function libsqlRunner(client: Client): DbRunner {
    const atomicWrite = async (statements:ReadonlyArray<{sql:string;params?:unknown[]}>) => {
        await client.batch(statements.map(s=>({sql:s.sql,args:(s.params??[]) as never[]})), 'write');
    };
    if (client.protocol !== 'http') return {...libsqlStatements(client),atomicWrite};
    return {
        ...libsqlStatements(client),atomicWrite,
        dialect: 'sqlite',
        transaction: libsqlWriteTransaction(client),
    };
}

function libsqlWriteTransaction(client: Client): NonNullable<DbRunner['transaction']> {
    return async work => {
        // Acquire write intent before discovering which versions are pending.
        const transaction = await client.transaction('write').catch(async (error: unknown) => {
            // A failed native BEGIN keeps the contending connection attached.
            // Reopen it before migrateUp retries, or even an empty commit can
            // remain busy after the other installer has finished.
            if (client.protocol === 'file' && !client.closed && (error as { code?: string })?.code === 'SQLITE_BUSY') {
                await client.reconnect();
            }
            throw error;
        });
        try {
            const value = await work({
                ...libsqlStatements(transaction), dialect: 'sqlite',
                // Already inside the write-locked transaction: one batch,
                // without opening a nested transaction or releasing its lock.
                atomicWrite: async statements => {
                    await transaction.batch(statements.map(s => ({sql:s.sql,args:(s.params??[]) as never[]})));
                },
            });
            await transaction.commit();
            return value;
        } catch (error) {
            await transaction.rollback().catch(() => {});
            throw error;
        } finally {
            transaction.close();
        }
    };
}

function libsqlStatements(client: Pick<Client, 'execute'>): DbRunner {
    return {
        async query(sql, params = []) {
            const res = await client.execute({ sql, args: params as never[] });
            return res.rows as Record<string, unknown>[];
        },
        async exec(sql, params = []) {
            const res = await client.execute({ sql, args: params as never[] });
            return res.rowsAffected ?? 0;
        },
    };
}

/** A Cloudflare D1 binding (env.DB) as a DbRunner — the CF default (B2/B3). */
export function d1RunnerFromBinding(binding: D1DatabaseBinding): DbRunner {
    return {
        ...(binding.batch?{atomicWrite:async(statements:ReadonlyArray<{sql:string;params?:unknown[]}>)=>{await binding.batch!(statements.map(s=>{const statement=binding.prepare(s.sql);return s.params?.length?statement.bind(...s.params):statement;}));}}:{}),
        async query(sql, params = []) {
            const ps = binding.prepare(sql);
            const stmt = params.length ? ps.bind(...params) : ps;
            const { results } = await stmt.all();
            return (results ?? []) as Record<string, unknown>[];
        },
        async exec(sql, params = []) {
            const ps = binding.prepare(sql);
            const stmt = params.length ? ps.bind(...params) : ps;
            const res = await stmt.run();
            // The CF runtime returns meta.changes as a NUMBER; some @cloudflare
            // /workers-types versions type it as { count }. Handle both so the
            // affected-row count is correct at runtime (the old `.changes.count`
            // silently returned 0 against the real number-shaped runtime).
            const changes = res.meta?.changes as number | { count?: number } | undefined;
            return (typeof changes === 'number' ? changes : changes?.count) ?? 0;
        },
    };
}

export interface D1RestOpts { accountId: string; databaseId: string; apiToken: string; fetchImpl?: ServiceFetch; }

/** D1 over the REST API (when no binding is available, e.g. from a non-Worker host). */
export function d1RunnerFromRest(opts: D1RestOpts): DbRunner {
    const url = `https://api.cloudflare.com/client/v4/accounts/${opts.accountId}/d1/database/${opts.databaseId}/query`;
    const headers = { authorization: `Bearer ${opts.apiToken}`, 'content-type': 'application/json' };
    const transport = opts.fetchImpl ?? globalThis.fetch;
    return {
        async atomicWrite(statements) {
            if (!statements.length) return;
            const res = await transport(url, {
                method: 'POST', headers, body: JSON.stringify({batch: statements}),
            });
            const reply = await res.json() as {success?:boolean; result?: {success?:boolean}[]};
            if (!res.ok || reply.success !== true || !Array.isArray(reply.result) ||
                reply.result.length !== statements.length || reply.result.some(row => row?.success !== true))
                throw new Error('d1_batch_unconfirmed');
        },
        async query(sql, params = []) {
            const res = await transport(url, { method: 'POST', headers, body: JSON.stringify({ sql, params }) });
            const json = await res.json() as { success: boolean; result?: Array<{ results: Record<string, unknown>[] }> };
            if (!json.success) throw new Error('d1_query_failed');
            return json.result?.[0]?.results ?? [];
        },
        async exec(sql, params = []) {
            const res = await transport(url, { method: 'POST', headers, body: JSON.stringify({ sql, params }) });
            const json = await res.json() as { success: boolean; result?: Array<{ meta?: { changes?: unknown } }> };
            if (!json.success) throw new Error('d1_exec_failed');
            const changes = json.result?.[0]?.meta?.changes;
            const count = typeof changes === 'number' ? changes
                : changes && typeof changes === 'object' && 'count' in changes ? changes.count : undefined;
            // Keep the DbRunner's unreported-count contract; absence is not CAS evidence.
            if (count === undefined) {
                if (changes !== undefined && changes !== null) throw new Error('d1_invalid_change_count');
                return 0;
            }
            if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) throw new Error('d1_invalid_change_count');
            return count;
        },
    };
}

/** Supabase Postgres connection options (CF-20). */

/**
 * Supabase Postgres via PostgREST (CF-20) — edge-safe HTTP adapter.
 *
 * Uses the Supabase PostgREST client to execute queries over HTTP.
 * For raw SQL execution, requires a PostgreSQL function in the database:
 *
 *   ```sql
 *   CREATE OR REPLACE FUNCTION execute_sql(query_sql text, query_params jsonb = '[]'::jsonb)
 *   RETURNS TABLE(result jsonb)
 *   LANGUAGE plpgsql
 *   SECURITY DEFINER
 *   AS $$
 *   DECLARE
 *     result_jsonb jsonb;
 *   BEGIN
 *     -- Execute the dynamic SQL with parameters
 *     EXECUTE format('%s', query_sql)
 *     USING SELECT jsonb_array_elements(query_params)::text AS param
 *     INTO result_jsonb;
 *     RETURN QUERY SELECT result_jsonb AS result;
 *   END;
 *   $$;
 *
 *   -- For simpler SELECT queries that return rows:
 *   CREATE OR REPLACE FUNCTION execute_query(query_sql text, query_params jsonb = '[]'::jsonb)
 *   RETURNS TABLE(result jsonb)
 *   LANGUAGE plpgsql
 *   SECURITY DEFINER
 *   AS $$
 *   DECLARE
 *     rows_jsonb jsonb;
 *   BEGIN
 *     -- Execute and return rows as JSON
 *     EXECUTE format('%s', query_sql)
 *     USING SELECT jsonb_array_elements(query_params)::text AS param
 *     INTO rows_jsonb;
 *     RETURN QUERY SELECT rows_jsonb AS result;
 *   END;
 *   $$;
 *   ```
 *
 * Alternatively, use table-specific CRUD via the PostgREST client directly
 * (`.from()`, `.select()`, etc.) for typed operations.
 */
/**
 * execute_query / execute_sql are declared `RETURNS TABLE(result jsonb)`, so a
 * PostgREST rpc() returns an ARRAY of rows: `[{ result: <jsonb> }, ...]` (NOT a
 * bare `{result}`). PostgREST decodes the jsonb column into a parsed JS value, so
 * `.result` is already an object/array/number (defensive JSON.parse if a string).
 * Returns null when the column is absent or the aggregate was empty.
 */
export function extractRpcResult(data: unknown): unknown {
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
    const val = row?.result;
    if (val === undefined || val === null) return null;
    if (typeof val === 'string') {
        try { return JSON.parse(val); } catch { return val; }
    }
    return val;
}

/**
 * Inline `$1, $2, …` placeholders as properly-escaped SQL literals.
 *
 * Why: execute_query / exec_sql CONCATENATE the query string (`EXECUTE 'SELECT
 * json_agg(t) FROM (' || query || ') t'`) and never bind `$N` parameters, so any
 * parameterized SQL (the framework's postgres introspection — `WHERE table_name=$1`,
 * filtered data queries, FK lookups) hits an unresolved placeholder and throws.
 * Unlike a real prepared statement, the values must be embedded.
 *
 * Safety: every value here is a VALUE (a table/column name used in a WHERE clause,
 * already validated against the live schema via validateIdentifier, or a filter
 * literal) — never a raw identifier spliced into the SQL skeleton. Strings are
 * single-quote-escaped (doubling `'` → `''`), the standard PG literal escape;
 * numbers/booleans pass unquoted; null → NULL. Exported for unit testing.
 */
export function inlinePgParams(sql: string, params: unknown[]): string {
    if(!params.length)return sql;
    return postgresPlaceholders(sql,(index,placeholder)=>{
        if(index<1||index>params.length)return placeholder;
        const value=params[index-1];
        if(value===undefined||value===null)return 'NULL';
        if(typeof value==='boolean')return value?'TRUE':'FALSE';
        if(typeof value==='number'&&Number.isFinite(value))return String(value);
        return "'"+String(value).replace(/'/g,"''")+"'";
    });
}

/** One shared HTTP client setup for the existing runner and typed domain RPC adapters. */

export function supabaseRunner(opts: SupabaseOpts): DbRunner {
    for(const name of [opts.queryFunction,opts.execFunction,opts.migrationFunction])if(name!==undefined&&!/^[a-z_][a-z0-9_]{0,62}$/.test(name))throw Error('invalid_state_rpc');
    const client = supabasePostgrestClient(opts);
    return {
        dialect:'postgres',
        ...(opts.migrationFunction?{atomicWrite:async(statements:ReadonlyArray<{sql:string;params?:unknown[]}>)=>{
            const body=statements.map(s=>inlinePgParams(s.sql,s.params??[]).replace(/;\s*$/,'')+';').join('\n');
            let delimiter='$frontbase_atomic$';while(body.includes(delimiter))delimiter=delimiter.slice(0,-1)+'x$';
            const{error}=await client.rpc(opts.execFunction??'execute_sql',{query_sql:'DO '+delimiter+' BEGIN\n'+body+'\nEND; '+delimiter,query_params:[] as never});
            if(error)throw Error('state_atomic_write_failed');
        }}:{}),
        ...(opts.migrationFunction?{applyMigrations:async(plan:ReadonlyArray<{version:number;name:string;statements:readonly string[]}>,appliedAt:string)=>{const{data,error}=await client.rpc(opts.migrationFunction!,{migration_plan:plan,applied_at:appliedAt});if(error)throw Error('state_migration_failed');if(!Array.isArray(data)||data.some(row=>!Number.isSafeInteger(row.version)))throw Error('state_migration_failed');return data.map(row=>row.version as number);}}:{}),
        async query(sql, params = []) {
            // For SELECT queries, use RPC to call execute_query if available
            // Otherwise, fall back to direct execution via the client
            try {
                const { data, error } = await client.rpc(opts.queryFunction??'execute_query', {
                    query_sql: inlinePgParams(sql, params as unknown[]),
                    query_params: [] as never,
                });

                if(error?.code==='PGRST202') throw new Error('[Supabase] SQL query RPC is unavailable. Verify its configured schema, function name and server-role permissions; see docs/guides/supabase-setup.md.');
                if (error) throw new Error(`[Supabase] query failed: ${error.message}`);

                // execute_query is RETURNS TABLE(result jsonb) → PostgREST gives
                // [{result: <rows>}] where <rows> is the json_agg array (already parsed).
                // Installation RPCs emit one wrapped row per result, so the SQL
                // can be SELECT or a write with RETURNING. Preserve legacy
                // custom functions that aggregate rows into one result array.
                if(opts.queryFunction && Array.isArray(data)) return data.flatMap(entry=>{
                    const value=extractRpcResult([entry]);
                    return Array.isArray(value)?value:value && typeof value==='object'?[value as Record<string,unknown>]:[];
                });
                const rows = extractRpcResult(data);
                return Array.isArray(rows) ? rows as Record<string, unknown>[] : [];
            } catch (e) {
                throw e;
            }
        },

        async exec(sql, params = []) {
            // For INSERT/UPDATE/DELETE, use execute_sql to get affected rows
            try {
                const { data, error } = await client.rpc(opts.execFunction??'execute_sql', {
                    query_sql: inlinePgParams(sql, params as unknown[]),
                    query_params: [] as never,
                });

                if(error?.code==='PGRST202') throw new Error('[Supabase] SQL execution RPC is unavailable. Verify its configured schema, function name and server-role permissions; see docs/guides/supabase-setup.md.');
                if (error) throw new Error(`[Supabase] exec failed: ${error.message}`);

                // execute_sql is RETURNS TABLE(result jsonb) → [{result: <jsonb>}];
                // value is a rowCount number or {rowCount} object (already parsed).
                const parsed = data && !Array.isArray(data) && typeof data === 'object' && 'rowCount' in data
                    ? data : extractRpcResult(data);
                if (typeof parsed === 'number') return parsed;
                if (parsed && typeof parsed === 'object' && 'rowCount' in (parsed as Record<string, unknown>)) {
                    return (parsed as { rowCount: number }).rowCount;
                }
                return 0;
            } catch (e) {
                throw e;
            }
        },
    };
}
