import type { DbRunner } from '@frontbase/edge-infra';
import {
    memoryBinding, resolveMemoryAccess, type AgentMemorySession, type MemoryDestination,
    type MemoryEntry, type ResolveMemory, type KnowledgePolicy,
} from '@frontbase/agent/control-plane';
import { z } from 'zod';
import { openKnowledge } from './agent-knowledge.js';
import { episodeSession } from './agent-episodes.js';
import { createSecretCipher } from '../db/secret-cipher.js';
import { offlineRequest, offlineSigner, OfflineStore } from './offline-store.js';

const key = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,199}$/);
const fact = z.object({
    kind: z.enum(['note','preference','fact','decision','goal']),
    text: z.string().trim().min(1).max(2048),
}).strict();
const edit = z.object({
    key, value: fact.nullable(), op: z.string().uuid(),
    base: z.number().int().min(0).max(2147483646),
}).strict();
const stored = fact.extend({ author: z.string().length(64) }).strict();
const denied = new Error('Memory unavailable.');
type Snapshot = { revision: string; rows: MemoryEntry[]; summary: string };

/**
 * Server-only adapter. Pass a trusted, live resolver per invocation, never a
 * request-supplied principal, grant or partition. Bindings are not serializable.
 * Receipts and ciphertext reuse the offline log in a distinct HMAC domain.
 */
export async function createAgentMemory(db: DbRunner, secret: string) {
    if (typeof secret !== 'string' || secret.trim().length < 32) throw Error('Memory requires a server secret.');
    const sign = offlineSigner(secret);
    const cipher = await createSecretCipher(secret);

    async function open(resolve: ResolveMemory): Promise<AgentMemorySession | null> {
        const current = async () => {
            try { return await resolve(); }
            catch { return null; }
        };
        const initial = resolveMemoryAccess(await current());
        if (!initial) return null;
        const {tenant,binding} = initial;
        const scope = await sign('agent-memory-v1',initial.partition);
        const author = await sign('agent-memory-author-v1',binding);
        let closed = false;
        // One bounded snapshot per live binding. No process-wide query cache.
        let cache: Snapshot | undefined;
        function close() { closed = true; cache = undefined; }
        async function permitted(write=false, destination?: MemoryDestination) {
            if (closed) return false;
            const resolved = await current();
            const now = resolveMemoryAccess(resolved);
            if (!now || closed || now.binding !== binding) {
                close();
                return false;
            }
            // A disallowed model does not revoke an otherwise valid user session.
            if (destination && !resolveMemoryAccess(resolved,destination)) return false;
            return !write || now.writable;
        }
        if (!await permitted()) return null;
        const store = new OfflineStore(db,cipher,sign,tenant,scope,async()=>{
            if (!await permitted(true)) throw denied;
        });

        // The latest receipt changes on every edit and tombstone. Check
        // identity as well as sequence so restored partitions cannot alias.
        async function revision() {
            const [row] = await db.query(
                'SELECT seq,request_hash FROM offline_changes WHERE tenant_slug=? AND scope_hash=? ORDER BY seq DESC LIMIT 1',
                [tenant,scope]);
            return row ? String(row.seq) + '/' + String(row.request_hash) : '';
        }
        async function snapshot(keep:(row:MemoryEntry)=>boolean, destination?:MemoryDestination): Promise<Snapshot | null> {
            if (!await permitted(false,destination)) return null;
            const before = await revision();
            let result = cache;
            let complete = true;
            if (result?.revision !== before) {
                cache = undefined;
                let rows: MemoryEntry[] = [];
                let cursor = '';
                for (;;) {
                    const page = await store.sync({scope,cursor,changes:[]},new Date().toISOString());
                    for (const record of page.records) {
                        if (record.kind !== 'memory' || !key.safeParse(record.key).success) throw denied;
                        if (record.deleted) continue;
                        const value = stored.parse(record.value);
                        rows.push({key:record.key,version:record.version,kind:value.kind,text:value.text});
                        // Keep a complete small case hot. For a larger case scan
                        // every page, retaining only the last 20 eligible hits.
                        if (rows.length > 64 || !complete) {
                            complete = false;
                            rows = rows.filter(keep).slice(-20);
                        }
                    }
                    if (!page.more) break;
                    if (page.cursor === cursor || !await permitted(false,destination)) throw denied;
                    cursor = page.cursor;
                }
                rows.reverse();
                result = {revision:before,rows,summary:rows.slice(0,5).map(r=>r.text).join('\n').slice(0,1024)};
            }
            // Includes cache hits. Never expose a torn scan or stale summary.
            if (before !== await revision() || !await permitted(false,destination)) {
                cache = undefined;
                return null;
            }
            cache = complete ? result : undefined;
            return result;
        }
        async function read(keep:(row:MemoryEntry)=>boolean, destination?:MemoryDestination) {
            try { return await snapshot(keep,destination); }
            catch { cache = undefined; return null; }
        }
        return {
            close,
            ...episodeSession(db,tenant,binding,author,permitted,async task=>{
                const taskScope=await sign('agent-episode-v1',initial.partition,task);
                return {scope:taskScope,store:new OfflineStore(db,cipher,sign,tenant,taskScope,async()=>{
                    if(!await permitted(true))throw denied;
                })};
            }, {
                sign,
                store: (scope, recheck) => new OfflineStore(db,cipher,sign,tenant,scope,async()=>{
                    if (!await recheck()) throw denied;
                }),
            }),
            async get(id) {
                if (!key.safeParse(id).success) return null;
                const row = (await read(r=>r.key===id))?.rows.find(r=>r.key===id);
                return row ? {...row} : null;
            },
            async search(query) {
                if (typeof query !== 'string' || query.length>256 || !query.trim()) return [];
                const term = query.trim().toLowerCase();
                const matches = (row:MemoryEntry)=>row.text.toLowerCase().includes(term);
                return (await read(matches))?.rows.filter(matches)
                    .slice(0,20).map(row=>({...row})) ?? [];
            },
            async summary() { return (await read(()=>true))?.summary ?? ''; },
            async save(input) {
                const parsed = edit.safeParse(input);
                if (!parsed.success || !await permitted(true)) return 'denied';
                const {value,...change} = parsed.data;
                const changes = [{...change,kind:'memory',deleted:value===null,value:value && {...value,author}}];
                try {
                    const response = await store.sync(offlineRequest.parse({scope,changes}),new Date().toISOString());
                    cache = undefined;
                    if (!await permitted()) return 'denied';
                    return response.accepted.includes(change.op) ? 'accepted' : 'conflict';
                } catch (error) {
                    if (error===denied) return 'denied';
                    throw Error('Memory update unavailable.');
                }
            },
            reference(id) {
                return {
                    async read(recipient,destination,signal) {
                        signal.throwIfAborted();
                        if (!key.safeParse(id).success || !destination || memoryBinding(recipient)!==binding) return null;
                        const row = (await read(r=>r.key===id,destination))?.rows.find(r=>r.key===id);
                        signal.throwIfAborted();
                        return row && memoryBinding(recipient)===binding ? {kind:row.kind,text:row.text} : null;
                    },
                };
            },
        };
    }
    return {open, knowledge:(policy:KnowledgePolicy)=>openKnowledge(db,cipher,sign,open,policy)};
}
