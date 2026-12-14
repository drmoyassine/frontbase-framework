import { z } from 'zod/v4';
import type { DbRunner } from '@frontbase/edge-infra';
import type { SecretCipher } from '../db/secret-cipher.js';
import { guardedExternalFetch, type ApiFetch } from './external-http.js';
import { json } from '../provider-oauth.js';
import { installationCredential } from './frontbase-id.js';

const registry = 'https://frontbase-marketplace.frontbase.workers.dev/v1/';
const id = z.string().regex(/^[a-z][a-z0-9-]{1,47}$/);
const title = z.string().min(1).max(100);
const description = z.string().min(1).max(1024);
const pricing = z.enum(['free','once','monthly']);
const schema = z.object({
    version:z.literal(1),
    packages:z.array(z.object({
        id,title,summary:description,pricing,access:z.enum(['preview','free','paid']),
        mode:z.enum(['simulation','standard']),version:z.string().regex(/^\d+\.\d+\.\d+$/),
        sha256:z.string().regex(/^[a-f0-9]{64}$/),
        tools:z.array(z.object({name:z.string().regex(/^[\w.-]{1,120}$/),description,effect:z.enum(['read','write'])})).max(100),
    })).max(100),
    templates:z.array(z.object({id,name:title,description,pricing,version:z.number().int().positive(),roles:z.array(title).max(50)})).max(100),
});

export async function centralCatalog(request:ApiFetch) {
    const data = schema.parse(await json(await guardedExternalFetch(request,registry+'catalog'),512000));
    if (new Set(data.packages.map(p=>p.id)).size !== data.packages.length) throw Error('duplicate_package');
    return data;
}

export type MarketplaceHost = {
    cloud?: boolean;
    registryKey?: string;
    local?: (request:Request)=>Promise<Response>;
};

// Only the Cloud control plane holds this credential. No client-supplied URLs.
export async function fetchRelease(request:ApiFetch,key:string|undefined,sha:string,subject:string,check=false) {
    if (!key || key.length<32 || !/^[a-f0-9]{64}$/.test(sha)) throw Error('registry_unavailable');
    const pkg=(await centralCatalog(request)).packages.find(p=>p.sha256===sha);
    if (!pkg || !subject) throw Error('entitlement_required');
    const response=await guardedExternalFetch(request,registry+(check?'access/'+pkg.id:'artifacts/'+sha),{headers:{authorization:'Bearer '+key,'x-frontbase-subject':subject}});
    if(check){
        if(!response.ok)throw Error('entitlement_required');
        return Response.json({allowed:true},{headers:{'cache-control':'no-store'}});
    }
    if (!response.ok || !response.body) throw Error('release_unavailable');
    return new Response(response.body,{headers:{'cache-control':'private,no-store','content-type':'application/octet-stream'}});
}

export async function acquireRelease(host:MarketplaceHost,db:DbRunner,cipher:SecretCipher,request:ApiFetch,sha:string,tenant:string,check=false) {
    if (host.cloud) return fetchRelease(request,host.registryKey,sha,'cloud:'+tenant,check);
    const credential=await installationCredential(db,cipher);
    if(!credential)throw Error('link_required');
    return guardedExternalFetch(request,'https://app.frontbase.dev/api/frontbase-id/exchange',{
        method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...credential,action:check?'access':'release',sha}),
    });
}
