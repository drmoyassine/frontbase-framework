import type {PublicFormDraft} from '@frontbase/edge-core';
import type {StorageProvider} from '@frontbase/edge-infra';
import type {SecretCipher} from '../db/secret-cipher.js';
import type {AttachmentScanner} from './form-protection.js';

export type AttachmentStorage = (tenant:string,providerId:string,request:Request)=>Promise<StorageProvider>;
export type AttachmentScannerFor = (tenant:string,providerId:string,bucket:string)=>Promise<AttachmentScanner|undefined>;
type Field = PublicFormDraft['fields'][number];
const encode = (bytes:Uint8Array) => {
    const native=bytes as Uint8Array & {toBase64?:()=>string};
    if(native.toBase64)return native.toBase64();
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

type DocumentDetails = Record<string,string>;
type PendingAttachment = {field:Field; bytes:ArrayBuffer;hash:string;key:string;details?:DocumentDetails};

export async function prepareAttachments(form:PublicFormDraft,body:URLSearchParams,files:ReadonlyMap<string,File|File[]>,owner:string,id:string) {
    const pending: PendingAttachment[]=[];
    const metadata=new Map<string,unknown[]>();
    for(const entry of body.getAll('_documents')){
        const decoded=JSON.parse(entry);
        if(!decoded || typeof decoded.field!=='string' || !Array.isArray(decoded.details) ||
            metadata.has(decoded.field) || !files.has(decoded.field))throw Error('invalid_attachment');
        metadata.set(decoded.field,decoded.details);
    }
    body.delete('_documents');
    for (const field of form.fields.filter(f=>f.included!==false && f.upload)) {
        if(body.has(field.name)) throw Error('invalid_attachment');
        const raw=files.get(field.name);
        if(!raw) continue;
        const upload=field.upload!, selected=Array.isArray(raw)?raw:[raw];
        const supplied=metadata.get(field.name);
        const custom=upload.maxFiles!==undefined || upload.extensions!==undefined || upload.details!==undefined;
        if(selected.length>(upload.maxFiles??1) || supplied && (!custom || supplied.length!==selected.length) ||
            upload.details?.some(detail=>detail.required) && !supplied)throw Error('invalid_attachment');
        if(field.showWhen && body.get(field.showWhen.field)!==field.showWhen.equals)throw Error('invalid_attachment');
        const readDetails=(value:unknown)=>{
            if(!value || typeof value!=='object' || Array.isArray(value))throw Error('invalid_attachment');
            const details=upload.details??[];
            if(Object.keys(value).some(key=>!details.some(detail=>detail.key===key)))throw Error('invalid_attachment');
            return Object.fromEntries(details.map(detail=>{
                const text=Object.hasOwn(value,detail.key)?(value as Record<string,unknown>)[detail.key]:'';
                if(typeof text!=='string' || detail.required && !text.trim() || text.length>(detail.maxLength??(detail.kind==='textarea'?500:254)) ||
                    detail.kind==='select' && text && !detail.choices?.some(choice=>choice.value===text))throw Error('invalid_attachment');
                return [detail.key,text.trim()];
            }));
        };
        for(const [index,file] of selected.entries()){
            if(!file.size || file.size>upload.maxKiB*1024) throw Error('invalid_attachment');
            const bytes=await file.arrayBuffer();
            const actual=mime(new Uint8Array(bytes));
            const extension=file.name.split('.').at(-1)?.toLowerCase();
            const expected=extension==='pdf'?'application/pdf':extension==='png'?'image/png':
                extension==='jpg'||extension==='jpeg'?'image/jpeg':undefined;
            if(!actual || (field.type==='image' && !actual.startsWith('image/')) || (file.type && file.type!==actual) ||
                upload.extensions && (!extension || !upload.extensions.some(allowed=>allowed===extension) || actual!==expected))
                throw Error('invalid_attachment');
            const hash=await digest(bytes);
            pending.push({field,bytes,hash,key:objectKey(owner,id,field.name,hash), ...(custom && {details:readDetails(supplied?.[index]??{})})});
            if(index===0)body.set(field.name,hash);
        }
    }
    if([...files.keys()].some(name=>!pending.some(file=>file.field.name===name))) throw Error('invalid_attachment');
    return pending;
}
export async function storeAttachments(pending:Awaited<ReturnType<typeof prepareAttachments>>,owner:string,id:string,request:Request,resolve:AttachmentStorage,
    cipher:SecretCipher,scanFor:AttachmentScannerFor,beforeRelease:()=>Promise<boolean>) {
    const attempt=crypto.randomUUID();
    const staged:{client:Awaited<ReturnType<AttachmentStorage>>;bucket:string;quarantine:string;release:()=>Promise<unknown>;check:()=>Promise<'clean'|'infected'>}[]=[];
    const scanners=new Map<string,AttachmentScanner>();
    try {
        for(const {field,bytes,key} of pending) {
            const {providerId,bucket}=field.upload!;
            const target=JSON.stringify([providerId,bucket]);
            const scan=scanners.get(target)??await scanFor(owner,providerId,bucket);
            if(!scan)throw Error('scanner_unavailable');
            scanners.set(target,scan);
            const client=await resolve(owner,providerId,request);
            const buckets=await client.listBuckets?.();
            if (!buckets?.some(entry=>entry.id===bucket && entry.public===false) || (await client.getBucket?.(bucket))?.public!==false)
                throw Error('private_bucket_required');
            const contents={owner,id,field:field.name,bytes:encode(new Uint8Array(bytes))};
            const quarantine='frontbase-quarantine/'+attempt+'/'+key;
            const put=async(path:string,clean:boolean)=>{
                const encrypted=await cipher.encrypt(JSON.stringify({...contents,...(clean && {scan:'clean'})}));
                if(!cipher.isEncrypted(encrypted))throw Error('attachment_encryption_unavailable');
                return client.put({bucket,key:path,bytes:new TextEncoder().encode(encrypted),contentType:'application/octet-stream'});
            };
            staged.push({client,bucket,quarantine,release:()=>put(key,true),check:()=>scan(bytes)});
            await put(quarantine,false);
        }
        for(const {check} of staged) {
            if(await check()!=='clean')throw Error('attachment_rejected');
        }
        if(!await beforeRelease())return false;
        for(const {release} of staged) await release();
        return true;
    } finally {
        const cleanup=await Promise.allSettled(staged.map(async ({client,bucket,quarantine})=>client.delete(bucket,quarantine)));
        if(cleanup.some(result=>result.status==='rejected'))console.warn('[frontbase] private upload quarantine cleanup pending');
    }
}
export async function downloadAttachment(field:Field,hash:string,owner:string,id:string,request:Request,resolve:AttachmentStorage,cipher:SecretCipher,scanFor?:AttachmentScannerFor) {
    if(!field.upload || !/^[0-9a-f]{64}$/.test(hash))throw Error('invalid_attachment');
    const client=await resolve(owner,field.upload.providerId,request);
    const object=await client.get(field.upload.bucket,objectKey(owner,id,field.name,hash));
    const encrypted=new TextDecoder().decode(object.bytes);
    if(!cipher.isEncrypted(encrypted))throw Error('invalid_attachment');
    const contents=JSON.parse(await cipher.decrypt(encrypted));
    if(contents.owner!==owner || contents.id!==id || contents.field!==field.name)throw Error('invalid_attachment');
    const native=Uint8Array as typeof Uint8Array & {fromBase64?:(value:string)=>Uint8Array<ArrayBuffer>};
    const bytes=native.fromBase64?.(contents.bytes)??Uint8Array.from(atob(contents.bytes),c=>c.charCodeAt(0));
    if(await digest(bytes.buffer)!==hash)throw Error('invalid_attachment');
    if(contents.scan!=='clean'){
        const scan=await scanFor?.(owner,field.upload.providerId,field.upload.bucket);
        if(!scan || await scan(bytes.buffer)!=='clean')throw Error('invalid_attachment');
    }
    const type=mime(bytes);
    return new Response(bytes,{headers:{'Content-Type':'application/octet-stream',
        'Content-Disposition':`attachment; filename="${field.name}.${type==='application/pdf'?'pdf':type==='image/png'?'png':'jpg'}"`,
        'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",'Cache-Control':'private, no-store'}});
}
