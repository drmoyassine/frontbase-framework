import {Link,useSearchParams} from 'react-router-dom';
import {isCloud} from '@/lib/edition';
import React,{useState,useEffect} from 'react';
import {Button} from '@/components/ui/button';
import {field,request} from './transport';

export type Card={id:string;version:number;title:string;body:string;category:string;article:boolean;note?:string;
    stage:string;updated:string;votes:number;voted?:boolean;following?:boolean;unread?:boolean;
    issue?:number;comments:{id:string;body:string}[];releases:{distribution:string;action:string;version:string;at:string}[]};
const columns=['Ideas','Under review','Planned','In progress','Testing','Ready for release','Released','Deferred'];
export function availability(distribution:string,version:string,action:string,
    current=import.meta.env.VITE_FRONTBASE_DISTRIBUTION as string|undefined,
    installed=import.meta.env.VITE_FRONTBASE_VERSION as string|undefined){
    if(action==='withdrawn')return 'Withdrawn';
    if(current!==distribution||!installed)return 'Installation unknown';
    if(installed===version)return 'Installed';
    const semver=/^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
    const a=semver.exec(installed),b=semver.exec(version);
    if(!a||!b)return 'Check installed version';
    for(let i=1;i<=3;i++){
        if(+a[i]<+b[i])return 'Upgrade available';
        if(+a[i]>+b[i])return 'Newer version installed';
    }
    return 'Installed';
}
export function relevant<T extends Pick<Card,'title'|'category'|'body'>>(cards:T[],text:string){
    const words=new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w=>w.length>3&&!['with','help','from','have','please','this','that','what','there','about'].includes(w)));
    return cards.map(card=>({card,score:[...words].filter(w=>(card.title+' '+card.category+' '+card.body).toLowerCase().includes(w)).length}))
        .filter(m=>m.score>0).sort((a,b)=>b.score-a.score).map(m=>m.card);
}
export async function publicCards():Promise<Card[]>{
    const res=await fetch('/api/public/support/board',{credentials:'omit',cache:'no-store'});
    if(!res.ok)throw Error('Public updates unavailable.');
    return res.json();
}
export function Board({view,staff=false,anonymous=false,kit}:{view:string;kit?:string;staff?:boolean;anonymous?:boolean}){
    const [cards,update]=useState<Card[]>([]),[filter,search]=useState(''),[error,warn]=useState('');
    const [busy,wait]=useState(false),[selected,pick]=useState(''),[followed,follow]=useState(false);
    const [pending,moderation]=useState<{id:string;version:number;body:string;card:string}[]>([]);
    const [status,tell]=useState('');
    async function refresh(op?:string,input?:unknown){
        if(busy)return;
        wait(true);warn('');tell('');
        try{
            if(op)await request(op,input,undefined,kit);
            update(await (anonymous?publicCards():request<Card[]>('board',undefined,undefined,kit)));
            if(staff)moderation(await request('staff.pending',undefined,undefined,kit));
            if(op)tell(op==='comment'?'Comment submitted for review.':'Saved.');
        }catch(e){warn((e as Error).message);}finally{wait(false);}
    }
    useEffect(()=>{void refresh()},[anonymous,staff]);
    const shown=cards.filter(c=>(view==='help'?c.article:!c.article)&&(view!=='changes'||c.releases.length)&&
        (!followed||c.following)&&[c.title,c.category,c.body].join(' ').toLowerCase().includes(filter.toLowerCase()));
    const lanes=view==='board'?columns:['Updates'];
    const current=shown.find(c=>c.id===selected);
    const change=(c:Card,values:object)=>refresh('staff.curate',{id:c.id,version:c.version,approved:true,...values});
    return <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
            <input className={field+' max-w-sm'} type="search" value={filter} aria-label="Search updates" placeholder="Search by keyword or category" onChange={e=>search(e.target.value)}/>
            {!anonymous&&<label><input type="checkbox" checked={followed} onChange={e=>follow(e.target.checked)}/> Following</label>}
            <Button variant="outline" disabled={busy} onClick={()=>refresh()}>Refresh</Button>
        </div>
        {error&&<p role="alert">{error}</p>}{status&&<p role="status">{status}</p>}
        {staff&&<details className="rounded-lg border p-4"><summary className="cursor-pointer font-semibold">Product moderation · {pending.length} pending</summary>
            <form className="mt-3 max-w-xl space-y-2" onSubmit={e=>{
                e.preventDefault();const f=new FormData(e.currentTarget);
                void refresh('staff.post',{title:f.get('title'),body:f.get('body'),category:f.get('category'),issue:Number(f.get('issue'))||undefined,article:view==='help',approved:true});
            }}>
                <input name="title" aria-label="Public title" className={field} required maxLength={100} placeholder="Public title"/>
                <input name="category" aria-label="Category" className={field} required maxLength={40} placeholder="Category"/>
                <input name="issue" aria-label="GitHub issue" className={field} type="number" min={1} placeholder="GitHub issue number (staff only)"/>
                <textarea name="body" aria-label="Reviewed content" className={field} required maxLength={2400} placeholder="Reviewed content"/>
                <label className="block"><input type="checkbox" required/> Reviewed for public release. No private information.</label>
                <Button disabled={busy}>Publish {view==='help'?'article':'idea'}</Button>
            </form>
            {pending.map(c=><article key={c.id} className="mt-3 space-y-2 rounded border p-3">
                <b>{cards.find(x=>x.id===c.card)?.title}</b><p>{c.body}</p>
                {[true,false].map(approve=><Button key={String(approve)} variant="outline" disabled={busy} onClick={()=>refresh('staff.moderate',{id:c.id,version:c.version,approve})}>{approve?'Approve publicly':'Reject'}</Button>)}
            </article>)}
        </details>}
        {!shown.length&&!busy&&!error&&<p className="text-muted-foreground">No published items match this view.</p>}
        <div className={view==='board'?'flex snap-x gap-3 overflow-x-auto pb-4':'grid gap-3'}>
        {lanes.map(l=>{
            const group=shown.filter(c=>view!=='board'||c.stage===l);
            return <section key={l} className={view==='board'?'w-64 shrink-0 snap-start space-y-3 rounded-lg bg-muted/50 p-3':'grid gap-3 sm:grid-cols-2'}>
                {view==='board'&&<h3 className="flex justify-between font-medium">{l}<span>{group.length}</span></h3>}
                {group.map(c=><button key={c.id} onClick={()=>pick(c.id)} aria-pressed={c.id===selected}
                    className="space-y-2 break-words rounded-md border bg-background p-3 text-left text-sm hover:border-primary aria-pressed:border-primary">
                    <small className="text-muted-foreground">{c.category}{c.unread?' · New update':''}</small>
                    <strong className="block">{c.title}</strong>
                    <span className="block line-clamp-3">{c.note||c.body}</span>
                    {view==='board'&&<span className="block text-xs">{c.votes} votes · {c.comments.length} comments</span>}
                    {c.releases.map(r=><span key={r.distribution} className="block text-xs">{r.distribution} · {r.version} · {r.action}</span>)}
                </button>)}
            </section>;
        })}
        </div>
        {current&&<article className="space-y-3 break-words rounded-lg border p-5 text-sm" key={current.id+'-'+current.version}>
            <h2 className="text-lg font-semibold">{current.title}</h2><p className="whitespace-pre-wrap">{current.body}</p>
            {current.note&&<p>{current.note}</p>}
            {current.releases.map(r=><p key={r.distribution}>{r.distribution} · {r.version} · {r.action} · {new Date(r.at).toLocaleDateString()} · {availability(r.distribution,r.version,r.action)}</p>)}
            {!!current.releases.length&&<p>Check the version of your installation separately. Pinned deployments upgrade independently.</p>}
            {!anonymous&&<div className="flex flex-wrap gap-2">
                {['vote','follow','read'].map(k=>k==='read'&&!current.unread?null:<Button key={k} variant="outline" disabled={busy} onClick={()=>refresh('react',{
                    card:current.id,vote:k==='vote'?!current.voted:!!current.voted,follow:k==='follow'?!current.following:!!current.following
                })}>{k==='read'?'Mark read':k==='vote'?current.voted?'Remove vote':'Upvote':current.following?'Unfollow':'Follow updates'}</Button>)}
            </div>}
            {current.comments.map(c=><p key={c.id} className="rounded border p-3">{c.body}</p>)}
            {!anonymous&&<form onSubmit={e=>{e.preventDefault();void refresh('comment',{card:current.id,body:new FormData(e.currentTarget).get('body')})}}>
                <textarea className={field} name="body" required aria-label="Public comment" maxLength={2400} placeholder="Public after review. Leave out personal details."/>
                <Button disabled={busy} variant="outline">Submit comment for review</Button>
            </form>}
            {staff&&<details><summary className="cursor-pointer">Manage publication</summary>
                <p>Card ID · {current.id} · Issue {current.issue??'unlinked'}</p>
                <form className="space-y-2" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);
                    void change(current,{stage:f.get('stage')||undefined,merge:f.get('merge')||undefined,note:f.get('note')||undefined,issue:Number(f.get('issue'))||undefined,hide:f.has('hide')||undefined});
                }}>
                    <select className={field} name="stage" aria-label="Move card"><option value="">Keep status</option>{columns.filter(x=>['Ideas','Under review','Planned','Deferred'].includes(x)).map(x=><option key={x}>{x}</option>)}</select>
                    <input className={field} name="issue" aria-label="Link issue number" type="number" min={1} placeholder="Link issue before work begins"/>
                    <input className={field} name="merge" aria-label="Merge into" placeholder="Merge into card ID"/>
                    <textarea className={field} name="note" aria-label="Public release note" placeholder="Reviewed public release note"/>
                    <label><input type="checkbox" name="hide"/> Unpublish</label>
                    <label className="block"><input required type="checkbox"/> Confirm public change</label>
                    <Button disabled={busy}>Apply change</Button>
                </form>
            </details>}
        </article>}
    </div>;
}
export function PublicSupport(){
    const [params,setParams]=useSearchParams();
    const key=params.get('view');
    const view=key==='changes'||key==='help'?key:'board';
    const select=(value:string)=>setParams(value==='board'?{}:{view:value});
    const repo='https://github.com/drmoyassine/frontbase-framework';
    return <main className="mx-auto max-w-7xl space-y-4 p-6"><h1 className="text-2xl font-semibold">{view==='help'?'Help & Support':view==='changes'?'Changelog':'Product roadmap'}</h1>
        <div className="flex flex-wrap items-center gap-4 text-sm">
            <Link className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground" to={'/support?view='+view}>{view==='help'?'Open a private ticket':'Vote and follow updates'}</Link>
            {isCloud()&&<Link className="underline" to="/account-support">Can't sign in?</Link>}
            <a className="underline" href={repo+'/blob/main/'+(view==='help'?'docs/README.md':view==='changes'?'CHANGELOG.md':'ROADMAP.md')}>{view==='help'?'Documentation':view==='changes'?'Release history':'Framework roadmap'}</a>
            {view==='help'&&<><a className="underline" href={repo+'/issues'}>GitHub issues</a><a className="underline" href={repo+'/security/advisories/new'}>Report a vulnerability privately</a></>}
        </div>
        <nav className="flex flex-wrap gap-2">{[['board','Roadmap'],['changes','Changelog'],['help','Knowledge base']].map(([v,label])=>
            <Button key={v} variant={view===v?'secondary':'outline'} onClick={()=>select(v)}>{label}</Button>)}</nav>
        <Board key={view} view={view} anonymous/>
    </main>;
}
