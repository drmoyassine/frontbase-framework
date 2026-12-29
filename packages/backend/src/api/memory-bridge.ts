import {
    contextPermissions, memoryResolver, resolveMemoryAccess, validMemoryPreset, type MemoryPreset, type MemoryHost, type ResolveMemory, type MemoryDestination,
    type MemoryPermit, type MemoryExchange, type MemoryEntry,
} from '@frontbase/agent/control-plane';
import type { WorkspaceMemory } from '@frontbase/agent/workspace-turn';
import type { DbRunner } from '@frontbase/edge-infra';
type Authenticated={user:unknown;tenant?:string|undefined};
import { createAgentMemory } from './agent-memory.js';
import { offlineSigner } from './offline-store.js';
import { KeyValueStore } from './store.js';
import { workspaceHistory, workspaceProfile } from './agent-revisions.js';
import { profileKey } from './routes/workspace-agent-profile.js';

/** The host supplies a session-version-checked principal on each call. Never
 * use an actor, record, workspace or revision sent in the chat body. */
export function workspaceMemoryResolver(db:DbRunner, authenticate:()=>Promise<Authenticated>,
    assignments:Omit<MemoryHost,'current'>):ResolveMemory{
    return memoryResolver({
        current:async()=>{
            const principal=await authenticate();
            const tenant=principal.tenant;
            const key=profileKey(principal);
            if(!tenant||!key)return null;
            const user=principal.user as {id?:string;sub?:string};
            const id=user.id??user.sub;
            if(typeof id!=='string'||!id)return null;
            const record=await workspaceHistory(new KeyValueStore(db,tenant),key,tenant);
            const latest=record.value.revisions.at(-1);
            if(!latest?.definition)return null;
            const preset=workspaceProfile(latest.definition).context?.memory;
            if(!preset)return null;
            return {tenant,workspace:tenant,actor:{kind:'user',issuer:'frontbase',id},
                agent:{id:'workspace.'+id,revision:String(latest.revision)},preset};
        },
        currentRecord:ctx=>assignments.currentRecord(ctx),
        actorGrant:recipient=>assignments.actorGrant(recipient),
        agentGrant:recipient=>assignments.agentGrant(recipient),
    });
}

type DeviceIdentity={id:string;generation:string};
type Device=()=>Promise<DeviceIdentity|null>;
const valid=/^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,199}$/;
const ttl=15*60*1000;
// A slightly slower device clock would otherwise see a fresh permit as
// exceeding the hard limit. Leave headroom without extending any expiry.
const defaultTtl=ttl-60_000;

/** Bind a trust boundary to a verified application device and live resolver.
 * Rotate generation when revoking an enrollment. No bearer-only replay. */
export async function memoryBridge(db:DbRunner,secret:string){
    const memory=await createAgentMemory(db,secret);
    const sign=offlineSigner(secret);
    async function issue(resolve:ResolveMemory,device:Device,expires=Date.now()+defaultTtl):Promise<MemoryPermit|null>{
        if(!Number.isSafeInteger(expires)||expires<=Date.now()||expires>Date.now()+ttl)return null;
        const identity=await device();
        if(!identity||typeof identity.id!=='string'||typeof identity.generation!=='string'||
            !valid.test(identity.id)||!valid.test(identity.generation))return null;
        const access=resolveMemoryAccess(await resolve(),'browser');
        if(!access)return null;
        const {binding,writable}=access;
        // An encrypted outbox survives a short lease. Changing the device generation,
        // participant, grant, case or agent revision always selects a different outbox.
        const slot=await sign('memory-device-v1',binding,identity.id,identity.generation,writable);
        return {slot,expires,writable,seal:await sign('memory-permit-v1',slot,expires,writable)};
    }
    function exchange(resolve:ResolveMemory,device:Device,permit:MemoryPermit):MemoryExchange{
        const {slot,expires,writable,seal}=permit;
        const recheck:ResolveMemory=async()=>{
            const live=await resolve();
            const proof=await issue(async()=>live,device,expires);
            return proof&&proof.slot===slot&&proof.writable===writable&&proof.seal===seal&&Date.now()<expires?live:null;
        };
        return {
            slot,seal,
            async load(key):Promise<MemoryEntry|null|'denied'>{
                const session=await memory.open(recheck);
                if(!session)return 'denied';
                try{
                    const row=await session.get(key);
                    return await recheck()?row:'denied';
                }finally{session.close();}
            },
            async save(edit){
                if(!writable)return 'denied';
                const session=await memory.open(recheck);
                if(!session)return 'denied';
                try{return await session.save(edit);}
                finally{session.close();}
            },
        };
    }
    /** Start a fresh isolated recipient turn. No parent messages, credentials,
     * tool grants or cached content are copied. Both sides must retain access. */
    async function transfer(from:ResolveMemory,to:ResolveMemory,key:string,destination:MemoryDestination){
        const origin=resolveMemoryAccess(await from(),destination);
        const target=await to();
        const next=resolveMemoryAccess(target,destination);
        if(!target||!origin||!next||origin.partition!==next.partition)return null;
        const current:ResolveMemory=async()=>{
            const sender=resolveMemoryAccess(await from(),destination);
            const recipient=await to();
            return sender?.binding===origin.binding&&resolveMemoryAccess(recipient,destination)?.binding===next.binding
                ?recipient:null;
        };
        const session=await memory.open(current);
        if(!session)return null;
        const {actor,agent,scope}=target;
        const reference=session.reference(key);
        const binding:WorkspaceMemory={recipient:{actor,agent,scope},destination,source:{
            read:(who,where,signal)=>where===destination?reference.read(who,where,signal):Promise.resolve(null),
        }};
        return {memory:binding,close:()=>session.close()};
    }
    return {issue,exchange,transfer};
}

export type WorkspaceAssignment = Omit<MemoryHost,'current'> & {
    /** Select one application-owned entry, independent of prompts and request JSON. */
    key:string;
    /** Optional reviewer library scoped to this same principal and subject. */
    reviews?:()=>Promise<import('@frontbase/agent/control-plane').KnowledgeLibrary|null>;
};
type Identity={tenant:string;user:string};
type Choice={name:string;preset:MemoryPreset;policy?:string};
export type WorkspaceConnection=((actor:Identity)=>Promise<WorkspaceAssignment|null>) & {
    /** Only return public editor labels the authenticated principal may see.
     * Selecting one never changes the host's independently resolved grants. */
    choices?:(actor:Identity)=>Promise<readonly Choice[]>;
};
export type WorkspaceLink=((request:Request,tenant:string,destination:MemoryDestination)=>Promise<{
    memory:WorkspaceMemory;
    history:()=>Promise<{revision:number;publishedAt:number;active:boolean;restoredFrom?:number}[]>;
}|null>) & {choices?:(request:Request,tenant:string)=>Promise<Choice[]>};

/** Used only on an explicitly enrolled application. The caller cannot select
 * an entry, identity, revision, provider grant or a different subject. */
export async function connectWorkspaceMemory(db:DbRunner,secret:string,
    authenticate:(request:Request)=>Promise<Authenticated>,connect:WorkspaceConnection):Promise<WorkspaceLink>{
    const memory=await createAgentMemory(db,secret);
    const link:WorkspaceLink=async(request,tenant,destination)=>{
        const principal=await authenticate(request);
        if(!profileKey(principal)||principal.tenant!==tenant)return null;
        const account=principal.user as {id?:string;sub?:string};
        const user=account.id??account.sub;
        if(typeof user!=='string'||!user)return null;
        const identity={tenant,user};
        const assignments=await connect(identity);
        if(!assignments)return null;
        const {key}=assignments;
        const resolve:ResolveMemory=async()=>{
            const current=await connect(identity);
            if(!current||key!==current.key)return null;
            const resolved=await workspaceMemoryResolver(db,()=>authenticate(request),current)();
            return resolved?.scope.tenant===tenant&&resolved.actor.id===user&&resolved.scope.preset!=='personal'?resolved:null;
        };
        const initial=await resolve();
        const permissions=initial && contextPermissions(initial,destination);
        if(!initial||!permissions?.allows(initial))return null;
        const {scope,agent,actor}=initial;
        const recipient={scope,agent,actor};
        const live:ResolveMemory=async()=>{
            const now=await resolve();
            return permissions.allows(now)?now:null;
        };
        return {
            memory:{destination,recipient,source:{
                async read(who,where,signal){
                    if(!permissions.matches(who,where)||signal.aborted)return null;
                    const session=await memory.open(live);
                    if(!session)return null;
                    try{return await session.reference(key).read(who,where,signal);}
                    finally{session.close();}
                },
            }},
            async history(){
                if(!await live())return [];
                const book=await assignments.reviews?.();
                if(!book)return [];
                try{
                    const history=await book.history();
                    if(!history||!await live())return [];
                    return history.revisions.map(({revision,publishedAt,restoredFrom})=>({
                        revision,publishedAt,active:history.active===revision,...(restoredFrom&&{restoredFrom}),
                    }));
                }finally{book.close();}
            },
        };
    };
    if(connect.choices)link.choices=async(request,tenant)=>{
        const principal=await authenticate(request);
        if(!profileKey(principal)||principal.tenant!==tenant)return [];
        const account=principal.user as {id?:string;sub?:string};
        const user=account.id??account.sub;
        if(typeof user!=='string'||!user)return [];
        const choices=await connect.choices!({tenant,user});
        const label=(s:unknown):s is string=>typeof s==='string'&&s.trim().length>0&&s.length<=100&&!/[\x00-\x1f]/.test(s);
        return choices.slice(0,50).flatMap(({name,preset,policy})=>{
            if(!label(name)||!validMemoryPreset(preset)||preset.preset==='personal')return [];
            return [{name,preset,...(label(policy)&&{policy})}];
        });
    };
    return link;
}
