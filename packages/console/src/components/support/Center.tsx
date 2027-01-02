import React,{useState,useEffect} from 'react';
import {Button} from '@/components/ui/button';
import {Link,useSearchParams} from 'react-router-dom';
import {field,request,Report,type Inbox,type Ticket} from './Support';
const stages=['New','Open','In progress','Waiting for customer','Waiting for engineering','Resolved','Closed','Reopened'];

export function SupportCenter({locked=false}:{locked?:boolean}){
    const [params]=useSearchParams();
    const [tab,select]=useState('mine');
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
        const data=await request<Inbox>(staff?'staff.list':'mine',offset,guest);
        list(data);
    }
    useEffect(()=>{if(guest!==''&&['mine','staff'].includes(tab))void run(refresh);},[tab,guest,offset]);
    function navigate(next:string){show(undefined);start(false);page(0);search('');select(next);warn('');}
    function save(action:string,patch:object={}){
        if(!ticket)return;
        void run(async()=>{
            const updated=await request<Ticket>(prefix+'change',{id:ticket.id,version:ticket.version,action,...patch},guest);
            show(updated);await refresh();
        });
    }
    const rows=(inbox?.tickets||[]).filter(t=>[t.title,t.id,t.state,t.category,t.tags,t.priority,t.assignee].join(' ').toLowerCase().includes(filter.toLowerCase()));
    const tabs=[['mine','My tickets'],...(inbox?.staff?[['staff','Staff inbox']]:[])];
    return <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 text-foreground sm:px-7">
        <header className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold">{locked?'Account support':'Help & Support'}</h1>
            {locked&&<Link className="underline" to="/login">Back to sign in</Link>}
            {!staff&&guest!==''&&<Button disabled={busy} onClick={()=>{navigate('mine');start(true);}}>New ticket</Button>}
        </header>
        {error&&<p role="alert" className="rounded border border-red-400 p-3">{error}</p>}
        {guest===''?<section className="mx-auto max-w-md space-y-4 rounded-lg border p-6">
            <p>Verify your email to open a private account support request. This inbox is separate from your signed-in tickets.</p>
            <label className="block">Email<input className={field} value={email} type="email" onChange={e=>address(e.target.value)}/></label>
            <Button disabled={busy||!email} onClick={()=>run(async()=>{await request('code',email,'');challenge(true)})}>Send verification code</Button>
            {sent&&<><label className="block">Code from your email<input className={field} value={code} onChange={e=>verify(e.target.value.trim())}/></label>
            <Button disabled={busy||!code} onClick={()=>run(async()=>{const result=await request<{session:string}>('verify',code,'');session(result.session);verify('')})}>Verify email</Button></>}
        </section>:<>
        <nav className="flex flex-wrap gap-2 border-b pb-3">{tabs.map(([value,label])=><Button key={value} variant={tab===value?'secondary':'ghost'} disabled={busy} onClick={()=>navigate(value)}>{label}</Button>)}</nav>
        {compose?<div className="max-w-xl rounded-lg border p-5"><Report guest={guest} cancel={()=>start(false)} done={t=>{start(false);show(t);void run(refresh)}}/></div>:
        <div className="grid gap-4 lg:grid-cols-[minmax(15rem,1fr)_2fr]">
            <section aria-label="Inbox" className="space-y-2">
                <input aria-label="Filter tickets" className={field} placeholder="Filter this page…" value={filter} onChange={e=>search(e.target.value)}/>
                {rows.map(t=><button key={t.id} disabled={busy} onClick={()=>run(async()=>show(await request<Ticket>(prefix+'read',t.id,guest)))}
                    className={'block w-full rounded-lg border p-3 text-left text-sm hover:bg-muted '+(t.id===ticket?.id?'border-primary bg-muted':'')}>
                    <b className="block break-words">{t.title}</b>{t.state} · {t.category}
                    {staff&&<span className="block text-xs">{t.priority} · {t.assignee||'Unassigned'}</span>}</button>)}
                {!rows.length&&!busy&&<p className="text-sm text-muted-foreground">No matching tickets.</p>}
                <div className="flex gap-2">{offset>0&&<Button variant="outline" disabled={busy} onClick={()=>page(offset-50)}>Previous</Button>}
                    <Button variant="outline" disabled={busy} onClick={()=>run(refresh)}>Refresh</Button>
                    {inbox?.tickets.length===50&&<Button variant="outline" disabled={busy} onClick={()=>page(offset+50)}>Next</Button>}</div>
            </section>
            {ticket?<Thread key={ticket.id+'-'+ticket.version} t={ticket} staff={staff} save={save} busy={busy}/>:<section className="rounded-lg border p-6">
                <h2 className="font-semibold">{staff?'Review the queue':'How can we help?'}</h2>
                <p className="my-2 text-sm text-muted-foreground">Choose a ticket to view its history. Keep sensitive security reports out of ordinary tickets.</p>
                <a className="underline" href="https://github.com/drmoyassine/frontbase-framework/security/advisories/new" rel="noreferrer" target="_blank">Report a Frontbase vulnerability privately</a>
            </section>}
        </div>}
        </>}
    </main>;
}

function Thread({t,staff,save,busy}:{t:Ticket;staff:boolean;save:(action:string,patch?:object)=>void;busy:boolean}){
    const [body,write]=useState(''),[internal,note]=useState(false);
    const closed=['Resolved','Closed'].includes(t.state);
    return <div className={staff?'grid gap-4 xl:grid-cols-[2fr_1fr]':''}>
    <section className="min-w-0 space-y-4 rounded-lg border p-4">
        <div><span className="text-xs text-muted-foreground">#{t.id} · {t.state}</span><h2 className="break-words text-lg font-semibold">{t.title}</h2></div>
        {t.history.map((entry,i)=><article key={i} className={'rounded-md p-3 text-sm '+(entry.internal?'border border-amber-500/70':'bg-muted')}>
            <b>{entry.internal?'Staff only':entry.staff?'Support':'Requester'}</b> · {entry.action} · {new Date(entry.at).toLocaleString()}
            <p className="whitespace-pre-wrap break-words">{entry.body}</p>
            {entry.delivery&&<small>Notification · {entry.delivery}</small>}
        </article>)}
        {t.diagnostics&&<details><summary>Shared diagnostics</summary><p className="whitespace-pre-wrap break-all">{t.diagnostics.text}</p>
            {!staff&&<Button variant="outline" disabled={busy} onClick={()=>save('revoke')}>Revoke diagnostics</Button>}</details>}
        {closed?<Button disabled={busy} onClick={()=>save('reopen')}>Reopen ticket</Button>:<>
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
