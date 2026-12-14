import type { SearchPlan } from './search-campaigns.js';
import { google } from './ads-campaigns.js';
import { checkBatch } from './ads-jobs.js';

export const maxAssetBytes=5*1024*1024;
export async function uploadProposal(customer:string,simulation:boolean,mime:string,data:ArrayBuffer):Promise<SearchPlan>{
    const bytes=new Uint8Array(data);
    const base={id:crypto.randomUUID(),customer,expires:Date.now()+900000,currency:simulation?'Simulation':'Live'};
    if(mime==='application/json'){
        if(bytes.length>240000)throw Error('oversize_batch');
        const operations=checkBatch(customer,JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
        return {...base,action:'Submit asynchronous batch',operations};
    }
    const signature:Record<string,number[]>={
        'image/png':[137,80,78,71,13,10,26,10], 'image/jpeg':[255,216,255],'image/gif':[71,73,70,56],
    };
    if(!Object.hasOwn(signature,mime)||bytes.length>maxAssetBytes||!signature[mime]!.every((n,i)=>bytes[i]===n))throw Error('invalid_image');
    const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
    let binary='';
    for(let i=0;i<bytes.length;i+=16384) binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    const call=google('assets.mutate',{operations:[{create:{name:'Frontbase '+sha256.slice(0,20),imageAsset:{data:btoa(binary)}}}]});
    return {...base,action:call.method,operations:[call],upload:{sha256,mime,bytes:bytes.length}};
}
