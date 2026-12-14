import { guardedExternalFetch, type ApiFetch } from './external-http.js';

const origin='https://googleads.googleapis.com';
const MiB=1024*1024;
export async function streamVideo(request:Request,customer:string,token:string|undefined,transport:ApiFetch) {
    const h=request.headers;
    const size=Number(h.get('x-video-bytes'));
    const title=decodeURIComponent(h.get('x-video-title')??'').trim();
    const disclosure=h.get('x-video-disclosure');
    if(!request.body || h.get('content-type')!=='video/mp4' || h.get('x-video-confirm')!==(token?'upload':'simulate') ||
        !Number.isSafeInteger(size) || size<12 || size>512*MiB || !title || title.length>100 || /[<>]/.test(title) ||
        !['NON_GENERATIVE_CONTENT','GENERATIVE_CONTENT'].includes(disclosure??'') || !/^\d{10}$/.test(customer)) throw Error('invalid_video');
    const auth={authorization:'Bearer '+token};
    let session='',chunkSize=MiB;
    if(token){
        const start=await guardedExternalFetch(transport,origin+'/resumable/upload/v26/customers/'+customer+'/youTubeVideoUploads:create',{
            method:'POST',signal:request.signal,headers:{...auth,'content-type':'application/json','x-goog-upload-protocol':'resumable',
                'x-goog-upload-command':'start','x-goog-upload-header-content-length':String(size)},
            body:JSON.stringify({youTubeVideoUpload:{videoTitle:title,videoPrivacy:'UNLISTED',
                videoContentMetadata:{generativeContentDisclosure:disclosure}}}),
        });
        const url=new URL(start.headers.get('x-goog-upload-url')??'');
        const unit=Number(start.headers.get('x-goog-upload-chunk-granularity')??262144);
        if(!start.ok || url.origin!==origin || url.username || url.password || !Number.isInteger(unit) || unit<1 || unit>8*MiB)
            throw Error('invalid_upload_session');
        session=url.href;
        chunkSize=Math.max(1,Math.floor(MiB/unit))*unit;
        await start.body?.cancel();
    }
    const reader=request.body.getReader();
    const buffer=new Uint8Array(chunkSize);
    let offset=0,used=0;
    async function send(final:boolean){
        if(!offset && String.fromCharCode(...buffer.slice(4,8))!=='ftyp')throw Error('invalid_mp4');
        if(!token)return final?'customers/'+customer+'/youTubeVideoUploads/100':undefined;
        const response=await guardedExternalFetch(transport,session,{
            method:'PUT',signal:request.signal,headers:{...auth,'content-type':'video/mp4','x-goog-upload-offset':String(offset),
                'x-goog-upload-command':final?'upload, finalize':'upload'},body:buffer.slice(0,used),
        });
        if(!response.ok)throw Error('upload_failed');
        if(!final){await response.body?.cancel();return;}
        const {resourceName}=await response.json() as {resourceName:string};
        if(!new RegExp('^customers/'+customer+'/youTubeVideoUploads/[0-9]+$').test(resourceName))throw Error('unverified_video');
        return resourceName;
    }
    try{
        for(;;){
            const {done,value}=await reader.read();
            if(done)break;
            if(offset+used+value.length>size)throw Error('size');
            for(let i=0;i<value.length;){
                const count=Math.min(value.length-i,chunkSize-used);
                buffer.set(value.subarray(i,i+count),used);
                used+=count;i+=count;
                if(used===chunkSize && offset+used<size){
                    await send(false);
                    offset+=used;used=0;
                }
            }
        }
        if(offset+used!==size)throw Error('truncated');
        return {simulated:!token,resourceName:await send(true),bytes:size,privacy:'UNLISTED'};
    } finally {await reader.cancel().catch(()=>{});}
}
