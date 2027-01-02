import {z} from 'zod';
import type {Hono} from 'hono';
import {bodyLimit} from 'hono/body-limit';
import type {ConsoleAuthVars} from '../../mw/auth.js';
import {publicationHash} from '../publication-hash.js';
import {Problem,Records,requireStaff,missing,conflict,type Actor,type Row} from './records.js';

const id=z.string().uuid();
const text=z.string().trim().min(1).max(2400);
const lanes=['Ideas','Under review','Planned','In progress','Testing','Ready for release','Released','Deferred'] as const;
const post=z.object({title:z.string().trim().min(1).max(100),body:text,category:z.string().trim().min(1).max(40),article:z.boolean(),
    approved:z.literal(true),issue:z.number().int().positive().optional()}).strict();
const event=z.object({card:id,issue:z.number().int().positive(),pr:z.number().int().positive(),sha:z.string().regex(/^[a-f0-9]{40}$/),
    sequence:z.number().int().positive().safe(),action:z.enum(['opened','testing','failed','merged','verified','withdrawn']),
    distribution:z.enum(['Cloud','npm','Docker']).optional(),version:z.string().regex(/^[a-zA-Z0-9._-]{1,72}$/).optional(),
    environment:z.enum(['preview','production']),passed:z.literal(true).optional(),at:z.string().datetime()}).strict();
type Event=z.infer<typeof event>;
type Card=z.infer<typeof post>&{stage:string; updated:string; hidden?:boolean; mergedInto?:string;
    receipts:Event[]; targets:Record<string,Event>; sequence:number; ready?:string; note?:string};
type Reaction={card:string;vote:boolean;follow:boolean;seen:number};
type Comment={card:string;body:string;state:'pending'|'approved'|'rejected'};
const ref=z.object({id,version:z.number().int().positive()});
const published=(r:Row<Card>)=>!r.data.hidden&&!r.data.mergedInto;
const publicComment=({id,data}:Row<Comment>)=>({id,card:data.card,body:data.body});
async function cardAt(db:Records,key:string){
    const row=await db.find<Card>('card',key);
    if(!row||!published(row))throw missing();
    return row;
}
export async function linkedUpdate(store:Records,id:string){
    let row=await store.find<Card>('card',id);
    if(row?.data.mergedInto)row=await store.find<Card>('card',row.data.mergedInto);
    if(!row||!published(row))return;
    const {title,stage,note}=row.data;
    return {title,stage,note};
}
// The pilot caps the board, then refuses an incomplete projection rather than reporting a partial count.
async function bank<T>(db:Records,kind:'card'|'reaction'|'comment'){
    const limit=kind==='card'?250:2500;
    const rows=await db.list<T>(kind,undefined,limit+1);
    if(rows.length>limit)throw new Problem('Board capacity reached',503);
    return rows;
}
export async function board(db:Records,actor?:Actor){
    const cards=await bank<Card>(db,'card');
    const reactions=await bank<Reaction>(db,'reaction');
    const comments=await bank<Comment>(db,'comment');
    return cards.filter(published).map(row=>{
        const {id,data,version}=row;
        const related=new Set([id,...cards.filter(x=>x.data.mergedInto===id).map(x=>x.id)]);
        const votes=new Set<string>(),following=new Set<string>();
        let seen=0;
        for(const r of reactions){
            if(!related.has(r.data.card))continue;
            if(r.data.vote)votes.add(r.owner);
            if(r.data.follow)following.add(r.owner);
            if(r.owner===actor?.key&&r.data.card===id)seen=r.data.seen;
        }
        return {id,version,title:data.title,category:data.category,body:data.body,stage:data.stage,article:data.article,
            updated:data.updated,note:data.note,votes:votes.size,
            releases:Object.values(data.targets).map(({distribution,version,action,at})=>({distribution,version,action,at})),
            comments:comments.filter(c=>related.has(c.data.card)&&c.data.state==='approved').map(publicComment),
            ...(actor?{voted:votes.has(actor.key),following:following.has(actor.key),unread:following.has(actor.key)&&seen<version}:{}),
            ...(actor?.staff?{issue:data.issue,receipts:data.receipts}:{}),
        };
    });
}
export async function product(store:Records,actor:Actor,op:string,input:unknown){
    if(op==='board')return board(store,actor);
    if(op==='comment'){
        const c=z.object({card:id,body:text}).strict().parse(input);
        await cardAt(store,c.card);
        await store.put<Comment>('comment',{id:crypto.randomUUID(),owner:actor.key,version:0,data:{...c,state:'pending'}});
        return {pending:true};
    }
    if(op==='react'){
        const r=z.object({card:id,vote:z.boolean(),follow:z.boolean()}).strict().parse(input);
        const target=await cardAt(store,r.card);
        const sources=(await bank<Card>(store,'card')).filter(x=>x.data.mergedInto===target.id);
        // Remove this user's old votes/subscriptions after a merge, without modifying any other user.
        for(const src of sources){
            const old=await store.find<Reaction>('reaction',await publicationHash([src.id,actor.key]),actor.key);
            if(old)await store.put('reaction',{...old,data:{...old.data,vote:false,follow:false}});
        }
        const key=await publicationHash([r.card,actor.key]);
        const current=await store.find<Reaction>('reaction',key,actor.key);
        await store.put('reaction',{owner:actor.key,id:key,version:current?.version??0,data:{...r,seen:target.version}});
        return {ok:true};
    }
    requireStaff(actor);
    if(op==='staff.pending')return (await bank<Comment>(store,'comment')).filter(x=>x.data.state==='pending')
        .map(x=>({...publicComment(x),version:x.version}));
    if(op==='staff.moderate'){
        const v=ref.extend({approve:z.boolean()}).strict().parse(input);
        const c=await store.find<Comment>('comment',v.id);
        if(!c||c.version!==v.version||c.data.state!=='pending')throw conflict();
        c.data.state=v.approve?'approved':'rejected';
        await store.put('comment',c);
        return {ok:true};
    }
    if(op==='staff.post'){
        const data=post.parse(input);
        const row=await store.put<Card>('card',{id:crypto.randomUUID(),owner:actor.key,version:0,
            data:{...data,stage:lanes[0],updated:store.now(),targets:{},receipts:[],sequence:0}});
        return {id:row.id};
    }
    if(op==='staff.curate'){
        const v=ref.extend({stage:z.enum(['Ideas','Under review','Planned','Deferred']).optional(),
            hide:z.literal(true).optional(),merge:id.optional(),note:text.optional(),issue:z.number().int().positive().optional(),approved:z.literal(true)}).strict().parse(input);
        const r=await cardAt(store,v.id);
        if(r.version!==v.version)throw conflict();
        if(v.merge){
            const target=await cardAt(store,v.merge);
            if(r.id===target.id||r.data.article||target.data.article||r.data.sequence||
                (await bank<Card>(store,'card')).some(x=>x.data.mergedInto===r.id))throw conflict();
            r.data.mergedInto=target.id;
        }
        if(v.issue){if(r.data.sequence)throw conflict();r.data.issue=v.issue;}
        if(v.hide)r.data.hidden=true;
        if(v.stage){if(r.data.sequence)throw conflict();r.data.stage=v.stage;}
        if(v.note)r.data.note=v.note;
        r.data.updated=store.now();
        await store.put('card',r);return {ok:true};
    }
    throw missing();
}

// Only a trusted release job can attest to delivery. Every receipt is a new revision.
export async function advance(store:Records,input:unknown){
    const e=event.parse(input);
    const r=await cardAt(store,e.card),d=r.data;
    if(d.article||d.issue!==e.issue)throw conflict();
    if(e.sequence<=d.sequence){
        if(d.receipts.some(previous=>JSON.stringify(previous)===JSON.stringify(e)))return {duplicate:true};
        throw conflict();
    }
    if(e.sequence!==d.sequence+1)throw conflict();
    if(e.action==='verified'||e.action==='withdrawn'){
        if(!e.distribution||!e.version||e.environment!=='production')throw conflict();
        const prior=d.targets[e.distribution];
        if(e.action==='verified'&&(!e.passed||d.ready!==e.sha||!d.receipts.some(x=>x.action==='merged'&&x.sha===e.sha&&x.pr===e.pr)))throw conflict();
        if(e.action==='withdrawn'&&(!prior||prior.action!=='verified'||prior.version!==e.version||prior.sha!==e.sha||prior.pr!==e.pr))throw conflict();
        d.targets[e.distribution]=e;
        d.stage=Object.values(d.targets).some(x=>x.action==='verified')?'Released':'Testing';
        if(e.action==='withdrawn')delete d.ready;
    }else{
        if(e.action==='merged'&&!e.passed)throw conflict();
        d.ready=e.action==='merged'?e.sha:undefined;
        d.stage=Object.values(d.targets).some(x=>x.action==='verified')?'Released':
            e.action==='opened'?'In progress':e.action==='merged'?'Ready for release':'Testing';
    }
    d.sequence=e.sequence;
    d.receipts.push(e);
    d.updated=store.now();
    await store.put('card',r);
    return {stage:d.stage};
}
export function mountBoard(app:Hono<{Variables:ConsoleAuthVars}>,store:Records,key?:string){
    app.get('/api/public/support/board',async c=>{
        c.header('Cache-Control','no-store');
        return c.json(await board(store));
    });
    if(!key||key.length<32)return;
    app.post('/api/public/support/receipt',bodyLimit({maxSize:8192}),async c=>{
        const stamp=c.req.header('X-Support-Time')??'',sig=c.req.header('X-Support-Signature')??'';
        if(!/^\d{13}$/.test(stamp)||Math.abs(Number(stamp)-Date.parse(store.now()))>300000||!/^([0-9a-f]{2}){32}$/.test(sig))return c.notFound();
        const encode=(s:string)=>new TextEncoder().encode(s);
        const secret=await crypto.subtle.importKey('raw',encode(key),{name:'HMAC',hash:'SHA-256'},false,['verify']);
        const raw=await c.req.text();
        const bytes=Uint8Array.from(sig.match(/../g)!,s=>parseInt(s,16));
        if(!await crypto.subtle.verify('HMAC',secret,bytes,encode(stamp+'.'+raw)))return c.notFound();
        try{return c.json(await advance(store,JSON.parse(raw)));}
        catch(error){return c.json({detail:'Receipt rejected'},error instanceof Problem?error.status:400);}
    });
}
