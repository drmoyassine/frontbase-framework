import {noteSourceDigest, noteVectorFormat, unpackNoteVector, type NoteVectorBatch, type NoteVectorItem} from '@frontbase/agent/browser-models';
import { z } from 'zod';
import { stableStringify } from '@frontbase/compiler/manifest';
import type { DbRunner } from '@frontbase/edge-infra';
import type { SecretCipher } from '../db/secret-cipher.js';

const bytes = new TextEncoder();
export const maxBatchBytes = 256 * 1024;
const maxPageRecords = 16;

// Keep arbitrary application JSON inert and bound recursion before canonicalizing.
function safeJson(value: unknown, depth = 0): boolean {
    if (depth > 32 || value === undefined) return false;
    if (typeof value === 'number') return Number.isFinite(value);
    if (!value || typeof value !== 'object') return true;
    return Object.entries(value).every(([key, field]) => key !== '__proto__' && safeJson(field, depth + 1));
}

const changeSchema = z.object({
    key: z.string().regex(/^[A-Za-z0-9_:.@/-]{1,200}$/),
    kind: z.enum(['conversation', 'memory', 'submission', 'preference', 'record']),
    op: z.string().uuid(),
    base: z.number().int().min(0).max(2_147_483_646),
    deleted: z.boolean(),
    value: z.unknown(),
}).strict().refine(entry => entry.deleted ? entry.value === null :
    safeJson(entry.value) && bytes.encode(JSON.stringify(entry.value)).length <= 128 * 1024);

const vectorBatch=z.object({
    format:z.string().min(1).max(240),
    items:z.array(z.object({
        op:z.string().uuid(),
        embedding:z.object({digest:z.string().length(64),data:z.string().length(2048)}).strict()
            .refine(e=>!!unpackNoteVector(e)).optional(),
    }).strict()).min(1).max(maxPageRecords),
}).strict().refine(b=>new Set(b.items.map(i=>i.op)).size===b.items.length);

export const offlineRequest = z.object({
    scope: z.string().regex(/^[0-9a-f]{64}$/).optional(),
    changes: z.array(changeSchema).max(16),
    noteVectors: vectorBatch.optional(),
    cursor: z.string().regex(/^(?:0|[1-9][0-9]{0,14})?$/).optional(),
}).strict().refine(input => !input.noteVectors || (!!input.scope && !input.changes.length && !input.cursor))
.refine(input => new Set(input.changes.map(change => change.op)).size === input.changes.length);

type Change = z.infer<typeof changeSchema>;
type RecordValue = Omit<Change, 'base'> & {version: number};

/** A scope hash is an opaque partition name, never an authentication credential. */
export function offlineSigner(secret: string) {
    const key = crypto.subtle.importKey('raw', bytes.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
    return async (...fields: unknown[]) => {
        const signed = await crypto.subtle.sign('HMAC', await key, bytes.encode(stableStringify(fields)));
        return Array.from(new Uint8Array(signed), n => n.toString(16).padStart(2, '0')).join('');
    };
}

/**
 * An operation, its version and its receipt commit in one SQL statement. A
 * competing connection can win a sequence number but never the same base
 * version or operation twice. Works on HTTP drivers without interactive TXs.
 * Records are inert user data. A submission here never invokes an external API.
 */
export class OfflineStore {
    constructor(
        private db: DbRunner, private cipher: SecretCipher,
        private sign: ReturnType<typeof offlineSigner>,
        private tenant: string, private scope: string,
        private readonly beforeCommit?: () => Promise<void>,
    ) {}

    /** Append an immutable server observation. Use the same validator,
     * encryption, grants and replay receipt as sync without reading a page. */
    async appendRecord(key:string,op:string,value:unknown,now:string,unlessRetired?:string) {
        const barrier=unlessRetired && await this.sign('offline-item-v1',this.scope,'record',unlessRetired);
        return this.apply(changeSchema.parse({kind:'record',key,op,base:0,deleted:false,value}),now,barrier);
    }

    private async apply(change: Change, now: string, barrier?:string) {
        const {base, ...entry} = change;
        const record = {...entry, version: base + 1};
        const {tenant, scope, db} = this;
        const item = await this.sign('offline-item-v1', scope, change.kind, change.key);
        const request = await this.sign('offline-request-v1', scope, record);
        const payload = await this.cipher.encrypt(JSON.stringify(record));
        if (!this.cipher.isEncrypted(payload)) throw Error('offline_encryption_required');

        for (let attempt = 0; attempt < 4; attempt++) {
            // Shared stores recheck both assignments after encryption and on each retry.
            if (this.beforeCommit) await this.beforeCommit();
            const inserted = await db.query(
                `INSERT INTO offline_changes
                   (tenant_slug,scope_hash,seq,op,request_hash,item_hash,item_version,encrypted_payload,created_at)
                 SELECT ?,?,(SELECT COALESCE(MAX(seq),0)+1 FROM offline_changes WHERE tenant_slug=? AND scope_hash=?),
                        ?,?,?,?,?,?
                 WHERE ?=(SELECT COALESCE(MAX(item_version),0) FROM offline_changes
                          WHERE tenant_slug=? AND scope_hash=? AND item_hash=?)
                 ${barrier?'AND NOT EXISTS (SELECT 1 FROM offline_changes WHERE tenant_slug=? AND scope_hash=? AND item_hash=?)':''}
                 ON CONFLICT DO NOTHING RETURNING seq`,
                [tenant, scope, tenant, scope, change.op, request, item, record.version, payload, now,
                    base, tenant, scope, item,...(barrier?[tenant,scope,barrier]:[])],
            );
            if (inserted.length === 1) return true;

            // Replays are successful even after subsequent edits. Reusing an
            // operation id with different content is always a conflict.
            const [state] = await db.query(
                `SELECT (SELECT request_hash FROM offline_changes WHERE tenant_slug=? AND scope_hash=? AND op=?) AS receipt,
                        (SELECT COALESCE(MAX(item_version),0) FROM offline_changes
                         WHERE tenant_slug=? AND scope_hash=? AND item_hash=?) AS current_version`,
                [tenant, scope, change.op, tenant, scope, item],
            );
            if (!state) throw Error('offline_state_unavailable');
            if (state.receipt != null) return state.receipt === request;
            if (Number(state.current_version) !== base) return false;
            if (barrier && (await db.query(
                'SELECT 1 FROM offline_changes WHERE tenant_slug=? AND scope_hash=? AND item_hash=? LIMIT 1',
                [tenant,scope,barrier])).length) return false;
        }
        throw Error('offline_concurrent_commit');
    }

    // An embedding is disposable metadata on a live, authenticated note revision.
    // No change sequence, conflict, or new readable record is created here.
    private async noteVectors(batch:NoteVectorBatch) {
        const {tenant,scope,db,cipher}=this;
        const result:NoteVectorItem[]=[];
        if(batch.format!==noteVectorFormat)return result;
        const requested=new Map(batch.items.map(item=>[item.op,item.embedding]));
        const rows=await db.query(
            `SELECT op,request_hash,encrypted_payload,encrypted_embedding FROM offline_changes old
             WHERE tenant_slug=? AND scope_hash=? AND op IN (${batch.items.map(()=>'?').join(',')})
               AND encrypted_payload IS NOT NULL AND NOT EXISTS (SELECT 1 FROM offline_changes newer
                 WHERE newer.tenant_slug=old.tenant_slug AND newer.scope_hash=old.scope_hash
                   AND newer.item_hash=old.item_hash AND newer.item_version>old.item_version)`,
            [tenant,scope,...requested.keys()]);
        for(const row of rows){
            const op=String(row.op);
            const source=String(row.encrypted_payload);
            if(!cipher.isEncrypted(source))throw Error('offline_invalid_payload');
            const record=JSON.parse(await cipher.decrypt(source)) as RecordValue;
            if(record.op!==op || await this.sign('offline-request-v1',scope,record)!==row.request_hash)
                throw Error('offline_invalid_record');
            const text=(record.value as {text?:unknown}|null)?.text;
            if(record.kind!=='memory'||record.deleted||typeof text!=='string'||!text.trim())continue;
            const digest=await noteSourceDigest(text);
            const saved=String(row.encrypted_embedding??'');
            if(cipher.isEncrypted(saved)){
                try{
                    const data=JSON.parse(await cipher.decrypt(saved));
                    if(data.scope===scope && data.op===op && data.format===noteVectorFormat &&
                        data.embedding?.digest===digest && unpackNoteVector(data.embedding)){
                        result.push({op,embedding:{digest,data:data.embedding.data}});
                        continue;
                    }
                }catch{ /* A damaged cache may be replaced from a valid source. */ }
            }
            const embedding=requested.get(op);
            if(!embedding || embedding.digest!==digest || !unpackNoteVector(embedding))continue;
            const packed=await cipher.encrypt(JSON.stringify({scope,op,format:noteVectorFormat,embedding}));
            if(!cipher.isEncrypted(packed))throw Error('offline_encryption_required');
            const updated=await db.query(
                `UPDATE offline_changes SET encrypted_embedding=?
                 WHERE tenant_slug=? AND scope_hash=? AND op=? AND encrypted_payload IS NOT NULL
                   AND COALESCE(encrypted_embedding,'')=?
                   AND NOT EXISTS (SELECT 1 FROM offline_changes newer
                     WHERE newer.tenant_slug=offline_changes.tenant_slug AND newer.scope_hash=offline_changes.scope_hash
                       AND newer.item_hash=offline_changes.item_hash AND newer.item_version>offline_changes.item_version)
                 RETURNING op`,[packed,tenant,scope,op,saved]);
            if(updated.length)result.push({op,embedding});
        }
        return result;
    }

    async sync(input: z.infer<typeof offlineRequest>, now: string,
        onReceipt?:(op:string,createdAt:number)=>void) {
        const {tenant, scope, db} = this;
        const accepted: string[] = [], conflicts: string[] = [];
        if(input.noteVectors){
            if(input.scope!==scope)throw Error('offline_scope_mismatch');
            return {scope,accepted,conflicts,records:[] as RecordValue[],cursor:'',more:false,
                noteVectorFormat,noteVectors:await this.noteVectors(input.noteVectors)};
        }
        for (const change of input.changes) {
            (await this.apply(change, now) ? accepted : conflicts).push(change.op);
        }
        if (accepted.length) {
            // Retain the small receipt, never old message bodies. A retried
            // write also completes cleanup after an interrupted response.
            await db.exec(
                `UPDATE offline_changes SET encrypted_payload=NULL,encrypted_embedding=NULL
                 WHERE tenant_slug=? AND scope_hash=? AND encrypted_payload IS NOT NULL
                   AND EXISTS (SELECT 1 FROM offline_changes newer
                       WHERE newer.tenant_slug=offline_changes.tenant_slug AND newer.scope_hash=offline_changes.scope_hash
                         AND newer.item_hash=offline_changes.item_hash AND newer.item_version>offline_changes.item_version)`,
                [tenant, scope],
            );
        }

        // Filter superseded revisions in SQL, even during cleanup or recovery.
        // Every concurrent update takes a new sequence above the delivered page.
        let cursor = Number(input.cursor || '0');
        const rows = await db.query(
            `SELECT seq,request_hash,encrypted_payload,created_at FROM offline_changes old
             WHERE tenant_slug=? AND scope_hash=? AND seq>? AND encrypted_payload IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM offline_changes newer
                   WHERE newer.tenant_slug=old.tenant_slug AND newer.scope_hash=old.scope_hash
                     AND newer.item_hash=old.item_hash AND newer.item_version>old.item_version)
             ORDER BY seq LIMIT ?`,
            [tenant, scope, cursor, maxPageRecords + 1],
        );
        const records: RecordValue[] = [];
        let pageBytes = 4096; // envelope, scope, receipts and optional storage key
        for (const row of rows) {
            if (records.length === maxPageRecords) break;
            const ciphertext = String(row.encrypted_payload);
            if (!this.cipher.isEncrypted(ciphertext)) throw Error('offline_invalid_payload');
            const plain = await this.cipher.decrypt(ciphertext);
            const size = bytes.encode(plain).length + 1;
            if (pageBytes + size > maxBatchBytes) break;
            const record = JSON.parse(plain) as RecordValue;
            if (await this.sign('offline-request-v1', scope, record) !== row.request_hash) throw Error('offline_invalid_record');
            onReceipt?.(record.op,Date.parse(String(row.created_at)));
            records.push(record);
            pageBytes += size;
            cursor = Number(row.seq);
        }
        return {scope, records, accepted, conflicts, cursor: String(cursor), more: rows.length > records.length};
    }
}
