import {noteSourceDigest, noteVectorFormat, packNoteVector, unpackNoteVector,
    type NoteVectorBatch, type NoteVectorItem, type PackedNoteVector} from '@frontbase/agent/browser-models';
import type { PGliteWorker } from '@electric-sql/pglite/worker';

const kinds = ['conversation','memory','submission','preference','record'] as const;
export type OfflineKind = typeof kinds[number];
export type SyncRecord = { kind: OfflineKind; key:string; value:unknown; version:number; deleted:boolean; op:string };
export type Change = Omit<SyncRecord,'version'> & {base:number};
export interface Page {
    noteVectorFormat?:string; noteVectors?:NoteVectorItem[];
    scope:string; storageKey?:string; records:SyncRecord[]; accepted:string[]; conflicts:string[]; cursor?:string; more?:boolean;
}
export interface LocalEntry<T> {key:string; value:T}
type Row = {kind:OfflineKind; id:string; payload:string; op:string; version:number; deleted:boolean};
export type Codec = {seal:(context:string, value:unknown)=>Promise<string>; unseal:(context:string, value:string)=>Promise<unknown>};
type Exchange = (changes:Change[], cursor:string, vectors?:NoteVectorBatch)=>Promise<Page>;
const size = (s:string) => new TextEncoder().encode(s).length;
function safeJson(value:unknown,depth=0):boolean {
    if(depth>32 || value===undefined)return false;
    if(!value||typeof value!=='object')return true;
    return Object.entries(value).every(([key,v])=>key!=='__proto__'&&safeJson(v,depth+1));
}
// Never silently select the server copy while the owner is reviewing a conflict.
const settledOnly=' AND NOT EXISTS(SELECT 1 FROM conflicts c WHERE c.kind=replicated.kind AND c.id=replicated.id)';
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
ALTER TABLE replicated ADD COLUMN IF NOT EXISTS note_vector text;
ALTER TABLE replicated ADD COLUMN IF NOT EXISTS vector_dirty boolean NOT NULL DEFAULT false;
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
        private exchange: Exchange, private track:(s:OfflineStore)=>void = ()=>{},
        private readonly protectedWorkspace=false) {}
    close() {
        if (!this.active) return;
        this.active=false; this.verified=false;
        clearTimeout(this.syncTimer);
        // Terminating PGlite mid-RPC strands the promise holding fb-sync
        // and blocks the next enrollment in this tab. Deny access now,
        // but let the current sync release its Web Lock before terminating.
        const close = () => this.db.close().catch(()=>{});
        if (this.running) void this.running.then(close, close);
        else void close();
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
    async get<T>(kind:OfflineKind,key:string,mode?:'recall'):Promise<T|undefined> {
        this.guard();
        const row = (await this.db.query<Row>('SELECT payload FROM replicated WHERE kind=$1 AND id=$2 AND NOT deleted'+(mode==='recall'?settledOnly:''),[kind,key])).rows[0];
        if(row) return await this.codec.unseal(channel(kind,key),row.payload) as T;
    }
    async list<T>(kind:OfflineKind,mode?:'recall'):Promise<LocalEntry<T>[]> {
        this.guard();
        const {rows}=await this.db.query<Row>('SELECT id,payload FROM replicated WHERE kind=$1 AND NOT deleted'+(mode==='recall'?settledOnly:'')+' ORDER BY id',[kind]);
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
            'DO UPDATE SET payload=EXCLUDED.payload,op=EXCLUDED.op,deleted=EXCLUDED.deleted,dirty=true,note_vector=NULL,vector_dirty=false';
        const result = await this.db.query(`INSERT INTO replicated(kind,id,payload,op,version,deleted,dirty) VALUES($1,$2,$3,$4,0,$5,true)
          ON CONFLICT(kind,id) ${collision} RETURNING id`,
          [kind,key,payload,crypto.randomUUID(),deleted]);
        if (!result.rows.length) return false;
        this.schedule();
        return true;
    }
    async put(kind:OfflineKind,key:string,value:unknown) { await this.change(kind,key,value,false); }
    async remove(kind:OfflineKind,key:string) { await this.change(kind,key,null,true); }


    /** Compare both the displayed value and the stored operation. An edit from
     * another tab cannot be lost between decrypting and committing this change. */
    async replaceNote(key:string,expected:unknown,value:unknown) {
        this.guard();
        const {rows:[row]}=await this.db.query<Row>(
            "SELECT op,payload FROM replicated WHERE kind='memory' AND id=$1 AND NOT deleted",[key]);
        if(!row)return false;
        const context=channel('memory',key);
        if(JSON.stringify(await this.codec.unseal(context,row.payload))!==JSON.stringify(expected))return false;
        const raw=JSON.stringify(value);
        if(!raw||!safeJson(JSON.parse(raw))||size(raw)>120*1024)throw Error('Invalid note.');
        const payload=await this.codec.seal(context,value);
        this.guard();
        const result=await this.db.query(`UPDATE replicated SET payload=$3,op=$4,deleted=$5,dirty=true,
            note_vector=NULL,vector_dirty=false WHERE kind='memory' AND id=$1 AND op=$2 AND NOT deleted
            AND NOT EXISTS(SELECT 1 FROM conflicts WHERE kind='memory' AND id=$1) RETURNING id`,
            [key,row.op,payload,crypto.randomUUID(),value===null]);
        if(!result.rows.length)return false;
        this.schedule();
        return true;
    }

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
                await tx.query(`INSERT INTO replicated(kind,id,payload,op,version,deleted,dirty) VALUES($1,$2,$3,$4,$5,$6,false) ON CONFLICT(kind,id) DO UPDATE
                    SET payload=EXCLUDED.payload,version=EXCLUDED.version,deleted=EXCLUDED.deleted,op=EXCLUDED.op,dirty=false,note_vector=NULL,vector_dirty=false`,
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
            this.guard();
            const batch=await this.batch();
            this.guard();
            try {
                const page=await this.exchange(batch,cursor);
                await this.apply(page,batch);
                this.guard();
                this.verified=true;
                this.compatible=page.noteVectorFormat===noteVectorFormat;
                if(!page.more && !(await this.pending())){
                    // Cache transport failures cannot roll back committed source data.
                    if(this.vectorsEnabled)await this.syncNoteVectors().catch(()=>this.guard());
                    this.guard();
                    return;
                }
            } catch(err){ this.verified=false;throw err; }
        }
        this.schedule();
    }
    sync():Promise<void>{
        if(!this.active)return Promise.reject(Error('Offline data is locked.'));
        if(this.running)return this.running;
        // Successful manual sync consumes only the debounce it started with.
        // A later edit or continuation owns a different timer. Keep that timer
        // and keep the original retry if the exchange fails.
        const scheduled=this.syncTimer;
        const run=async()=>{
            if(globalThis.navigator?.locks)await navigator.locks.request('fb-sync-'+this.scope,()=>this.flush());
            else await this.flush();
            if(scheduled!==undefined && this.syncTimer===scheduled){
                clearTimeout(scheduled);
                this.syncTimer=undefined;
            }
        };
        this.running=run()
            .finally(()=>{this.running=undefined;this.track(this)});
        return this.running;
    }
    // Explicit private index experiment. Only the workspace client holding the
    // account encryption key may opt in. No query, prompt or KV state is stored.
    private vectorsEnabled=false;
    private compatible=false;
    private vectorCursor='';
    private vectorQueue=Promise.resolve();
    get noteVectorSyncEnabled(){return this.active && this.vectorsEnabled;}
    enableNoteVectors(){
        this.guard();
        if(!this.protectedWorkspace)throw Error('Protected workspace required.');
        this.vectorsEnabled=true;
    }
    private async decodeVector(op:string,ciphertext:string){
        try {
            const saved=await this.codec.unseal(channel('note-vector',op),ciphertext) as
                {format:string;embedding:PackedNoteVector};
            if(saved.format!==noteVectorFormat)return;
            const vector=unpackNoteVector(saved.embedding);
            if(vector)return {vector,embedding:saved.embedding};
        } catch { /* A damaged derived cache is a miss. */ }
    }
    async readNoteVectors(keys:string[]){
        this.guard();
        const result=new Map<string,{digest:string;vector:Float32Array}>();
        if(!this.vectorsEnabled || !keys.length)return result;
        const {rows}=await this.db.query<{id:string;op:string;note_vector:string}>(
            `SELECT id,op,note_vector FROM replicated WHERE kind='memory' AND NOT deleted
             AND note_vector IS NOT NULL AND id=ANY($1::text[])`,[keys]);
        for(const row of rows){
            const saved=await this.decodeVector(row.op,row.note_vector);
            if(saved)result.set(row.id,{digest:saved.embedding.digest,vector:saved.vector});
        }
        this.guard();
        return result;
    }
    // Validate against the specific source before sealing. A single database
    // write per page keeps IndexedDB from flushing the full WAL for every note.
    private async putVectors(rows:(Pick<Row,'op'|'payload'|'id'>&{note_vector?:string|null})[],
        values:Map<string,PackedNoteVector>,dirty:boolean,signal?:AbortSignal,submitted?:NoteVectorItem[]){
        this.guard();
        const args:(string|null)[]=[];
        const tuples:string[]=[];
        for(const row of rows){
            const embedding=values.get(row.op);
            if(!embedding || !unpackNoteVector(embedding))continue;
            const source=await this.codec.unseal(channel('memory',row.id),row.payload) as {text?:unknown};
            if(typeof source?.text!=='string'|| !source.text.trim() ||
                await noteSourceDigest(source.text)!==embedding.digest)continue;
            const sent=submitted?.find(item=>item.op===row.op)?.embedding;
            // Matching receipts only clear the pending flag. If another
            // device supplied a different encoding, prefer the server copy.
            const ack=sent?.digest===embedding.digest && sent.data===embedding.data;
            const packed=ack?null:await this.codec.seal(channel('note-vector',row.op),{format:noteVectorFormat,embedding});
            const n=args.length;
            tuples.push('($'+(n+1)+'::text,$'+(n+2)+'::text,$'+(n+3)+'::text)');
            args.push(row.id,row.op,packed);
        }
        this.guard();
        signal?.throwIfAborted();
        if(!tuples.length)return 0;
        // A concurrent edit or deletion must win, including during encryption.
        const written=await this.db.query(`UPDATE replicated r SET note_vector=COALESCE(v.blob,r.note_vector),vector_dirty=$${args.length+1}
            FROM (VALUES ${tuples.join(',')}) AS v(id,op,blob)
            WHERE r.kind='memory' AND r.id=v.id AND r.op=v.op AND NOT r.deleted RETURNING r.id`,[...args,dirty]);
        return written.rows.length;
    }
    async saveNoteVectors(entries:{key:string;digest:string;vector:Float32Array}[],signal?:AbortSignal){
        this.guard();
        if(!this.vectorsEnabled || !entries.length)return;
        if(entries.length>16)throw Error('Private index page too large.');
        const byKey=new Map(entries.map(e=>[e.key,e]));
        const {rows}=await this.db.query<Row>(
            "SELECT op,id,payload FROM replicated WHERE kind='memory' AND NOT deleted AND id=ANY($1::text[])",
            [[...byKey.keys()]]);
        const values=new Map<string,PackedNoteVector>();
        for(const row of rows){
            const entry=byKey.get(row.id)!;
            values.set(row.op,packNoteVector(entry.digest,entry.vector));
        }
        if(await this.putVectors(rows,values,true,signal))this.schedule();
    }

    /** One bounded page per regular sync. Explicit preparation may request
     * more, one page at a time. Missing server vectors must not starve later IDs. */
    syncNoteVectors(pages=1,signal?:AbortSignal){
        // Explicit preparation, the autosave timer and reconnect can coincide.
        // Re-read pending rows after the in-flight receipt is applied.
        const task=this.vectorQueue.then(()=>this.exchangeNoteVectors(pages,signal));
        this.vectorQueue=task.then(()=>{},()=>{});
        return task;
    }
    private async exchangeNoteVectors(pages:number,signal?:AbortSignal){
        this.guard();
        if(!this.vectorsEnabled || !this.compatible || !this.verified)return 0;
        let received=0;
        let after=pages>1?'':this.vectorCursor;
        for(let page=0;page<Math.min(pages,64);page++){
            signal?.throwIfAborted();
            this.guard();
            const {rows}=await this.db.query<Row & {note_vector:string|null;vector_dirty:boolean}>(
                `SELECT id,op,payload,note_vector,vector_dirty FROM replicated
                 WHERE kind='memory' AND NOT deleted AND NOT dirty AND (vector_dirty OR note_vector IS NULL)
                   AND (id>$1 OR vector_dirty) ORDER BY vector_dirty DESC,id LIMIT 16`,[after]);
            if(!rows.length){this.vectorCursor='';break;}
            const items:NoteVectorItem[]=[];
            for(const row of rows){
                const saved=row.note_vector ? await this.decodeVector(row.op,row.note_vector) : undefined;
                items.push({op:row.op,embedding:saved?.embedding});
            }
            this.guard();
            signal?.throwIfAborted();
            const response=await this.exchange([],'',{format:noteVectorFormat,items});
            this.guard();
            signal?.throwIfAborted();
            if(response.scope!==this.scope)throw Error('Unexpected sync response.');
            if(response.noteVectorFormat!==noteVectorFormat || !Array.isArray(response.noteVectors))break;
            const replies=new Map<string,PackedNoteVector>();
            for(const {op,embedding} of response.noteVectors)if(embedding)replies.set(op,embedding);
            const stored=await this.putVectors(rows,replies,false,signal,items);
            received+=stored;
            for(const row of rows)if(!row.vector_dirty)after=row.id;
            // A stale or rejected upload must wait for a fresh source sync.
            // Never retry a whole page of it in a tight loop.
            if(!stored && rows.every(r=>r.vector_dirty))break;
            this.vectorCursor=rows.length===16?after:'';
            if(rows.length<16)break;
        }
        this.guard();
        return received;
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
