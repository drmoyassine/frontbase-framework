import React, {useEffect,useRef,useState} from 'react';
import {useBuilderStore,type BuilderState,type Page,type ComponentData} from '@/stores/builder';
import {getPages, updatePage} from '@/services/pages-api';
import {updateComponentInTree} from '@/lib/tree-utils';
import {projectChoice} from '@/lib/cloudProject';
import {modelRequest} from './workspaceModels';
import {profileApi} from './workspaceAgentProfile';
import {sectionName} from './screenCheck';

type Account={tenant:string;user:string};
type Target={page:string;block:string;hash:string;updated:string;text:string;name:string;project:string};
type Turn={id:string;role:string;content:string;outcome?:string};
const plain=(v:unknown):v is string=>typeof v==='string' && v===v.trim() && !!v && v.length<=140 &&
    !/[<>\x00-\x1f\x7f{}\[\]\u202a-\u202e\u2066-\u2069]/.test(v) && !/^(?:root\s*=|https?:)/i.test(v);
function heading(page:Page,block:string){
    const hits:ComponentData[]=[];
    function walk(nodes:ComponentData[],shared=false){
        for(const n of nodes){
            const contextual=shared||!!(n.versions?.length || n.props?.binding || n.props?.bindings || n.props?.dataBinding ||
                n.props?.dataSource || n.props?.templateId || /template|repeat|collection|reusable/i.test(n.type));
            if(n.id===block){
                if(contextual||n.type!=='Heading'||n.props.content!=null||!plain(n.props.text))return false;
                hits.push(n);
            }
            if(n.children && !walk(n.children,contextual))return false;
        }
        return true;
    }
    return walk(page.layoutData?.content??[]) && hits.length===1 ? String(hits[0].props.text) : undefined;
}
export function selectedHeading(state:BuilderState):Target|undefined{
    const {currentPageId,selectedComponentId:block,pages,hasUnsavedChanges,isSaving,editingVersions,editingTextNode}=state;
    const page=pages.find(p=>p.id===currentPageId);
    if(!page||!block||hasUnsavedChanges||isSaving||editingTextNode||!page.updatedAt||!page.contentHash||
        !/^[a-f0-9]{64}$/.test(page.contentHash)||Object.values(editingVersions).some(v=>v&&v!=='default'))return;
    const text=heading(page,block);
    if(text)return {page:page.id,block,hash:page.contentHash,updated:page.updatedAt,text,name:page.name,project:projectChoice()};
}
const same=(a:Target|undefined,b:Target)=>a?.page===b.page&&a.block===b.block&&a.hash===b.hash&&
    a.updated===b.updated&&a.text===b.text&&a.project===b.project;
export function alternatives(reply:string,original:string){
    return [...new Set(reply.split(/\r?\n/).map(s=>s.replace(/^\s*(?:[-*•]|[12][.):])\s*/,'')
        .trim().replace(/^["“]|["”]$/g,'')).filter(s=>plain(s)&&s.length<original.length))].slice(0,2);
}
const changed='This draft or your access changed. Reload and review the latest version.';
async function verified(base:Target,account:Account,tag:string,current:()=>boolean){
    if(!current())throw Error(changed);
    await modelRequest(profileApi+'/verify',{method:'POST',headers:{'x-frontbase-routing-tag':tag}});
    if(!current())throw Error(changed);
    const page=(await getPages(false,account)).find(p=>p.id===base.page);
    if(!current()||!page||page.contentHash!==base.hash||page.updatedAt!==base.updated||
        heading(page,base.block)!==base.text||!page.layoutData)throw Error(changed);
    return page;
}
// Builder owns this explicit edit. No model output is interpreted as a command or a block identifier.
export async function commitHeading(base:Target,text:string,account:Account,tag:string,current:()=>boolean){
    if(!plain(text)||text===base.text)throw Error(changed);
    const page=await verified(base,account,tag,current);
    const layoutData={...page.layoutData!,content:updateComponentInTree(page.layoutData!.content,base.block,
        node=>({...node,props:{...node.props,text}}))};
    if(!current())throw Error(changed);
    const saved=await updatePage(base.page,{layoutData},base.hash,{...account,updatedAt:base.updated});
    if(!current()||saved.id!==base.page||!saved.contentHash||saved.contentHash===base.hash||!saved.updatedAt||
        heading(saved,base.block)!==text)throw Error(changed);
    const next={...base,hash:saved.contentHash,updated:saved.updatedAt,text};
    await verified(next,account,tag,current);
    if(!current())throw Error(changed);
    useBuilderStore.setState(s=>({pages:s.pages.map(p=>p.id===base.page?{...p,layoutData:saved.layoutData,
        contentHash:next.hash,updatedAt:next.updated,hasUnpublishedChanges:true}:p)}));
    return next;
}
type Session={base:Target;prompt:string;previous?:string;undo?:string};
export default function HeadingCoach({account,tag,turns,compose,busy}:{
    account:Account;tag:string;turns:Turn[];compose:(value:string)=>void;busy:boolean;
}){
    const selected=useBuilderStore(s=>s.selectedComponentId);
    const page=useBuilderStore(s=>s.currentPageId);
    const pages=useBuilderStore(s=>s.pages);
    const clean=useBuilderStore(s=>!s.isSaving&&!s.hasUnsavedChanges&&!s.editingTextNode);
    const target=clean&&page&&pages.length?selectedHeading(useBuilderStore.getState()):undefined;
    const [session,setSession]=useState<Session>();
    const [preview,setPreview]=useState('');
    const [note,setNote]=useState('');
    const lock=useRef(false),active=useRef(true);
    const [saving,setSaving]=useState(false);
    useEffect(()=>{active.current=true;return ()=>{active.current=false}},[]);
    const current=(b:Target)=>active.current&&sectionName()==='builder'&&same(selectedHeading(useBuilderStore.getState()),b);
    const run=async(fn:()=>Promise<void>)=>{
        if(lock.current||busy)return;
        lock.current=true;setSaving(true);setNote('');
        try{await fn()}catch{setSession(undefined);setPreview('');setNote(changed)}
        finally{lock.current=false;setSaving(false)}
    };
    const ask=(b:Target)=>run(async()=>{
        await verified(b,account,tag,()=>current(b));
        const prompt='Suggest two shorter headings, one per line. Keep the meaning. Heading: '+JSON.stringify(b.text);
        setSession({base:b,prompt,previous:turns.at(-1)?.id});
        compose(prompt);
    });
    const last=turns.at(-1);
    const reply=!!session && last?.role==='assistant' && last.id!==session.previous && last.outcome==='ok' &&
        turns.at(-2)?.content===session.prompt?last.content:undefined;
    const save=(s:Session,value:string)=>run(async()=>{
        const next=await commitHeading(s.base,value,account,tag,()=>current(s.base));
        setPreview('');setNote(s.undo?'Original heading restored in draft.':'Saved to draft. The live page is unchanged.');
        setSession(s.undo?undefined:{base:next,undo:s.base.text,prompt:''});
    });
    if(!selected&&!session&&!note)return null;
    const button='rounded-md border px-2 py-1 hover:bg-muted disabled:opacity-50';
    return <section className="space-y-2 rounded-lg border p-3 text-sm" aria-label="Heading coach">
        <strong>Heading coach</strong>
        {note&&<p role="status">{note}</p>}
        {!session?(target?<div><button type="button" className={button} disabled={busy||saving}
            onClick={()=>ask(target)}>Suggest shorter headings</button></div>:<p>Select a saved, plain heading to revise it.</p>):
        <>
            {!same(target,session.base)?<p role="alert">{changed}</p>:session.undo?
                <button type="button" className={button} disabled={busy||saving} onClick={()=>save(session,session.undo!)}>Undo heading edit</button>:
            <>
                <p className="break-words">{session.base.name} · Block {session.base.block}</p>
                <p>Original — {session.base.text}</p>
                {reply===undefined?<p>Send the prepared question to see suggestions here.</p>:<>
                    {alternatives(reply,session.base.text).map(t=><button type="button" key={t} className={button+' block'}
                        onClick={()=>setPreview(t)}>{t}</button>)}
                    <label className="block">Draft preview<input maxLength={140} className="mt-1 w-full rounded border bg-background p-2"
                        value={preview} onChange={e=>setPreview(e.target.value)}/></label>
                    <h2 className="break-words text-lg font-semibold">{preview}</h2>
                    <button type="button" className={button+' bg-primary text-primary-foreground'} disabled={busy||saving||
                        !plain(preview)||preview.length>=session.base.text.length} onClick={()=>save(session,preview)}>Apply to draft</button>
                </>}
            </>}
            <button type="button" className={button} disabled={saving} onClick={()=>{setSession(undefined);setPreview('');setNote('')}}>
                {session.undo?'Done':'Discard'}</button>
        </>}
    </section>;
}
