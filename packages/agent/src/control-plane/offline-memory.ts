import type { MemoryEdit, MemoryEntry } from './memory.ts';

/** Only a host with a live assignment can issue, renew or replay this permit.
 * The device store must be encrypted and scoped to a verified login. */
export type MemoryPermit = { slot:string; expires:number; seal:string; writable:boolean };
export type MemoryExchange = {
    readonly slot:string;
    readonly seal:string;
    load(key:string):Promise<MemoryEntry|null|'denied'>;
    save(edit:MemoryEdit):Promise<'accepted'|'conflict'|'denied'>;
};
type Device = {
    putLocal(key:string,value:unknown):Promise<void>;
    getLocal<T>(key:string):Promise<T|undefined>;
    listLocal<T>(prefix:string):Promise<{key:string;value:T}[]>;
    removeLocal(key:string):Promise<void>;
};
const id=/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,199}$/;
const stamp=/^[0-9a-f]{64}$/;

/** Shared entries never enter the personal notes sync channel. A pending edit
 * is a draft, never a verified fact or an input to model inference. */
export function offlineMemory(device:Device,input:MemoryPermit,active:()=>boolean){
    const permit={...input};
    if(typeof permit.slot!=='string'||typeof permit.seal!=='string'||!stamp.test(permit.slot)||!stamp.test(permit.seal)||!Number.isSafeInteger(permit.expires)||
        typeof permit.writable!=='boolean')throw Error('Invalid memory permit');
    const prefix='memory-device:'+permit.slot+':';
    // A permit can only narrow a live device session. Never trust a clock
    // rollback to extend its usable interval.
    if(permit.expires>Date.now()+900000)throw Error('Invalid expiry');
    const born=Date.now(),start=performance.now();
    let closed=false;
    let pending=Promise.resolve();
    function allowed(){
        const now=Date.now();
        if(closed||!active()||now<born||Math.max(now,born+performance.now()-start)>=permit.expires)closed=true;
        return !closed;
    }
    async function rowKey(key:string){
        if(typeof key!=='string'||!id.test(key))throw Error('Invalid memory key');
        const bytes=new TextEncoder().encode(JSON.stringify([prefix,key]));
        const hash=await crypto.subtle.digest('SHA-256',bytes);
        return prefix+'row:'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
    }
    // Bind the cached value to one signed lease even when a renewal opens
    // the same encrypted draft queue. Reacquire evidence through a live read.
    function matches(exchange:MemoryExchange){
        return exchange.slot===permit.slot&&exchange.seal===permit.seal;
    }
    function serialize<T>(op:()=>Promise<T>){
        const result=pending.then(op);
        pending=result.then(()=>{},()=>{});
        return result;
    }
    async function editing(key:string){
        return (await device.listLocal<MemoryEdit>(prefix+'edit:')).some(row=>row.value.key===key);
    }
    async function clear(){
        closed=true;
        for(const row of await device.listLocal(prefix))await device.removeLocal(row.key);
    }
    return {
        /** Local user display only. Cached bodies cannot authorize a handoff. */
        read(key:string){return serialize(async()=>{
            if(!allowed())return null;
            if(await editing(key))return null;
            const cached=await device.getLocal<{seal:string;expires:number;row:MemoryEntry}>(await rowKey(key));
            return allowed()&&cached?.seal===permit.seal&&cached.expires===permit.expires&&
                cached.row?.key===key?cached.row:null;
        });},
        refresh(key:string,exchange:MemoryExchange){return serialize(async()=>{
            if(!allowed()||!matches(exchange))return null;
            const local=await rowKey(key);
            const row=await exchange.load(key);
            if(!allowed())return null;
            if(row==='denied'){await clear();return null;}
            if(row&&row.key!==key)throw Error('Memory key changed');
            // Never resurrect an offline deletion on a concurrent refresh.
            if(await editing(key))return null;
            if(row)await device.putLocal(local,{seal:permit.seal,expires:permit.expires,row});
            else await device.removeLocal(local);
            if(!allowed())return null;
            return row;
        });},
        queue(input:MemoryEdit){
            const edit=structuredClone(input);
            return serialize(async()=>{
                if(!allowed()||!permit.writable||!Number.isSafeInteger(edit.base)||edit.base<0||
                    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(edit.op))return false;
                const local=await rowKey(edit.key);
                const slot=prefix+'edit:'+edit.op;
                if(await device.getLocal(slot)||await editing(edit.key)||!allowed())return false;
                await device.putLocal(slot,edit);
                await device.removeLocal(local);
                if(!allowed())return false;
                return true;
            });
        },
        /** Re-authenticate before invoking. Conflicting base versions stay
         * pending for explicit review. A denial clears the entire partition. */
        replay(exchange:MemoryExchange){return serialize(async()=>{
            let accepted=0;
            const conflicts:string[]=[];
            // An expired handle can neither replay nor destroy another lease's
            // pending work. Explicit revocation and authoritative denials purge it.
            const paused=()=>({accepted,conflicts:[],denied:true});
            const denied=async()=>{await clear();return paused();};
            if(!allowed()||!matches(exchange))return paused();
            for(const row of await device.listLocal<MemoryEdit>(prefix+'edit:')){
                const edit=row.value;
                if(!allowed())return paused();
                if(!permit.writable||row.key!==prefix+'edit:'+edit.op)return denied();
                const outcome=await exchange.save(edit);
                if(!allowed())return paused();
                if(outcome==='denied')return denied();
                if(outcome==='conflict'){conflicts.push(edit.op);continue;}
                if(outcome!=='accepted')throw Error('Unknown memory receipt');
                await device.removeLocal(await rowKey(edit.key));
                await device.removeLocal(row.key);
                accepted++;
            }
            return {accepted,conflicts,denied:false};
        });},
        discard(op:string){return serialize(async()=>{
            if(allowed()&&/^[0-9a-f-]{36}$/.test(op))await device.removeLocal(prefix+'edit:'+op);
        });},
        revoke(){closed=true;return serialize(clear);},
    };
}
