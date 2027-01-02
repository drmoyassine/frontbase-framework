import {availability,publicCards,relevant,type Card} from './Board';
import React, {useState} from 'react';
import { Link } from 'react-router-dom';
import {field,request} from './transport';
import { Button } from '@/components/ui/button';

export type Item={id:string; title:string; category:string; opened:string; state:string; priority?:string;
    tags?:string; assignee?:string; firstReply?:string; resolved?:string};
export type Ticket=Item & {version:number; update?:{title:string;stage:string;note?:string}; source?:string; scope?:string; issue?:number; card?:string; duplicate?:string;
    diagnostics?:{text:string;until:number}; history:{at:string; action:string; staff:boolean; internal?:boolean; body:string; delivery?:string}[]};
export type Inbox={staff:boolean;me:string;tickets:Item[]};
export type Category='Bug'|'Feature'|'Question'|'Account';
export type Intent={type:'report';category:Category;body:string}|{type:'mine'|'board'|'help';body:string};
export {field,request} from './transport';
export function supportIntent(text:string):Intent|null{
    if(/^(?:\/tickets\b|(?:(?:show|check|list|where are|what are) )?my (?:support )?tickets?\b)/i.test(text))return {type:'mine',body:''};
    if(/^(?:\/roadmap\b|(?:(?:show|check|search|open|view|what(?:'s| is)(?: on)?) (?:me )?)?(?:the |frontbase )?(?:roadmap|in the pipeline|release status|changelog)\b)/i.test(text))return {type:'board',body:text};
    if(/^\/help\b|\b(?:search docs|known issues|search documentation)\b/i.test(text))return {type:'help',body:text};
    const match=/^(?:\/(bug|feature|support)\b|.*?\b(?:file|submit|report|open|create|request|suggest) (?:a |an )?(bug|issue|feature|support ticket)\b)[: ]*/i.exec(text);
    if(!match)return null;
    const kind=(match[1]||match[2]).toLowerCase();
    return {type:'report',category:kind==='feature'?'Feature':kind.includes('support')?'Question':'Bug',body:text.slice(match[0].length)};
}
export function Report({kit,guest,intent,done,cancel}:{kit?:string;guest?:string;intent?:Intent;done:(t:Ticket)=>void;cancel:()=>void}){
    const initial=intent?.type==='report'?intent.body:'';
    const [category,kind]=useState<Category>(intent?.type==='report'?intent.category:'Question');
    const [title,name]=useState(initial.slice(0,80)),[body,write]=useState(initial),[consent,approve]=useState(false);
    const [diagnostics,attach]=useState(''),[review,preview]=useState(false),[error,warn]=useState(''),[busy,wait]=useState(false);
    const [id]=useState(()=>crypto.randomUUID());
    async function send(){
        if(!consent||busy||!review)return;
        wait(true);
        try{done(await request<Ticket>('new',{request:id,title,body,category,source:intent?'Workspace Agent':'Portal',consent,diagnostics:diagnostics||undefined},guest,kit));}
        catch(e){warn((e as Error).message);}finally{wait(false);}
    }
    return <section aria-label="Private report" className="space-y-3 text-sm">
        <h3 className="font-semibold">{review?'Review your report':'New private ticket'}</h3>
        <p className="text-xs text-muted-foreground">Only the fields below will be shared with support on this installation. Leave out passwords, keys and personal records. No chat history is attached.</p>
        <label className="block">Topic<select className={field} value={category} disabled={review} onChange={e=>kind(e.target.value as Category)}>
            {['Question','Bug','Feature','Account'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label className="block">Subject<input className={field} maxLength={120} readOnly={review} value={title} onChange={e=>name(e.target.value)}/></label>
        <label className="block">Details<textarea className={field} rows={4} maxLength={4000} value={body} readOnly={review} onChange={e=>write(e.target.value)}
            placeholder={category==='Bug'?'What happened? What did you expect? How can we reproduce it?':'What would help?'}/></label>
        {!review&&<div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={()=>attach('Browser '+navigator.userAgent+'\nViewport '+window.innerWidth+' × '+window.innerHeight)}>Add browser details</Button>
            <label className="cursor-pointer rounded border p-2 text-xs">Attach text file<input type="file" className="sr-only" accept=".txt,text/plain" disabled={busy} onChange={async e=>{
                const f=e.target.files?.[0];if(!f)return;
                if(f.size>8000||!f.name.endsWith('.txt'))return warn('Choose a .txt file under 8 KB.');
                wait(true);
                try{attach(await f.text());approve(false);warn('');}
                catch{warn('Could not read the text file.');}
                finally{wait(false);}
            }}/></label></div>}
        {diagnostics&&<label className="block">Optional diagnostics · visible for 24 hours<textarea className={field} rows={3} value={diagnostics} readOnly={review} onChange={e=>attach(e.target.value)}/></label>}
        {review&&<label className="flex gap-2"><input type="checkbox" checked={consent} onChange={e=>approve(e.target.checked)}/>I approve sharing these details with support.</label>}
        {error&&<p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2">
            {review?<Button disabled={!consent||busy} onClick={send}>Send report</Button>:<Button disabled={busy||!title.trim()||!body.trim()} onClick={()=>preview(true)}>Review report</Button>}
            {review&&<Button variant="outline" disabled={busy} onClick={()=>{preview(false);approve(false)}}>Edit</Button>}
            <Button variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
        </div>
    </section>;
}
export function AgentSupport({intent,close}:{intent:Intent;close:()=>void}){
    const [receipt,set]=useState<Ticket>(),[mine,load]=useState<Inbox>(),[error,warn]=useState('');
    React.useEffect(()=>{let here=true;if(intent.type==='mine')request<Inbox>('mine').then(x=>here&&load(x)).catch(()=>here&&warn('Could not load your tickets.'));
        return ()=>{here=false;};},[intent]);
    const [matches,suggest]=useState<Card[]>([]);
    React.useEffect(()=>{
        if(intent.type==='mine'||!intent.body.trim())return;
        let here=true;
        void publicCards().then(items=>{
            const pool=items.filter(x=>intent.type==='report'||(intent.type==='help')===x.article);
            const hits=relevant(pool,intent.body);
            if(here)suggest((hits.length||intent.type==='report'?hits:pool).slice(0,3));
        }).catch(()=>{});
        return ()=>{here=false};
    },[intent]);
    return <aside className="m-3 max-h-[65%] shrink-0 space-y-2 overflow-y-auto rounded-lg border bg-muted/20 p-3 text-sm" aria-label="Copilot support">
        {!receipt&&intent.type==='report'&&!intent.body&&<p>Try “my tickets”, “show the roadmap” or “report a bug” in the chat.</p>}
        {!receipt&&matches.map(x=><details className="rounded border p-2" key={x.id}>
            <summary className="cursor-pointer">{x.title} · {x.article?'Guide':x.stage}</summary>
            <p className="whitespace-pre-wrap">{x.body}</p>
            {x.releases.map(r=><p key={r.distribution}>{r.distribution} · {r.version} · {availability(r.distribution,r.version,r.action)}</p>)}
            <Link to={'/support?view='+(x.article?'help':'board')} className="underline" onClick={close}>View and follow</Link>
        </details>)}
        {receipt?<p role="status">Ticket #{receipt.id.slice(0,8)} received.</p>:intent.type==='report'?<Report intent={intent} done={set} cancel={close}/>:
        intent.type==='mine'?<><b>My tickets</b>{mine?.tickets.map(t=><p key={t.id}>{t.title} · {t.state}</p>)}{mine&&!mine.tickets.length&&<p>No tickets yet.</p>}{error}</>:<p>Browse approved updates and guidance.</p>}
        {(receipt||intent.type!=='report')&&<div className="flex gap-3">
            <Link to={'/support?view='+intent.type} onClick={close} className="underline">Open Help &amp; Support</Link>
            <button onClick={close}>Dismiss</button></div>}
    </aside>;
}
