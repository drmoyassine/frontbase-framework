import {createSecretCipher} from '../../db/secret-cipher.js';
import {publicationHash} from '../publication-hash.js';
import type { KeyValueStore } from '../store.js';
import type { WorkspaceCursor, WorkspaceRoute } from '@frontbase/agent/control-plane';

const header='x-frontbase-continuation';
export type RouteIdentity={store:KeyValueStore; owner:string; tenant:string; model:string; source:string};
type Entry={digest:string;expires:number;sealed:string};

// Opaque, single-use, per-chat continuations. The client cannot seed the picker from a
// transcript. Bound storage per administrator and purge expired entries on access.
export async function hostedConversation(identity:RouteIdentity,request:Request,tag:string){
    const {store,owner,tenant,model,source}=identity;
    const key='workspace-picker-v1:'+owner;
    const token=request.headers.get(header);
    const scope=await publicationHash(JSON.stringify([tenant,owner,tag,source,model]));
    const digest=token&&/^[0-9a-f]{64}$/.test(token)?await publicationHash(JSON.stringify([scope,token])):'';
    async function update(add?:Entry){
        for(let n=0;n<4;n++){
            request.signal.throwIfAborted();
            const saved=await store.readJson<Entry[]>(key);
            const entries=(saved?.value??[]).filter(e=>e.expires>Date.now());
            const match=add?undefined:entries.find(e=>e.digest===digest);
            if(!add&&!match)return;
            const next=add?[...entries.slice(-7),add]:entries.filter(e=>e!==match);
            if(await store.compareJson(key,saved?.raw??null,next,new Date().toISOString()))return match?.sealed;
        }
        throw Error('The pending selection changed.');
    }
    // A grant and its independent revision check are still required on every
    // read. Keep only ciphertext in KV, even when chat saving is disabled.
    // A consumed handle is never reused as the key for the next checkpoint.
    const sealed=digest?await update():undefined;
    let cursor:WorkspaceCursor|undefined;
    if(sealed&&token){
        const cipher=await createSecretCipher(token);
        if(cipher.isEncrypted(sealed))cursor=JSON.parse(await cipher.decrypt(sealed));
    }
    return {scope,cursor,async save(next:WorkspaceCursor){
        const nonce=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
        const cipher=await createSecretCipher(nonce);
        await update({sealed:await cipher.encrypt(JSON.stringify(next)),expires:next.expires,
            digest:await publicationHash(JSON.stringify([scope,nonce]))});
        return nonce;
    }};
}

export function routedResponse(plan:WorkspaceRoute,next?:string){
    const chunks:unknown[]=[{type:'start'}];
    if(plan.review){
        chunks.push({type:'tool-input-available',toolName:plan.review.name,toolCallId:'review',input:plan.review.args},
            {type:'tool-output-available',toolCallId:'review',output:{reviewChange:plan.review}});
    }
    if(plan.text)chunks.push({type:'text-start',id:'answer'},{type:'text-delta',id:'answer',delta:plan.text},{type:'text-end',id:'answer'});
    chunks.push({type:'finish',finishReason:'stop'});
    return new Response(chunks.map(part=>'data: '+JSON.stringify(part)+'\n\n').join('')+'data: [DONE]\n\n',{
        headers:{'content-type':'text/event-stream','cache-control':'no-store','x-vercel-ai-ui-message-stream':'v1',...(next&&{[header]:next})},
    });
}
