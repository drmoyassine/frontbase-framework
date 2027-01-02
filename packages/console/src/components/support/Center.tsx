import {Metrics} from './Metrics';
import {Board,relevant,publicCards,type Card} from './Board';
import React,{useState,useEffect} from 'react';
import {Button} from '@/components/ui/button';
import {Link,useSearchParams} from 'react-router-dom';
import {field,request,Report,type Inbox,type Ticket} from './Support';
const stages=['New','Open','In progress','Waiting for customer','Waiting for engineering','Resolved','Closed','Reopened'];

export function SupportCenter({locked=false,kit}:{locked?:boolean;kit?:string}){
    const [params]=useSearchParams();
    const [tab,select]=useState(()=>!kit&&!locked&&['help','board','changes'].includes(params.get('view')||'')?params.get('view')!:'mine');
    const [mail,canVerify]=useState<boolean>();
    useEffect(()=>{
        if(!locked)return;
        let active=true;
        void fetch('/api/public/support/status',{credentials:'omit',cache:'no-store'})
            .then(async r=>r.ok&&(await r.json()).email===true).catch(()=>false)
            .then(ok=>{if(active)canVerify(ok)});
        return ()=>{active=false};
    },[locked]);
    const [guest,session]=useState<string|undefined>(locked?'':undefined);
    const [email,address]=useState(''),[code,verify]=useState(''),[sent,challenge]=useState(false);
    const [inbox,list]=useState<Inbox>(),[ticket,show]=useState<Ticket>(),[compose,start]=useState(false);
    const [busy,wait]=useState(false),[error,warn]=useState(''),[filter,search]=useState(''),[offset,page]=useState(0);
    const staff=tab==='staff';
    const prefix=staff?'staff.':'';
    async function run(task:()=>Promise<void>){
        wait(true);warn('');
        try{await task();}catch(e){warn((e as Error).message);}finally{wait(false);}
    }
    async function refresh(){
        const data=await request<Inbox>(staff?'staff.list':'mine',offset,guest,kit);
        list(data);
    }
    useEffect(()=>{if(guest!==''&&(['mine','staff'].includes(tab)||!inbox))void run(refresh);},[tab,guest,offset]);
    function navigate(next:string){show(undefined);start(false);page(0);search('');select(next);warn('');}
    function save(action:string,patch:object={}){
        if(!ticket)return;
        void run(async()=>{
            const updated=await request<Ticket>(prefix+'change',{id:ticket.id,version:ticket.version,action,...patch},guest,kit);
            show(updated);await refresh();
        });
    }
    const rows=(inbox?.tickets||[]).filter(t=>[t.title,t.id,t.state,t.category,t.tags,t.priority,t.assignee].join(' ').toLowerCase().includes(filter.toLowerCase()));
    const tabs=[['mine','My tickets'],...(!locked&&!kit?[['board','Roadmap'],['help','Knowledge base'],['changes','Changelog']]:[]),...(inbox?.staff?[['staff','Staff inbox']]:[])];
    return <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 text-foreground sm:px-7">
        <header className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold">{kit?'Project helpdesk':locked?'Account support':'Help & Support'}</h1>
            {locked&&<Link className="underline" to="/login">Back to sign in</Link>}
            {!staff&&guest!==''&&<Button disabled={busy} onClick={()=>{navigate('mine');start(true);}}>New ticket</Button>}
        </header>
        {error&&<p role="alert" className="rounded border border-red-400 p-3">{error}</p>}
        {guest===''?<section className="mx-auto max-w-md space-y-4 rounded-lg border p-6">
            <Link className="block underline" to="/forgot-password">Reset your password</Link>
            {mail===undefined?<p role="status">Checking account support…</p>:!mail?<><p>Email verification for tickets is unavailable. Sign in to contact support privately.</p>
            <Link className="block underline" to="/product-updates?view=help">Browse help and documentation</Link></>:<>
            <p>Verify your email to open a private account support request. This inbox is separate from your signed-in tickets.</p>
            <label className="block">Email<input className={field} value={email} type="email" onChange={e=>address(e.target.value)}/></label>
            <Button disabled={busy||!email} onClick={()=>run(async()=>{await request('code',email,'');challenge(true)})}>Send verification code</Button>
            {sent&&<><label className="block">Code from your email<input className={field} value={code} onChange={e=>verify(e.target.value.trim())}/></label>
            <Button disabled={busy||!code} onClick={()=>run(async()=>{const result=await request<{session:string}>('verify',code,'');session(result.session);verify('')})}>Verify email</Button></>}
            </>}
        </section>:<>
        <nav className="flex flex-wrap gap-2 border-b pb-3">{tabs.map(([value,label])=><Button key={value} variant={tab===value?'secondary':'ghost'} disabled={busy} onClick={()=>navigate(value)}>{label}</Button>)}</nav>
        {staff&&<Metrics kit={kit} revision={inbox} filter={id=>void run(async()=>show(await request<Ticket>('staff.read',id,guest,kit)))}/>}
        {!['mine','staff'].includes(tab)?<Board view={tab} key={tab} staff={inbox?.staff}/>:compose?<div className="max-w-xl rounded-lg border p-5"><Report kit={kit} guest={guest} cancel={()=>start(false)} done={t=>{start(false);show(t);void run(refresh)}}/></div>:
        <div className="grid gap-4 lg:grid-cols-[minmax(15rem,1fr)_2fr]">
            <section aria-label="Inbox" className="space-y-2">
                <input aria-label="Filter tickets" className={field} placeholder="Filter this page…" value={filter} onChange={e=>search(e.target.value)}/>
                {rows.map(t=><button key={t.id} disabled={busy} onClick={()=>run(async()=>show(await request<Ticket>(prefix+'read',t.id,guest,kit)))}
                    className={'block w-full rounded-lg border p-3 text-left text-sm hover:bg-muted '+(t.id===ticket?.id?'border-primary bg-muted':'')}>
                    <b className="block break-words">{t.title}</b>{t.state} · {t.category}
                    {staff&&<span className="block text-xs">{t.priority} · {t.assignee||'Unassigned'}</span>}</button>)}
                {!rows.length&&!busy&&<p className="text-sm text-muted-foreground">No matching tickets.</p>}
                <div className="flex gap-2">{offset>0&&<Button variant="outline" disabled={busy} onClick={()=>page(offset-50)}>Previous</Button>}
                    <Button variant="outline" disabled={busy} onClick={()=>run(refresh)}>Refresh</Button>
                    {inbox?.tickets.length===50&&<Button variant="outline" disabled={busy} onClick={()=>page(offset+50)}>Next</Button>}</div>
            </section>
            {ticket?<Thread kit={kit} queue={rows} key={ticket.id+'-'+ticket.version} t={ticket} staff={staff} save={save} busy={busy}/>:<section className="rounded-lg border p-6">
                <h2 className="font-semibold">{staff?'Review the queue':'How can we help?'}</h2>
                <p className="my-2 text-sm text-muted-foreground">Choose a ticket to view its history. Keep sensitive security reports out of ordinary tickets.</p>
                <a className="underline" href="https://github.com/drmoyassine/frontbase-framework/security/advisories/new" rel="noreferrer" target="_blank">Report a Frontbase vulnerability privately</a>
            </section>}
        </div>}
        </>}
    </main>;
}

function Thread({t,staff,save,busy,queue,kit}:{kit?:string;queue:Inbox['tickets'];t:Ticket;staff:boolean;save:(action:string,patch?:object)=>void;busy:boolean}){
    const [body,write]=useState(''),[internal,note]=useState(false);
    const [guides,setGuides]=useState<Card[]>([]);
    useEffect(()=>{
        if(!staff||kit)return;
        let current=true;
        void publicCards().then(cards=>{
            if(current)setGuides(relevant(cards.filter(c=>c.article),t.title).slice(0,2));
        }).catch(()=>{});
        return ()=>{current=false};
    },[staff,kit,t.title]);
    const similar=staff?relevant(queue.filter(q=>q.id!==t.id).map(q=>({...q,body:''})),t.title).slice(0,3):[];
    const closed=['Resolved','Closed'].includes(t.state);
    return <div className={staff?'grid gap-4 xl:grid-cols-[2fr_1fr]':''}>
    <section className="min-w-0 space-y-4 rounded-lg border p-4">
        <div><span className="text-xs text-muted-foreground">#{t.id} · {t.state}</span><h2 className="break-words text-lg font-semibold">{t.title}</h2></div>
        {t.update&&<p className="rounded border p-3 text-sm">Roadmap · {t.update.title} · {t.update.stage} {t.update.note}</p>}
        {t.history.map((entry,i)=><article key={i} className={'rounded-md p-3 text-sm '+(entry.internal?'border border-amber-500/70':'bg-muted')}>
            <b>{entry.internal?'Staff only':entry.staff?'Support':'Requester'}</b> · {entry.action} · {new Date(entry.at).toLocaleString()}
            <p className="whitespace-pre-wrap break-words">{entry.body}</p>
            {entry.delivery&&<small>Notification · {entry.delivery}</small>}
        </article>)}
        {t.diagnostics&&<details><summary>Shared diagnostics</summary><p className="whitespace-pre-wrap break-all">{t.diagnostics.text}</p>
            {!staff&&<Button variant="outline" disabled={busy} onClick={()=>save('revoke')}>Revoke diagnostics</Button>}</details>}
        {closed?<Button disabled={busy} onClick={()=>save('reopen')}>Reopen ticket</Button>:<>
            {staff&&<div className="flex flex-wrap gap-2">
                {guides.map(g=><Button key={g.id} variant="outline" disabled={busy||!!body} onClick={()=>{note(false);write(g.body)}}>Draft from guide · {g.title}</Button>)}
                <Button variant="outline" disabled={busy||!!body} onClick={()=>write('Thanks for reporting this. Could you share the steps to reproduce it and what you expected? Please leave out private data.')}>Draft follow-up</Button>
                <Button variant="outline" disabled={busy||!!body} onClick={()=>{note(true);write(t.category+' · '+t.title+'\n'+t.history.filter(h=>!h.internal).map(h=>h.body).join('\n').slice(0,3400))}}>Draft internal summary</Button>
            </div>}
            {staff&&<label><input type="checkbox" checked={internal} onChange={e=>note(e.target.checked)}/> Internal note</label>}
            <textarea className={field} rows={4} aria-label="Message" maxLength={4000} placeholder={internal?'Staff only':'Your reply'} value={body} onChange={e=>write(e.target.value)}/>
            <Button disabled={busy||!body.trim()} onClick={()=>save(internal?'note':'reply',{body})}>{internal?'Save internal note':'Send reply'}</Button>
        </>}
    </section>
    {staff&&<form className="space-y-3 rounded-lg border p-4 text-sm" onSubmit={e=>{
        e.preventDefault();
        const values=Object.fromEntries(new FormData(e.currentTarget));
        save('route',{...values,issue:Number(values.issue)||undefined,duplicate:values.duplicate||undefined,card:values.card||undefined});
    }}>
        {similar.length>0&&<details><summary>Possible duplicates on this page</summary>{similar.map(q=><p key={q.id} className="break-words">{q.title} · <code>{q.id}</code></p>)}</details>}
        <b>Ticket details</b><p className="break-all">{t.scope} · {t.source}</p>
        <label className="block">Status<select name="state" className={field} defaultValue={t.state}>{stages.map(x=><option key={x}>{x}</option>)}</select></label>
        <label className="block">Priority<select name="priority" className={field} defaultValue={t.priority}>{['Low','Normal','High','Urgent'].map(x=><option key={x}>{x}</option>)}</select></label>
        {(['assignee','tags','issue','card','duplicate'] as const).map(k=><label key={k} className="block capitalize">{k}
            <input className={field} name={k} defaultValue={t[k]} placeholder={k==='issue'?'GitHub issue number':k==='card'?'Roadmap ID':k==='duplicate'?'Ticket reference':''}/></label>)}
        <Button disabled={busy}>Save details</Button>
        {t.history.some(e=>e.delivery==='unconfigured'||e.delivery==='queued')&&<Button type="button" variant="outline" disabled={busy} onClick={()=>save('notify')}>Send pending notice</Button>}
    </form>}
    </div>;
}
