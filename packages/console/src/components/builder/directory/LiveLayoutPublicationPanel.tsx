import React,{useEffect,useRef,useState} from 'react';
import {z} from 'zod';
import type {SiteConfigurationDraft} from '@frontbase/edge-core/directory/configuration';
import {Button} from '@/components/ui/button';

import {prepareRecordRoutes,prepareLayouts,publishReviewedLayout,readPublication,readPublicationState,type PublicationState} from './layoutPublicationClient';

const pagesSchema=z.object({data:z.array(z.object({id:z.string().uuid(),name:z.string(),isPublic:z.boolean(),layoutData:z.object({root:z.record(z.unknown())})}))});

/** Publish authored layouts once; record membership and text remain live. */
export function LiveLayoutPublicationPanel({draft,disabled=false,recordRoutesOnly}:{draft:SiteConfigurationDraft;disabled?:boolean;recordRoutesOnly?:'institution'|'program'}){
    const [pages,setPages]=useState<{id:string;name:string}[]>([]),[selected,setSelected]=useState<string[]>([]),[state,setState]=useState<PublicationState>();
    const [locales,setLocales]=useState<string[]>([]),[candidate,setCandidate]=useState<string>(),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
    const generation=useRef(0),inFlight=useRef(false);
    useEffect(()=>{generation.current++;setState(undefined);setPages([]);setSelected([]);setLocales([]);setCandidate(undefined);setMessage('');setBusy(false);inFlight.current=false;return()=>{generation.current++;};},[draft.revision]);
    const operation=async(work:(id:number)=>Promise<void>)=>{
        if(inFlight.current||disabled)return;inFlight.current=true;setBusy(true);setMessage('');const id=generation.current;
        try{await work(id);}catch(error){if(id===generation.current)setMessage(error instanceof Error?error.message:'Publication request failed');}
        finally{if(id===generation.current){inFlight.current=false;setBusy(false);}}
    };
    const load=()=>operation(async id=>{
        const [rawPages,next]=await Promise.all([readPublication('/api/pages/'),readPublicationState()]);
        const available=pagesSchema.parse(rawPages).data.filter(page=>page.isPublic);
        if(id!==generation.current)return;
        setState(next);setPages(available);setSelected(next.pageIds.length?next.pageIds:available.filter(page=>page.layoutData.root.siteConfiguration||page.layoutData.root.directoryLanding).map(page=>page.id));setLocales(next.locales);setCandidate(undefined);
    });
    const prepare=()=>operation(async id=>{
        const hash=await prepareLayouts(selected,locales,draft.revision);
        if(id!==generation.current)return;
        setCandidate(hash);setMessage('Saved layouts are ready. Publishing updates the selected layouts; database records remain live.');
    });
    const publish=()=>operation(async id=>{
        if(!candidate||!state)return;const target=candidate;
        setCandidate(undefined);
        const current=await publishReviewedLayout(target,state.pointer);
        if(id!==generation.current)return;
        setState(current);setMessage(current.pointer?.hash===target?(recordRoutesOnly?`Published ${recordRoutesOnly} routes.`:'Layouts published. Database edits appear without republishing.'):'The selected publication is not confirmed live. Reload and review before trying again.');
    });
    const reviewRoutes=()=>operation(async id=>{
        const next=await readPublicationState();
        const reviewed=await prepareRecordRoutes(draft.revision,next,recordRoutesOnly!);
        if(id!==generation.current)return;
        setState(next);setCandidate(reviewed);setMessage(`The ${recordRoutesOnly} routes are ready for private preview.`);
    });
    const [previewPath,setPreviewPath]=useState('/');
    const toggle=(value:string,values:string[],set:(items:string[])=>void)=>{set(values.includes(value)?values.filter(item=>item!==value):[...values,value]);setCandidate(undefined);};
    return <section className="space-y-3 rounded-lg border p-3" aria-label="Publish live layouts">
        {recordRoutesOnly?<><h4 className="font-medium">Publish {recordRoutesOnly} routes</h4><Button variant="outline" disabled={busy||disabled} onClick={()=>void reviewRoutes()}>Review {recordRoutesOnly} routes</Button></>:<>
        <h4 className="font-medium">Publish layouts</h4><p className="text-sm text-muted-foreground">Save your builder changes first. Record values, relationships and translations are read from the connected databases when visitors open a page.</p>
        <Button variant="outline" disabled={busy||disabled} onClick={()=>void load()}>Choose saved layouts</Button>
        {state&&<><fieldset disabled={busy||disabled} className="space-y-2"><legend className="font-medium">Included layouts</legend><div className="max-h-56 space-y-2 overflow-auto">{pages.map(page=><label key={page.id} className="flex gap-2"><input type="checkbox" checked={selected.includes(page.id)} onChange={()=>toggle(page.id,selected,setSelected)}/>{page.name}</label>)}</div></fieldset>
        <fieldset disabled={busy||disabled} className="flex flex-wrap gap-3"><legend className="font-medium">Languages</legend>{state.availableLocales.map(locale=><label key={locale} className="flex gap-2"><input type="checkbox" disabled={locale===draft.configuration.site.locale} checked={locales.includes(locale)} onChange={()=>toggle(locale,locales,setLocales)}/>{locale}</label>)}</fieldset>
        <Button disabled={busy||disabled||!selected.length} onClick={()=>void prepare()}>Review saved layouts</Button></>}</>}
        {candidate&&<><label className="block">Preview page URL path<input className="block w-full rounded border bg-background p-2" value={previewPath} onChange={event=>setPreviewPath(event.target.value)}/></label><a className="block underline" target="_blank" rel="noopener noreferrer" href={'/api/project/live-layout/render/?'+new URLSearchParams({hash:candidate,path:previewPath})}>Preview reviewed page</a><Button disabled={busy||disabled} onClick={()=>void publish()}>{recordRoutesOnly?`Publish reviewed ${recordRoutesOnly} routes`:'Publish reviewed layouts'}</Button></>}
        <p role="status" className="text-sm">{busy?'Workingâ€¦':message}</p>
    </section>;
}
