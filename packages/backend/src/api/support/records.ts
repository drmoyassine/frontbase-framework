import type { DbRunner } from '@frontbase/edge-infra';
import type { SecretCipher } from '../../db/secret-cipher.js';
import type { TransactionalSender } from '../email/messages.js';
import { publicationHash } from '../publication-hash.js';

export type Actor = { key:string; scope:string; email?:string; staff:boolean; guest?:boolean };
export type Row<T> = {id:string; owner:string; version:number; data:T};
export type Bucket='ticket'|'proof'|'session'|'card'|'reaction'|'comment'|'installation';
export class Problem extends Error {
    constructor(message:string, readonly status:400|403|404|409|429|503=400){super(message);}
}
export function requireStaff(actor:Actor){
    if(!actor.staff)throw new Problem('Staff access required',403);
}
export const missing=()=>new Problem('Unavailable',404);
export const conflict=()=>new Problem('Refresh before trying again',409);

// Bind encrypted payloads to the record and owner. Concurrent changes require a fresh read.
export class Records {
    constructor(readonly db:DbRunner, readonly cipher:SecretCipher,readonly now:()=>string, readonly mail?:TransactionalSender,readonly partition='platform'){}
    private async decode<T>(kind:Bucket,row:Record<string,unknown>):Promise<Row<T>>{
        const record=JSON.parse(await this.cipher.decrypt(String(row.payload)));
        if(record.partition!==this.partition||record.kind!==kind||record.id!==row.id||record.owner!==row.owner_key||record.version!==Number(row.revision))throw missing();
        return record;
    }
    async find<T>(kind:Bucket,id:string,owner?:string){
        const rows=await this.db.query('SELECT * FROM support_records WHERE tenant_slug=? AND kind=? AND id=?'+(owner?' AND owner_key=?':''),
            owner?[this.partition,kind,id,owner]:[this.partition,kind,id]);
        return rows[0]?this.decode<T>(kind,rows[0]):undefined;
    }
    async list<T>(kind:Bucket,owner?:string,limit=100,offset=0){
        const rows=await this.db.query('SELECT * FROM support_records WHERE tenant_slug=? AND kind=?'+(owner?' AND owner_key=?':'')+
            ' ORDER BY modified DESC,id LIMIT ? OFFSET ?',owner?[this.partition,kind,owner,limit,offset]:[this.partition,kind,limit,offset]);
        return Promise.all(rows.map(row=>this.decode<T>(kind,row)));
    }
    async put<T>(kind:Bucket,row:Row<T>){
        const version=row.version+1;
        const blob=await this.cipher.encrypt(JSON.stringify({...row,partition:this.partition,kind,version}));
        if(!this.cipher.isEncrypted(blob))throw new Problem('Private storage unavailable',503);
        // Keep a full pilot board readable. Updates, moderation and unfollow remain available.
        const cap=kind==='card'?250:kind==='reaction'||kind==='comment'?2500:0;
        const guard=cap?' WHERE (SELECT COUNT(*) FROM support_records WHERE tenant_slug=? AND kind=?) < ?':'';
        const changed=row.version===0
            ? await this.db.query('INSERT INTO support_records (tenant_slug,kind,id,owner_key,revision,payload,modified) SELECT ?,?,?,?,?,?,?'+guard+' ON CONFLICT(tenant_slug,kind,id) DO NOTHING RETURNING revision',
                [this.partition,kind,row.id,row.owner,version,blob,this.now(),...(cap?[this.partition,kind,cap]:[])])
            : await this.db.query('UPDATE support_records SET revision=?,payload=?,modified=? WHERE tenant_slug=? AND kind=? AND id=? AND owner_key=? AND revision=? RETURNING revision',
                [version,blob,this.now(),this.partition,kind,row.id,row.owner,row.version]);
        if(!changed.length&&cap&&row.version===0)throw new Problem('Board full or changed. Refresh or contact support.',409);
        if(changed.length!==1)throw conflict();
        row.version=version;
        return row;
    }
}

type Delivery='queued'|'sending'|'accepted'|'unknown'|'unconfigured';
type Entry={at:string; by:string; action:string; body:string; internal:boolean; staff:boolean; delivery?:Delivery};
export type Ticket={
    title:string; category:string; source:string; scope:string; email?:string; state:string;
    priority:string; assignee:string; tags:string; opened:string; history:Entry[];
    diagnostics?:{text:string;until:number}; card?:string; issue?:number; duplicate?:string; firstReply?:string; resolved?:string;
};
export const states=['New','Open','In progress','Waiting for customer','Waiting for engineering','Resolved','Closed','Reopened'] as const;

export function projectTicket(row:Row<Ticket>,staff:boolean,now:string){
    const {id,version,data}=row;
    const diagnostics=data.diagnostics&&data.diagnostics.until>Date.parse(now)?data.diagnostics:undefined;
    if(staff)return {id,version,...data,diagnostics};
    // Explicit allowlist. Internal history, linked tickets, engineering notes and actor IDs stay private.
    return {id,version,diagnostics,title:data.title,category:data.category,state:data.state,opened:data.opened,
        history:data.history.filter(e=>!e.internal).map(({at,staff,body,action})=>({at,staff,body,action}))};
}
export async function getTicket(store:Records,actor:Actor,id:string,inbox:boolean){
    if(inbox)requireStaff(actor);
    const row=await store.find<Ticket>('ticket',id,inbox?undefined:actor.key);
    if(!row||(!inbox&&row.data.scope!==actor.scope))throw missing();
    return row;
}
export async function newTicket(store:Records,actor:Actor,input:{request:string;title:string;category:string;source:string;body:string;diagnostics?:string}){
    const id=(await publicationHash(['report',actor.key,input.request])).slice(0,24);
    const opened=store.now();
    const data:Ticket={title:input.title,category:input.category,source:actor.guest?'Portal':input.source,scope:actor.scope,
        diagnostics:input.diagnostics?{text:input.diagnostics,until:Date.parse(opened)+86400000}:undefined,
        email:actor.email,state:'New',priority:'Normal',assignee:'',tags:'',opened,
        history:[{at:opened,by:actor.key,action:'Report',body:input.body,internal:false,staff:false}]};
    return store.put('ticket',{id,owner:actor.key,version:0,data});
}

type Change={id:string;version:number;action:'reply'|'note'|'route'|'reopen'|'revoke'|'notify';
    body?:string;state?:string;priority?:string;assignee?:string;tags?:string;card?:string;issue?:number;duplicate?:string};
export async function changeTicket(store:Records,actor:Actor,input:Change,staff:boolean){
    const row=await getTicket(store,actor,input.id,staff);
    if(row.version!==input.version)throw conflict();
    const t=row.data, at=store.now();
    const closed=['Resolved','Closed'].includes(t.state);
    const entry:Entry={at,by:actor.key,staff,action:input.action,body:'',internal:false};
    if(input.action==='revoke'&&!staff){
        delete t.diagnostics;
        entry.internal=true;
    }else if(input.action==='reopen'){
        if(!closed)throw conflict();
        t.state='Reopened';delete t.resolved;
    }else if(input.action==='reply'||input.action==='note'){
        if(input.action==='note'&&!staff)throw missing();
        if(!input.body)throw new Problem('Add a message');
        entry.internal=input.action==='note';
        entry.body=input.body;
        if(!entry.internal){
            if(closed)throw new Problem('Reopen this ticket before replying');
            if(staff){
                t.firstReply??=at;
                entry.delivery=store.mail&&t.email?'queued':'unconfigured';
            }else if(t.state==='Waiting for customer')t.state='Open';
        }
    }else if(input.action==='route'&&staff){
        const {state,priority,assignee,tags,card,issue,duplicate}=input;
        if(duplicate){
            const target=await store.find<Ticket>('ticket',duplicate);
            if(!target||target.id===row.id||target.data.duplicate)throw missing();
            // Group duplicates for staff without copying conversations or changing requesters.
            t.duplicate=duplicate;
        }
        if(card && !await store.find('card',card))throw missing();
        if(state){
            if(closed && state!==t.state && state!=='Closed')throw new Problem('Reopen first');
            if(state==='Reopened'&&!closed)throw conflict();
            if(['Resolved','Closed'].includes(state))t.resolved??=at;
            t.state=state;
        }
        Object.assign(t,{priority:priority??t.priority,tags:tags??t.tags,assignee:assignee??t.assignee,
            card:card??t.card,issue:issue??t.issue});
        entry.internal=true;
        entry.body=JSON.stringify({state,priority,assignee,tags,card,issue,duplicate});
    }else if(input.action==='notify'&&staff){
        const pending=t.history.find(e=>e.delivery==='unconfigured'||e.delivery==='queued');
        if(!pending||!t.email||!store.mail)throw conflict();
        pending.delivery='queued';
        entry.internal=true;
    }else throw missing();
    t.history.push(entry);
    await store.put('ticket',row);
    const queued=t.history.find(e=>e.delivery==='queued');
    if(staff&&queued&&store.mail&&t.email){
        // A durable claim precedes IO. An ambiguous timeout must never cause a second send.
        queued.delivery='sending';
        await store.put('ticket',row);
        const text='A support reply is waiting in your private portal. Reference '+row.id+'.';
        try{
            await store.mail({to:t.email,subject:'Support update '+row.id,text,html:'<p>'+text+'</p>'});
            queued.delivery='accepted';
        }catch{queued.delivery='unknown';}
        await store.put('ticket',row);
    }
    return row;
}
