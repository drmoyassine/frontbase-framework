/**
 * CF-22 Work A — tenant-scoped store for the /api/sync DB-Synchronizer surface.
 * Handles datasources, datasource_views, user-defined relationships, table sessions,
 * and encrypted credential management using SecretCipher.
 *
 * RULE 2: Every query filters strictly by tenant_slug.
 */
import {viewReads} from './saved-view-read-scope.js';
import type { DbRunner } from '@frontbase/edge-infra';
import { detailBindingColumnsSchema } from '@frontbase/edge-core';
import type { SecretCipher } from '../db/secret-cipher.js';

export interface DatasourceRecord {
    id: string;
    name: string;
    kind: string;
    config: Record<string, unknown>;
    created_at: string;
    updated_at: string;
}

export interface DatasourceViewRecord {
    id: string;
    datasource_id: string;
    name: string;
    target_table: string;
    source_schema?: string | null;
    default_sort?: {column:string;direction:'asc'|'desc'} | null;
    visible_columns: string[] | null;
    column_order: string[] | null;
    binding_columns?: string[] | null;
    pinned_columns: string[] | null;
    filters: unknown[] | null;
    field_mappings: Record<string, unknown> | null;
    webhooks: unknown[] | null;
    linked_views: Record<string, unknown> | null;
    description: string | null;
    created_at: string;
    updated_at: string;
}

export class SyncStore {
    constructor(
        private runner: DbRunner,
        private tenant: string,
        private secretCipher: SecretCipher,
    ) {}

    async encryptSecret(value: string): Promise<string> {
        const encrypted = await this.secretCipher.encrypt(value);
        if (!this.secretCipher.isEncrypted(encrypted)) {
            throw new Error('secret_cipher_unavailable');
        }
        return encrypted;
    }

    async decryptSecret(value: string): Promise<string> {
        if (!this.secretCipher.isEncrypted(value)) {
            throw new Error('secret_not_encrypted');
        }
        return this.secretCipher.decrypt(value);
    }

    // --- Datasource Operations ---

    async listDatasources(): Promise<DatasourceRecord[]> {
        const rows = await this.runner.query(
            'SELECT id, name, kind, config, created_at, updated_at FROM datasources WHERE tenant_slug = ? ORDER BY created_at ASC',
            [this.tenant],
        );
        const result: DatasourceRecord[] = [];
        for (const row of rows) {
            const configObj = await this.decryptConfig(String(row.config ?? '{}'));
            result.push({
                id: String(row.id),
                name: String(row.name),
                kind: String(row.kind),
                config: configObj,
                created_at: String(row.created_at),
                updated_at: String(row.updated_at),
            });
        }
        return result;
    }

    async getDatasource(id: string, request?:Request): Promise<DatasourceRecord | null> {
        const rows = await this.runner.query(
            'SELECT id, name, kind, config, created_at, updated_at FROM datasources WHERE tenant_slug = ? AND id = ?',
            [this.tenant, id],
        );
        const row = rows[0];
        if (!row) return null;
        const ciphertext=String(row.config ?? '{}');
        const configObj = await this.decryptConfig(ciphertext);
        const record = {
            id: String(row.id),
            name: String(row.name),
            kind: String(row.kind),
            config: configObj,
            created_at: String(row.created_at),
            updated_at: String(row.updated_at),
        };
        const scope=viewReads(request,this.runner,this.tenant,id);
        if(scope)scope.source={ciphertext,record:structuredClone(record)};
        return record;
    }

    async createDatasource(
        input: { name: string; kind: string; config?: Record<string, unknown> },
        id: string,
        now: string,
    ): Promise<DatasourceRecord> {
        const rawConfig = input.config ?? {};
        const encrypted = await this.secretCipher.encrypt(JSON.stringify(rawConfig));
        if (!this.secretCipher.isEncrypted(encrypted)) {
            throw new Error('secret_cipher_unavailable');
        }
        await this.runner.exec(
            'INSERT INTO datasources (id, tenant_slug, name, kind, config, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
            [id, this.tenant, input.name, input.kind, encrypted, now, now],
        );
        return {
            id,
            name: input.name,
            kind: input.kind,
            config: rawConfig,
            created_at: now,
            updated_at: now,
        };
    }

    async updateDatasource(
        id: string,
        patch: { name?: string; kind?: string; config?: Record<string, unknown> },
        now: string,
    ): Promise<DatasourceRecord | null> {
        const existing = await this.getDatasource(id);
        if (!existing) return null;
        const name = patch.name ?? existing.name;
        const kind = patch.kind ?? existing.kind;
        const newConfig = patch.config !== undefined ? patch.config : existing.config;
        const encrypted = await this.secretCipher.encrypt(JSON.stringify(newConfig));
        if (!this.secretCipher.isEncrypted(encrypted)) {
            throw new Error('secret_cipher_unavailable');
        }

        await this.runner.exec(
            'UPDATE datasources SET name = ?, kind = ?, config = ?, updated_at = ? WHERE tenant_slug = ? AND id = ?',
            [name, kind, encrypted, now, this.tenant, id],
        );
        return {
            id,
            name,
            kind,
            config: newConfig,
            created_at: existing.created_at,
            updated_at: now,
        };
    }

    async deleteDatasource(id: string): Promise<boolean> {
        await this.runner.exec(
            'DELETE FROM datasources WHERE tenant_slug = ? AND id = ?',
            [this.tenant, id],
        );
        return true;
    }

    // --- Datasource View Operations ---

    async listViews(datasourceId: string): Promise<DatasourceViewRecord[]> {
        const rows = await this.runner.query(
            'SELECT id, datasource_id, name, target_table, visible_columns, column_order, pinned_columns, filters, field_mappings, webhooks, linked_views, description, default_sort, source_schema, created_at, updated_at, binding_columns FROM datasource_views WHERE tenant_slug = ? AND datasource_id = ? ORDER BY created_at ASC',
            [this.tenant, datasourceId],
        );
        return rows.map((r) => this.mapViewRow(r));
    }

    async getViewScopes(ids:readonly string[],request?:Request) {
        if(!ids.length||ids.length>3)throw Error('invalid_detail_views');
        const rows=await this.runner.query(
            `SELECT id,datasource_id,target_table,source_schema,filters,binding_columns FROM datasource_views WHERE tenant_slug=? AND id IN (${ids.map(()=>'?').join(',')})`,
            [this.tenant,...ids],
        );
        const scope=viewReads(request,this.runner,this.tenant);
        return rows.map(row=>{
            const filters=row.filters==null?null:JSON.parse(String(row.filters));
            if(scope&&scope.sourceId===row.datasource_id&&scope.filters.size<3){
                scope.filters.set(String(row.id),{raw:row.filters,parsed:structuredClone(filters)});
            }
            return {id:String(row.id),datasource_id:String(row.datasource_id),target_table:String(row.target_table),
                source_schema:row.source_schema==null?null:String(row.source_schema),
                binding_columns:row.binding_columns==null?null:detailBindingColumnsSchema.parse(JSON.parse(String(row.binding_columns))),
                filters:row.filters==null?[]:filters as unknown};
        });
    }

    /** A scope is a parsing optimization, never authorization. Read the current
     * pair in one statement even on a hit. Timestamps may collide on rotation. */
    async publishedViewPair(request:Request,id:string,viewId:string){
        const scope=viewReads(request,this.runner,this.tenant,id);
        if(!scope?.source)return;
        const [row]=await this.runner.query(
            `SELECT d.kind,d.config,v.id,v.datasource_id,v.target_table,v.source_schema,v.binding_columns,
                    v.filters,v.visible_columns,v.default_sort
             FROM datasources d LEFT JOIN datasource_views v
               ON v.tenant_slug=d.tenant_slug AND v.datasource_id=d.id AND v.id=?
             WHERE d.tenant_slug=? AND d.id=?`,[viewId,this.tenant,id]);
        if(!row)return {ds:null,view:null};
        const {record,ciphertext}=scope.source;
        const config=row.config===ciphertext&&row.kind===record.kind
            ?structuredClone(record.config):await this.decryptConfig(String(row.config??'{}'));
        const ds={...record,kind:String(row.kind),config};
        const previous=scope.filters.get(viewId);
        const view=row.id==null?null:this.executionView(row,previous);
        return {ds,view};
    }

    async getView(id: string): Promise<DatasourceViewRecord | null> {
        const rows = await this.runner.query(
            'SELECT id, datasource_id, name, target_table, visible_columns, column_order, pinned_columns, filters, field_mappings, webhooks, linked_views, description, default_sort, source_schema, created_at, updated_at, binding_columns FROM datasource_views WHERE tenant_slug = ? AND id = ?',
            [this.tenant, id],
        );
        const row = rows[0];
        return row ? this.mapViewRow(row) : null;
    }

    async createView(
        input: {
            datasource_id: string;
            name: string;
            target_table: string;
            source_schema?: string | null;
            default_sort?: {column:string;direction:'asc'|'desc'} | null;
            visible_columns?: string[] | null;
            column_order?: string[] | null;
            pinned_columns?: string[] | null;
            filters?: unknown[] | null;
            field_mappings?: Record<string, unknown> | null;
            webhooks?: unknown[] | null;
            linked_views?: Record<string, unknown> | null;
            description?: string | null;
        },
        id: string,
        now: string,
    ): Promise<DatasourceViewRecord> {
        await this.runner.exec(
            `INSERT INTO datasource_views (id, tenant_slug, datasource_id, name, target_table, visible_columns, column_order, pinned_columns, filters, field_mappings, webhooks, linked_views, description, default_sort, source_schema, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [
                id,
                this.tenant,
                input.datasource_id,
                input.name,
                input.target_table,
                input.visible_columns ? JSON.stringify(input.visible_columns) : null,
                input.column_order ? JSON.stringify(input.column_order) : null,
                input.pinned_columns ? JSON.stringify(input.pinned_columns) : null,
                input.filters ? JSON.stringify(input.filters) : null,
                input.field_mappings ? JSON.stringify(input.field_mappings) : null,
                input.webhooks ? JSON.stringify(input.webhooks) : null,
                input.linked_views ? JSON.stringify(input.linked_views) : null,
                input.description ?? null,
                input.default_sort ? JSON.stringify(input.default_sort) : null,
                input.source_schema ?? null,
                now,
                now,
            ],
        );
        return {
            id,
            datasource_id: input.datasource_id,
            name: input.name,
            target_table: input.target_table,
            source_schema: input.source_schema ?? null,
            visible_columns: input.visible_columns ?? null,
            column_order: input.column_order ?? null,
            pinned_columns: input.pinned_columns ?? null,
            filters: input.filters ?? null,
            field_mappings: input.field_mappings ?? null,
            webhooks: input.webhooks ?? null,
            linked_views: input.linked_views ?? null,
            description: input.description ?? null,
            default_sort: input.default_sort ?? null,
            created_at: now,
            updated_at: now,
        };
    }

    async updateView(
        id: string,
        patch: Partial<DatasourceViewRecord>,
        now: string,
        expectedUpdatedAt?:string,
    ): Promise<DatasourceViewRecord | null> {
        const existing = await this.getView(id);
        if (!existing || expectedUpdatedAt!==undefined&&existing.updated_at!==expectedUpdatedAt) return null;
        const revision=Date.parse(now)<=Date.parse(existing.updated_at)?new Date(Date.parse(existing.updated_at)+1).toISOString():now;

        const merged: DatasourceViewRecord = {
            id,
            datasource_id: patch.datasource_id ?? existing.datasource_id,
            name: patch.name ?? existing.name,
            target_table: patch.target_table ?? existing.target_table,
            source_schema: patch.source_schema !== undefined ? patch.source_schema : existing.source_schema,
            visible_columns: patch.visible_columns !== undefined ? patch.visible_columns : existing.visible_columns,
            column_order: patch.column_order !== undefined ? patch.column_order : existing.column_order,
            binding_columns: patch.binding_columns !== undefined ? patch.binding_columns : existing.binding_columns,
            pinned_columns: patch.pinned_columns !== undefined ? patch.pinned_columns : existing.pinned_columns,
            filters: patch.filters !== undefined ? patch.filters : existing.filters,
            field_mappings: patch.field_mappings !== undefined ? patch.field_mappings : existing.field_mappings,
            webhooks: patch.webhooks !== undefined ? patch.webhooks : existing.webhooks,
            linked_views: patch.linked_views !== undefined ? patch.linked_views : existing.linked_views,
            description: patch.description !== undefined ? patch.description : existing.description,
            default_sort: patch.default_sort !== undefined ? patch.default_sort : existing.default_sort,
            created_at: existing.created_at,
            updated_at: revision,
        };

        const sql=`UPDATE datasource_views SET name = ?, target_table = ?, visible_columns = ?, column_order = ?, pinned_columns = ?, filters = ?, field_mappings = ?, webhooks = ?, linked_views = ?, description = ?, default_sort = ?, source_schema = ?, binding_columns = ?, updated_at = ? WHERE tenant_slug = ? AND id = ?`;
        const params=[
                merged.name,
                merged.target_table,
                merged.visible_columns ? JSON.stringify(merged.visible_columns) : null,
                merged.column_order ? JSON.stringify(merged.column_order) : null,
                merged.pinned_columns ? JSON.stringify(merged.pinned_columns) : null,
                merged.filters ? JSON.stringify(merged.filters) : null,
                merged.field_mappings ? JSON.stringify(merged.field_mappings) : null,
                merged.webhooks ? JSON.stringify(merged.webhooks) : null,
                merged.linked_views ? JSON.stringify(merged.linked_views) : null,
                merged.description ?? null,
                merged.default_sort ? JSON.stringify(merged.default_sort) : null,
                merged.source_schema ?? null,
                merged.binding_columns != null ? JSON.stringify(detailBindingColumnsSchema.parse(merged.binding_columns)) : null,
                revision,
                this.tenant,
                id,
            ];
        if(expectedUpdatedAt!==undefined){
            const changed=await this.runner.query(sql+' AND updated_at = ? RETURNING id',[...params,expectedUpdatedAt]);if(!changed.length)return null;
        }else await this.runner.exec(sql,params);
        return merged;
    }

    async deleteView(id: string): Promise<boolean> {
        await this.runner.exec(
            'DELETE FROM datasource_views WHERE tenant_slug = ? AND id = ?',
            [this.tenant, id],
        );
        return true;
    }

    // --- Private Helpers ---

    private async decryptConfig(raw: string): Promise<Record<string, unknown>> {
        if (!raw) return {};
        if (!this.secretCipher.isEncrypted(raw)) {
            throw new Error('secret_not_encrypted');
        }
        const decrypted = await this.secretCipher.decrypt(raw);
        const parsed = JSON.parse(decrypted) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('invalid_encrypted_datasource_config');
        }
        return parsed as Record<string, unknown>;
    }

    private executionView(row:Record<string,unknown>,previous?:{raw:unknown;parsed:unknown[]|null}){
        return {
            id: String(row.id),
            datasource_id: String(row.datasource_id),
            target_table: String(row.target_table),
            source_schema: row.source_schema == null ? null : String(row.source_schema),
            visible_columns: this.safeParseJson<string[]>(row.visible_columns),
            binding_columns: row.binding_columns==null?null:detailBindingColumnsSchema.parse(JSON.parse(String(row.binding_columns))),
            filters: previous&&previous.raw===row.filters?structuredClone(previous.parsed):this.safeParseJson<unknown[]>(row.filters),
            default_sort: this.safeParseJson<{column:string;direction:'asc'|'desc'}>(row.default_sort),
        };
    }

    private mapViewRow(row: Record<string, unknown>): DatasourceViewRecord {
        return {
            ...this.executionView(row),
            name: String(row.name),
            column_order: this.safeParseJson<string[]>(row.column_order),
            pinned_columns: this.safeParseJson<string[]>(row.pinned_columns),
            field_mappings: this.safeParseJson<Record<string, unknown>>(row.field_mappings),
            webhooks: this.safeParseJson<unknown[]>(row.webhooks),
            linked_views: this.safeParseJson<Record<string, unknown>>(row.linked_views),
            description: row.description ? String(row.description) : null,
            created_at: String(row.created_at),
            updated_at: String(row.updated_at),
        };
    }

    private safeParseJson<T>(val: unknown): T | null {
        if (!val || typeof val !== 'string') return null;
        try {
            return JSON.parse(val) as T;
        } catch {
            return null;
        }
    }
}
