import { Client, type ClientBase } from 'pg';
import type { DbRunner } from './types.js';

export interface PostgresStateOptions {
    /** Hyperdrive's connectionString, or a direct PostgreSQL URL on Node. */
    connectionString: string;
    /** Kept deliberately small for edge isolates; Hyperdrive owns global pooling. */
    maxConnections?: number;
    /** Cloudflare tears down invocation-owned Hyperdrive sockets at request end. */
    hyperdrive?: boolean;
    /** Dedicated application schema. Must be a plain PostgreSQL identifier. */
    schema?: string;
}

/**
 * Convert Frontbase's portable qmark parameters to PostgreSQL's numbered form.
 * Question marks inside strings, quoted identifiers, dollar-quoted bodies, and
 * SQL comments remain literal.
 */
export {postgresPlaceholders} from './postgres-parameters.js';
import {postgresPlaceholders} from './postgres-parameters.js';

function clientRunner(client: Pick<ClientBase, 'query'>): DbRunner {
    return {
        dialect: 'postgres',
        async query(sql, params = []) {
            const result = await client.query(postgresPlaceholders(sql), params);
            return result.rows as Record<string, unknown>[];
        },
        async exec(sql, params = []) {
            const result = await client.query(postgresPlaceholders(sql), params);
            return result.rowCount ?? 0;
        },
    };
}

/** Application-state runner for PostgreSQL/Supabase, including atomic migrations. */
export function postgresStateRunner(options: PostgresStateOptions): DbRunner {
    if (options.schema && !/^[a-z_][a-z0-9_]*$/.test(options.schema)) {
        throw new Error('invalid_postgres_state_schema');
    }
    // Hyperdrive owns global pooling. A Worker-local Pool adds another queue
    // and can time out while a shared isolate serves another request. Follow
    // Cloudflare's pg pattern instead: connect a short-lived Client per query
    // or transaction and let Hyperdrive retain the expensive origin sockets.
    let schemaReady = !options.schema;
    async function withClient<T>(work: (client: ClientBase) => Promise<T>): Promise<T> {
        const client = new Client({ connectionString: options.connectionString });
        try {
            await client.connect();
            if (options.schema) {
                if (!schemaReady) {
                    await client.query(`CREATE SCHEMA IF NOT EXISTS "${options.schema}"`);
                    schemaReady = true;
                }
            }
            return await work(client);
        } finally {
            // Start teardown even on failure. Hyperdrive can finish the SQL but
            // never signal socket close before the invocation ends (Worker 1101).
            // All query, COMMIT and ROLLBACK calls above are still awaited.
            const closing = client.end().catch(() => undefined);
            if (!options.hyperdrive) await closing;
        }
    }
    // A pool may return the connection between statements. Scope the search
    // path to the same transaction as the work, including single statements.
    async function transaction<T>(work: (tx: DbRunner) => Promise<T>): Promise<T> {
        return withClient(async (client) => {
            await client.query('BEGIN');
            try {
                if (options.schema) {
                    await client.query('SELECT set_config($1, $2, true)', ['search_path', options.schema]);
                }
                const result = await work(clientRunner(client));
                await client.query('COMMIT');
                return result;
            } catch (error) {
                await client.query('ROLLBACK').catch(() => undefined);
                throw error;
            }
        });
    }
    function run<T>(work: (tx: DbRunner) => Promise<T>) {
        return options.schema ? transaction(work) : withClient(client => work(clientRunner(client)));
    }
    const runner: DbRunner = {
        dialect: 'postgres',
        query: (sql, params) => run(tx => tx.query(sql, params)),
        exec: (sql, params) => run(tx => tx.exec(sql, params)),
        transaction,
    };
    runner.atomicWrite=async statements=>{await runner.transaction!(async transaction=>{for(const statement of statements)await transaction.exec(statement.sql,statement.params);});};
    return runner;
}
