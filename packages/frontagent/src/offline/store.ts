import type { PGliteWorker } from '@electric-sql/pglite/worker';

const kinds = ['conversation','memory','submission','preference','record'] as const;
export type OfflineKind = typeof kinds[number];
export type SyncRecord = { kind: OfflineKind; key:string; value:unknown; version:number; deleted:boolean; op:string };
export type Change = Omit<SyncRecord,'version'> & {base:number};
export interface Page {
    scope:string; storageKey?:string; records:SyncRecord[]; accepted:string[]; conflicts:string[]; cursor?:string; more?:boolean;
}
export interface LocalEntry<T> {key:string; value:T}
type Row = {kind:OfflineKind; id:string; payload:string; op:string; version:number; deleted:boolean};
export type Codec = {seal:(context:string, value:unknown)=>Promise<string>; unseal:(context:string, value:string)=>Promise<unknown>};
type Exchange = (changes:Change[], cursor:string)=>Promise<Page>;
const size = (s:string) => new TextEncoder().encode(s).length;
function safeJson(value:unknown,depth=0):boolean {
    if(depth>32 || value===undefined)return false;
    if(!value||typeof value!=='object')return true;
    return Object.entries(value).every(([key,v])=>key!=='__proto__'&&safeJson(v,depth+1));
}
const keyPattern=/^[a-zA-Z0-9_:.@/-]{1,200}$/;
const channel = (kind:string,id:string) => JSON.stringify([kind,id]);

/** One physical database per verified principal and surface. No cross-identity SQL or server credentials. */
export const tables = `
CREATE TABLE IF NOT EXISTS device_items (
    id text PRIMARY KEY, payload text NOT NULL
);
CREATE TABLE IF NOT EXISTS replicated (
    kind text NOT NULL,id text NOT NULL,payload text NOT NULL,
    op text NOT NULL,version integer NOT NULL,deleted boolean NOT NULL,dirty boolean NOT NULL,
    PRIMARY KEY(kind,id)
);
CREATE TABLE IF NOT EXISTS sending (
    kind text NOT NULL,id text NOT NULL,payload text NOT NULL,
    op text NOT NULL,version integer NOT NULL,deleted boolean NOT NULL,
    PRIMARY KEY(kind,id)
);
CREATE TABLE IF NOT EXISTS checkpoints (id integer PRIMARY KEY, position text NOT NULL);
CREATE TABLE IF NOT EXISTS conflicts (
    kind text NOT NULL,id text NOT NULL,payload text NOT NULL,
    op text PRIMARY KEY,version integer NOT NULL,deleted boolean NOT NULL
);
CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS embeddings (
    digest text PRIMARY KEY, category text NOT NULL, embedding vector(384) NOT NULL, touched timestamptz DEFAULT now()
);`;

export class OfflineStore {
    verified = false;
    private active = true;
    private syncTimer?: ReturnType<typeof setTimeout>;
    private running?: Promise<void>;
    private guard() {
        if (!this.active) throw Error('Offline data is locked.');
    }
    constructor(readonly scope:string, private db:PGliteWorker, private codec:Codec,
        private exchange: Exchange, private track:(s:OfflineStore)=>void = ()=>{}) {}
    close() {
        this.active=false; this.verified=false;
        clearTimeout(this.syncTimer);
        void this.db.close().catch(()=>{});
    }
    async getLocal<T>(key:string):Promise<T|undefined> {
        this.guard();
        const row = (await this.db.query<{payload:string}>('SELECT payload FROM device_items WHERE id=$1',[key])).rows[0];
        if (row) return await this.codec.unseal(channel('local',key), row.payload) as T;
    }
    async putLocal(key:string, value:unknown) {
        this.guard();
        const encoded = await this.codec.seal(channel('local',key),value);
        await this.db.query('INSERT INTO device_items VALUES ($1,$2) ON CONFLICT(id) DO UPDATE SET payload=EXCLUDED.payload',[key,encoded]);
    }
    async removeLocal(key:string) {
        this.guard();
        await this.db.query('DELETE FROM device_items WHERE id=$1',[key]);
    }
    async listLocal<T>(prefix:string):Promise<LocalEntry<T>[]> {
        this.guard();
        const rows = (await this.db.query<{id:string;payload:string}>('SELECT * FROM device_items WHERE starts_with(id,$1) ORDER BY id',[prefix])).rows;
        return Promise.all(rows.map(async r=>({key:r.id,value:await this.codec.unseal(channel('local',r.id),r.payload) as T})));
    }
    async get<T>(kind:OfflineKind,key:string):Promise<T|undefined> {
        this.guard();
        const row = (await this.db.query<Row>('SELECT payload FROM replicated WHERE kind=$1 AND id=$2 AND NOT deleted',[kind,key])).rows[0];
        if(row) return await this.codec.unseal(channel(kind,key),row.payload) as T;
    }
    async list<T>(kind:OfflineKind):Promise<LocalEntry<T>[]> {
        this.guard();
        const {rows}=await this.db.query<Row>('SELECT id,payload FROM replicated WHERE kind=$1 AND NOT deleted ORDER BY id',[kind]);
        return Promise.all(rows.map(async r=>({key:r.id,value:await this.codec.unseal(channel(kind,r.id),r.payload) as T})));
    }
    async recordPending(key:string) {
        this.guard();
        const { rows } = await this.db.query<{dirty:boolean}>(
            "SELECT dirty FROM replicated WHERE kind='record' AND id=$1", [key]);
        this.guard();
        return rows[0]?.dirty === true;
    }
    async submissionStatus(key: string) {
        this.guard();
        const {rows} = await this.db.query<{dirty:boolean;deleted:boolean;conflict:boolean}>(
            `SELECT dirty,deleted,EXISTS(SELECT 1 FROM conflicts WHERE kind='submission' AND id=$1) AS conflict
             FROM replicated WHERE kind='submission' AND id=$1`,[key]);
        this.guard();
        const row = rows[0];
        if (row?.conflict) return 'conflict' as const;
        if (!row || row.deleted) return 'missing' as const;
        return row.dirty ? 'pending' as const : 'synced' as const;
    }
    async insertSubmission(key:string, value:unknown) {
        return this.change('submission',key,value,false,true);
    }
    private async change(kind:OfflineKind,key:string,value:unknown,deleted:boolean,insertOnly=false) {
        this.guard();
        if (!keyPattern.test(key)) throw Error('Invalid offline record identifier.');
        if(value===undefined || !safeJson(JSON.parse(JSON.stringify(value))))throw Error('Invalid record for synchronization.');
        if(size(JSON.stringify(value))>120*1024)throw Error('Record exceeds 120 KiB. Start a new conversation.');
        const payload = await this.codec.seal(channel(kind,key),value);
        this.guard();
        // Two tabs can submit the same form before either reads the other.
        // Only the first insertion may allocate a pending operation for an ID.
        const collision = insertOnly ? 'DO NOTHING' :
            'DO UPDATE SET payload=EXCLUDED.payload,op=EXCLUDED.op,deleted=EXCLUDED.deleted,dirty=true';
        const result = await this.db.query(`INSERT INTO replicated VALUES($1,$2,$3,$4,0,$5,true)
          ON CONFLICT(kind,id) ${collision} RETURNING id`,
          [kind,key,payload,crypto.randomUUID(),deleted]);
        if (!result.rows.length) return false;
        this.schedule();
        return true;
    }
    async put(kind:OfflineKind,key:string,value:unknown) { await this.change(kind,key,value,false); }
    async remove(kind:OfflineKind,key:string) { await this.change(kind,key,null,true); }

    /** Keep the first in-flight mutation intact across dropped replies and edits made during sync. */
    private async batch() {
        return this.db.transaction(async tx=>{
            const {rows}=await tx.query<Row>(`SELECT * FROM (
                SELECT kind,id,payload,op,version,deleted FROM sending
                UNION ALL
                SELECT kind,id,payload,op,version,deleted FROM replicated r
                  WHERE dirty AND NOT EXISTS(SELECT 1 FROM sending s WHERE s.kind=r.kind AND s.id=r.id)
                ) batch ORDER BY kind,id LIMIT 16`);
            const changes:Change[]=[];
            let total=0;
            for (const row of rows) {
                const delta = {key:row.id,kind:row.kind,value:await this.codec.unseal(channel(row.kind,row.id),row.payload),
                    op:row.op,base:row.version,deleted:row.deleted};
                total+=size(JSON.stringify(delta))+1;
                if (total>245*1024 && changes.length) break;
                await tx.query('INSERT INTO sending VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
                    [row.kind,row.id,row.payload,row.op,row.version,row.deleted]);
                changes.push(delta);
            }
            return changes;
        });
    }
    private async apply(page:Page,batch:Change[]) {
        this.guard();
        if(page.scope!==this.scope || !Array.isArray(page.records) || !Array.isArray(page.accepted) || !Array.isArray(page.conflicts))
            throw Error('Unexpected sync response.');
        const remote = await Promise.all(page.records.map(async row=>{
            if(!keyPattern.test(row.key) || !kinds.includes(row.kind) ||
                !Number.isSafeInteger(row.version) || row.version<1 || typeof row.deleted!=='boolean')throw Error('Invalid remote record.');
            return {...row,payload:await this.codec.seal(channel(row.kind,row.key),row.value)};
        }));
        await this.db.transaction(async tx=>{
            const preserve = async(kind:string,key:string)=>{
                await tx.query(`INSERT INTO conflicts SELECT kind,id,payload,op,version,deleted FROM replicated
                    WHERE kind=$1 AND id=$2 AND dirty ON CONFLICT DO NOTHING`,[kind,key]);
            };
            for(const delta of batch) {
                const {kind,key,op,base}=delta;
                if(page.accepted.includes(op)){
                    // If edited while sending, advance the base without clearing the newer unsent change.
                    await tx.query('UPDATE replicated SET version=$3, dirty=(op<>$4) WHERE kind=$1 AND id=$2 AND version=$5',
                        [kind,key,base+1,op,base]);
                } else if(page.conflicts.includes(op)){
                    await preserve(kind,key);
                    // The conflict copy contains the latest local edit, even if the user typed during transit.
                    await tx.query('UPDATE replicated SET dirty=false WHERE kind=$1 AND id=$2',[kind,key]);
                } else throw Error('No durable receipt for this operation.');
                await tx.query('DELETE FROM sending WHERE kind=$1 AND id=$2 AND op=$3',[kind,key,op]);
            }
            for(const row of remote) {
                const {kind,key,payload,version,op,deleted}=row;
                const old=(await tx.query<Row & {dirty:boolean}>('SELECT version,op,dirty FROM replicated WHERE kind=$1 AND id=$2',[kind,key])).rows[0];
                if(old && old.version>=version)continue;
                if(old?.dirty && old.op!==op)await preserve(kind,key);
                await tx.query(`INSERT INTO replicated VALUES($1,$2,$3,$4,$5,$6,false) ON CONFLICT(kind,id) DO UPDATE
                    SET payload=EXCLUDED.payload,version=EXCLUDED.version,deleted=EXCLUDED.deleted,op=EXCLUDED.op,dirty=false`,
                    [kind,key,payload,op,version,deleted]);
            }
            if(page.cursor!==undefined)await tx.query('INSERT INTO checkpoints VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET position=EXCLUDED.position',[page.cursor]);
        });
    }
    async conflicts(){
        this.guard();
        const rows=(await this.db.query<Row>('SELECT * FROM conflicts ORDER BY kind,id')).rows;
        return Promise.all(rows.map(async row=>({kind:row.kind,key:row.id,op:row.op,deleted:row.deleted,value:await this.codec.unseal(channel(row.kind,row.id),row.payload)})));
    }
    async resolve(op:string,choice:'keep-local'|'keep-server'){
        const row=(await this.conflicts()).find(r=>r.op===op);
        if(!row)throw Error('Conflict has already been resolved.');
        if(choice==='keep-local')await this.change(row.kind,row.key,row.value,row.deleted);
        await this.db.query('DELETE FROM conflicts WHERE op=$1',[op]);
    }
    async pending(){
        this.guard();
        return (await this.db.query<{n:number}>('SELECT count(*)::int AS n FROM replicated WHERE dirty')).rows[0].n;
    }
    private schedule() {
        if(!this.active)return;
        clearTimeout(this.syncTimer);
        this.syncTimer=setTimeout(()=>void this.sync().catch(()=>{}),650);
    }
    private async flush(){
        this.guard();
        for(let step=0;step<24;step++){
            const cursor=(await this.db.query<{position:string}>('SELECT position FROM checkpoints WHERE id=1')).rows[0]?.position ?? '';
            const batch=await this.batch();
            try {
                const page=await this.exchange(batch,cursor);
                await this.apply(page,batch);
                this.verified=true;
                if(!page.more && !(await this.pending()))return;
            } catch(err){ this.verified=false;throw err; }
        }
        this.schedule();
    }
    sync():Promise<void>{
        if(this.running)return this.running;
        const run=async()=>{
            if(globalThis.navigator?.locks)await navigator.locks.request('fb-sync-'+this.scope,()=>this.flush());
            else await this.flush();
        };
        this.running=run()
            .finally(()=>{this.running=undefined;this.track(this)});
        return this.running;
    }
    async vectors(keys:string[]){
        this.guard();
        if(!keys.length)return {};
        const {rows}=await this.db.query<{digest:string;embedding:string}>('SELECT digest,embedding::text FROM embeddings WHERE digest=ANY($1::text[])',[keys]);
        return Object.fromEntries(rows.map(r=>[r.digest,Float32Array.from(JSON.parse(r.embedding))])) as Record<string,Float32Array>;
    }
    async indexVectors(entries:{digest:string;value:Float32Array;category:string}[]){
        this.guard();
        if(!entries.length)return;
        await this.db.transaction(async tx=>{
            for(const {digest,value,category} of entries) {
                if(value.length!==384 || !value.every(Number.isFinite))throw Error('Invalid catalog vector');
                await tx.query('INSERT INTO embeddings(digest,category,embedding) VALUES($1,$2,$3::vector) ON CONFLICT(digest) DO NOTHING',
                    [digest,category,JSON.stringify(Array.from(value))]);
            }
            await tx.exec('DELETE FROM embeddings WHERE digest IN (SELECT digest FROM embeddings ORDER BY touched DESC OFFSET 2048)');
        });
    }
    async nearest(query:Float32Array,allowed:string[],limit=3) {
        this.guard();
        if(!allowed.length)return [];
        return (await this.db.query<{digest:string;similarity:number}>(`SELECT digest,1-(embedding <=> $1::vector) AS similarity
            FROM embeddings WHERE digest=ANY($2::text[]) ORDER BY embedding <=> $1::vector,digest LIMIT $3`,
            [JSON.stringify(Array.from(query)),allowed,Math.max(1,Math.min(10,limit))])).rows;
    }
}
