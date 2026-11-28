import type {PublicFormDraft} from '@frontbase/edge-core';
import type {StorageProvider} from '@frontbase/edge-infra';
import type {SecretCipher} from '../db/secret-cipher.js';

export type AttachmentStorage = (tenant:string,providerId:string,request:Request)=>Promise<StorageProvider>;
type Field = PublicFormDraft['fields'][number];
const encode = (bytes:Uint8Array) => {
    let raw = '';
    for (let i=0;i<bytes.length;i+=4096) raw += String.fromCharCode(...bytes.subarray(i,i+4096));
    return btoa(raw);
};
async function digest(bytes:ArrayBuffer) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function mime(bytes:Uint8Array) {
    if ([137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)) return 'image/png';
    if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'image/jpeg';
    if ([37,80,68,70,45].every((n,i)=>bytes[i]===n)) return 'application/pdf';
}
const objectKey = (tenant:string,id:string,field:string,hash:string) =>
    ['frontbase-inquiries',encodeURIComponent(tenant),id,field,hash].join('/');

export async function prepareAttachments(form:PublicFormDraft,body:URLSearchParams,files:Map<string,File>,owner:string,id:string) {
    const pending: {field:Field; bytes:ArrayBuffer;hash:string;key:string}[]=[];
    for (const field of form.fields.filter(f=>f.included!==false && f.upload)) {
        if(body.has(field.name)) throw Error('invalid_attachment');
        const file=files.get(field.name);
        if(!file) continue;
        if(!file.size || file.size>field.upload!.maxKiB*1024) throw Error('invalid_attachment');
        const bytes=await file.arrayBuffer();
        const actual=mime(new Uint8Array(bytes));
        if(!actual || (field.type==='image' && !actual.startsWith('image/')) || (file.type && file.type!==actual)) throw Error('invalid_attachment');
        const hash=await digest(bytes);
        pending.push({field,bytes,hash,key:objectKey(owner,id,field.name,hash)});
        body.set(field.name,hash);
    }
    if(pending.length!==files.size) throw Error('invalid_attachment');
    return pending;
}
export async function storeAttachments(pending:Awaited<ReturnType<typeof prepareAttachments>>,owner:string,id:string,request:Request,resolve:AttachmentStorage,cipher:SecretCipher) {
    for(const {field,bytes,key} of pending) {
        const {providerId,bucket}=field.upload!;
        const client=await resolve(owner,providerId,request);
        const buckets=await client.listBuckets?.();
        if (!buckets?.some(entry=>entry.id===bucket && entry.public===false) || (await client.getBucket?.(bucket))?.public!==false)
            throw Error('private_bucket_required');
        const encrypted=await cipher.encrypt(JSON.stringify({owner,id,field:field.name,bytes:encode(new Uint8Array(bytes))}));
        if(!cipher.isEncrypted(encrypted))throw Error('attachment_encryption_unavailable');
        await client.put({bucket,key,bytes:new TextEncoder().encode(encrypted),contentType:'application/octet-stream'});
    }
}
export async function downloadAttachment(field:Field,hash:string,owner:string,id:string,request:Request,resolve:AttachmentStorage,cipher:SecretCipher) {
    if(!field.upload || !/^[0-9a-f]{64}$/.test(hash))throw Error('invalid_attachment');
    const client=await resolve(owner,field.upload.providerId,request);
    const object=await client.get(field.upload.bucket,objectKey(owner,id,field.name,hash));
    const encrypted=new TextDecoder().decode(object.bytes);
    if(!cipher.isEncrypted(encrypted))throw Error('invalid_attachment');
    const contents=JSON.parse(await cipher.decrypt(encrypted));
    if(contents.owner!==owner || contents.id!==id || contents.field!==field.name)throw Error('invalid_attachment');
    const bytes=Uint8Array.from(atob(contents.bytes),c=>c.charCodeAt(0));
    if(await digest(bytes.buffer)!==hash)throw Error('invalid_attachment');
    const type=mime(bytes);
    return new Response(bytes,{headers:{'Content-Type':'application/octet-stream',
        'Content-Disposition':`attachment; filename="${field.name}.${type==='application/pdf'?'pdf':type==='image/png'?'png':'jpg'}"`,
        'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cache-Control':'private, no-store'}});
}
