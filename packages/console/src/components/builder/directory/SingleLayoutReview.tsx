import React,{useEffect,useRef,useState} from 'react';
import {z} from 'zod';
import {prepareLayouts,publishReviewedLayout,readPublication,readPublicationState,type PublicationState} from './layoutPublicationClient';

const pageResult=z.object({data:z.object({id:z.string(),name:z.string(),isPublic:z.boolean(),slug:z.string().optional(),isHomepage:z.boolean().optional(),layoutData:z.object({root:z.record(z.unknown())})})});
type Review={hash:string;pointer:NonNullable<PublicationState['pointer']>;name:string;locales:string[]};

export function SingleLayoutReview({pageId,path,arabic=false,onPublishing}:{
    pageId:string;path?:string;arabic?:boolean;onPublishing?:(busy:boolean)=>void;
}) {
    const [review,setReview]=useState<Review>(),[attempt,setAttempt]=useState(0);
    const [status,setStatus]=useState<'loading'|'ready'|'publishing'|'published'|'error'>('loading');
    const [previewPath,setPreviewPath]=useState('');
    const [error,setError]=useState('');
    const publishing=useRef(false);
    const words=arabic?{
        loading:'جارٍ إعداد معاينة المسودة المحفوظة…',languages:'اللغات',preview:'معاينة الصفحة',publish:'نشر التخطيط',publishing:'جارٍ النشر…',done:'تم نشر التخطيط.',retry:'إعادة المراجعة',unknown:'لم يتأكد النشر. راجع المسودة مرة أخرى.',failed:'تعذّر إعداد المعاينة.'
    }:{
        loading:'Preparing the saved draft…',languages:'Languages',preview:'Preview page',publish:'Publish layout',publishing:'Publishing…',done:'Layout published.',retry:'Review again',unknown:'Publication could not be confirmed. Review the saved layout again.',failed:'Could not prepare the review.'
    };
    useEffect(()=>{
        const controller=new AbortController(),signal=controller.signal;
        setStatus('loading');setReview(undefined);setError('');
        async function load(){
            const [current,raw,configRevision]=await Promise.all([
                readPublicationState(signal),readPublication('/api/pages/'+encodeURIComponent(pageId)+'/',undefined,signal),
                readPublication('/api/project/site-configuration/',undefined,signal).then(value=>z.number().int().parse(value.draft.revision))
            ]);
            const page=pageResult.parse(raw).data;
            if(!current.pointer)throw Error(arabic?'انشر الموقع لأول مرة من الصفحات.':'Publish the first site release from Pages.');
            if(page.id!==pageId||!page.isPublic)throw Error(arabic?'هذه الصفحة غير متاحة للنشر.':'This page is unavailable for publication.');
            let previewPath=path || (page.isHomepage || !page.slug?'/' : '/'+page.slug.replace(/^\/+|\/+$/g,'')+'/');
            if(!path&&current.pageIds.includes(pageId)&&page.layoutData.root.siteConfiguration){
                const records=await readPublication('/api/project/live-layout/records/'+encodeURIComponent(pageId)+'/',undefined,signal).catch(()=>null);
                previewPath=records?.records?.[0]?.path??previewPath;
            }
            const hash=await prepareLayouts([pageId],current.locales,configRevision,current.pointer.hash,signal);
            if(signal.aborted)return;
            setPreviewPath(previewPath);
            setReview({hash,pointer:current.pointer,name:page.name,locales:current.locales});
            setStatus('ready');
        }
        void load().catch(reason=>{if(!signal.aborted){setError(reason instanceof Error?reason.message:'');setStatus('error');}});
        return ()=>controller.abort();
    },[pageId,path,attempt,arabic]);
    async function publish(){
        if(!review||publishing.current||status!=='ready')return;
        publishing.current=true;onPublishing?.(true);setStatus('publishing');
        try{
            const current=await publishReviewedLayout(review.hash,review.pointer);
            if(current.pointer?.hash!==review.hash)throw Error();
            setStatus('published');
        }catch{setError(words.unknown);setStatus('error');}
        finally{publishing.current=false;onPublishing?.(false);}
    }
    return <section className="fb-publication-review space-y-3" dir={arabic?'rtl':undefined}>
        <style>{`.fb-publication-review button{min-height:40px;margin-inline-end:8px;padding:6px 14px;border:1px solid currentColor;border-radius:7px;font:inherit;cursor:pointer}.fb-publication-review button:last-of-type{color:white;background:#153459}.fb-publication-review p{margin:8px 0}.fb-publication-review label,.fb-publication-review iframe{display:block;margin:10px 0}.fb-publication-review input{border:1px solid #94a3b8;padding:4px;max-width:100%;color:inherit;background:transparent}`}</style>
        {review&&<><strong>{review.name}</strong><p>{words.languages} · {review.locales.join(', ')}</p></>}
        {review&&status==='ready'&&<>
            {!path&&<label>{arabic?'مسار المعاينة':'Preview path'} <input defaultValue={previewPath} onBlur={event=>setPreviewPath(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')setPreviewPath(event.currentTarget.value);}} /></label>}
            <iframe title={words.preview} sandbox="" referrerPolicy="no-referrer" src={'/api/project/live-layout/render/?'+new URLSearchParams({hash:review.hash,path:previewPath})} style={{width:'100%',height:'min(48vh,420px)',background:'white'}}/>
            <p>{arabic?'يسري النشر على كل صفحة تستخدم هذا التخطيط.':'Publishing updates every page that uses this layout.'}</p>
            <button type="button" onClick={()=>void publish()}>{words.publish}</button></>}
        <p role="status">{status==='loading'?words.loading:status==='publishing'?words.publishing:status==='published'?words.done:status==='error'?error||words.failed:''}</p>
        {status==='error'&&<button type="button" onClick={()=>setAttempt(n=>n+1)}>{words.retry}</button>}
    </section>;
}
