import type { DbRunner } from '@frontbase/edge-infra';
import { validateIdentifier, type ColumnInfo } from './columns.js';

export async function listTables(runner: DbRunner, dialect: 'sqlite' | 'postgres'): Promise<string[]> {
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
