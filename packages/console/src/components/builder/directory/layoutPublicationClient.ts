import {z} from 'zod';

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const pointer = z.object({hash,generation:z.number().int().positive()});
const state = z.object({pointer:pointer.nullable(),pageIds:z.array(z.string()),locales:z.array(z.string()),availableLocales:z.array(z.string())});
export type PublicationState = z.infer<typeof state>;

export async function readPublication(url:string, body?:unknown, signal?:AbortSignal) {
    const response=await fetch(url,{credentials:'include',cache:'no-store',signal,
        ...(body ? {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)} : {})});
    const result=await response.json();
    if(!response.ok) throw Error(typeof result.detail==='string'?result.detail:'Publication request failed');
    return result;
}

export async function readPublicationState(signal?:AbortSignal) {
    return state.parse(await readPublication('/api/project/live-layout/',undefined,signal));
}

export async function prepareLayouts(pageIds:string[],locales:string[],revision:number,baseHash?:string,signal?:AbortSignal) {
    const result=await readPublication('/api/project/live-layout/prepare/',{
        pageIds,locales,expectedConfigurationRevision:revision,...(baseHash?{baseHash}:{})
    },signal);
    return hash.parse(result.hash);
}

export async function publishReviewedLayout(target:string,expected:PublicationState['pointer']) {
    try { await readPublication('/api/project/live-layout/publish/',{hash:target,expected}); }
    catch { /* The response can be lost after the publication commits. */ }
    return readPublicationState();
}

export async function prepareRecordRoutes(revision:number,publication:PublicationState,role:'institution'|'program') {
    if(!publication.pointer)throw Error(`Publish a ${role} layout first.`);
    const result=await readPublication('/api/project/live-layout/prepare/',{
        pageIds:[],locales:publication.locales,expectedConfigurationRevision:revision,
        baseHash:publication.pointer.hash,recordRoutesOnly:role,
    });
    return hash.parse(result.hash);
}
