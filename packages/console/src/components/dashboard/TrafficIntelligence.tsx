import React,{useEffect,useState,useRef} from 'react';
import {CloudflareReporting} from './CloudflareReporting';
import {reportingSources,reportingPath,reportingProviders,type ReportingStatus} from './reportingCatalog';
import {getApiBase} from '@/lib/edition';
import {HelpLabel} from '@/components/ui/context-help';
import {Button} from '@/components/ui/button';

const panel='rounded-xl border bg-card p-4 space-y-3 min-w-0';
const muted='text-sm text-muted-foreground';
const input='mt-1 block min-w-0 w-full rounded-md border bg-background px-3 py-2 text-sm';
async function request(path:string,method='GET',body?:unknown){
 const response=await fetch(getApiBase()+'/api/visitors/'+path,{method,credentials:'same-origin',cache:'no-store',
  headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
 const data=await response.json().catch(()=>null);
 if(!response.ok||!data)throw Error(data?.detail||'Unable to load this resource. Check your permissions and connection.');
 return data;
}
export function ReportingHealth({status:all,provider}:{status:ReportingStatus;provider?:'google'|'cloudflare'}){
 const status=provider==='google'?{...all,host:undefined,cloudflareRenewal:false}:
    provider==='cloudflare'?{...all,property:undefined,site:undefined}:all;
 const [result,set]=useState<string[]>([]), [checking,busy]=useState(false);
 const targets=[...(status.host?['cloudflare']:[]),...(status.property?['analytics']:[]),...(status.site?['search']:[])];
 if(!targets.length)return null;
 async function check(){
   busy(true);set([]);
   try{
     const lines:string[]=[];
     for(const kind of targets){
       const service=kind==='cloudflare'?'Cloudflare':kind==='analytics'?'Google Analytics':'Search Console';
       try{
         await request('providers/read/'+kind+'?days=1&verify=1');
         lines.push(service+' · Report access verified');
       }catch(error){lines.push(service+' · '+(error as Error).message)}
     }
     set(lines);
   }finally{busy(false)}
 }
 return <div className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm">
   <span className="font-medium">Reporting access</span>
   <span className={muted}>{[status.cloudflareRenewal&&'Cloudflare',(status.property||status.site)&&'Google'].filter(Boolean).join(' and ')||'Manual credentials'}
    {status.cloudflareRenewal||status.property||status.site?' · Access renews when reports load.':' · Update tokens with your provider.'}</span>
   <Button type="button" variant="outline" size="sm" className="ml-auto" disabled={checking} onClick={check}
     title="Read one day from the linked services on this card without enabling visitor tracking.">{checking?'Checking…':'Check reporting access'}</Button>
   <div role="status" className="basis-full empty:hidden">{result.map(line=><p key={line}>{line}</p>)}</div>
 </div>;
}

export function useReportingCapabilities(setup:boolean){
 const [status,set]=useState<ReportingStatus>({}),[message,say]=useState(''),[busy,wait]=useState(true);
 const [ready,loaded]=useState(false);
 const setupStarted=useRef(false);
 async function refresh(){
    wait(true);
    try{set(await request('providers/status'));loaded(true)}
    catch(e){loaded(false);say((e as Error).message)}finally{wait(false)}
 }
 useEffect(()=>{
    if(setupStarted.current)return;
    setupStarted.current=true;
    let host:string|undefined;
    if(setup){
      try{
        const pending=sessionStorage.getItem('fb-cloudflare-setup');
        sessionStorage.removeItem('fb-cloudflare-setup');
        const choice=JSON.parse(pending||'null');
        if(choice?.until>Date.now()&&choice.until<=Date.now()+1800000&&typeof choice.host==='string')host=choice.host;
      }catch{/* A blocked or expired handoff leaves manual connection available. */}
    }
    void (async()=>{
      wait(true);
      try{
        if(host){
          say('Checking the deployment account, published route and reporting permissions…');
          try{
            await request('providers/cloudflare/setup','POST',{host});
            say('Cloudflare reports connected. View them in Visitors & Users.');
          }catch(e){say((e as Error).message)}
        }
        await refresh();
      }catch(e){say((e as Error).message)}finally{wait(false)}
    })();
 },[setup]);
 async function connect(form?:HTMLFormElement){
  wait(true);say('');
  try{
   const fields=form?Object.fromEntries([...new FormData(form).entries()].filter(([,v])=>v)):undefined;
   await request('providers/cloudflare',form?'POST':'DELETE',fields);
   form?.reset();
   say(form?'Connected. Reports are available in Visitors & Users.':'Disconnected. Revoke access at the provider if no longer needed.');await refresh();
  }catch(e){say((e as Error).message)}finally{wait(false)}
 }
 const cloudflare=(id?:string,manual=false)=>
   <CloudflareReporting key={JSON.stringify([id,status.host,status.connection])} initial={id} tokenOnly={manual} status={status} busy={busy}
      review={body=>request('providers/cloudflare/review','POST',body)}
      discover={body=>request('providers/cloudflare/discover','POST',body)} connect={connect}/>;
 return {status,ready,message,busy,refresh,cloudflare};

}

export type Finding={code:string;title:string;evidence:string;action:string};
export function Findings({items}:{items:Finding[]}){
 return <div className="grid gap-3 lg:grid-cols-2">{items.map(v=><article key={v.code} className={panel}>
  <h4 className="font-medium">{v.title}</h4><p className="text-sm font-medium tabular-nums">{v.evidence}</p><p className={muted}>{v.action}</p>
 </article>)}</div>
}
export function ProviderReport({days}:{days:number}){
 const [kind,select]=useState('analytics'),[path,edit]=useState('/'),[busy,wait]=useState(false),[info,say]=useState('');
 const [connections,connected]=useState<ReportingStatus>();
 const source=reportingSources.find(s=>s.reports.some(([id])=>id===kind))!;
 const linked=connections&&source.resource(connections);
 useEffect(()=>{let live=true;request('providers/status').then(s=>{if(live)connected(s)}).catch(()=>{if(live)say('Connection status unavailable')});return ()=>{live=false}},[]);
 const [result,set]=useState<{scope:string;note:string;at:string;rows:[string,number][]}>();
 const load=async()=>{
  wait(true);set(undefined);say('');
  try{set(await request('providers/read/'+kind+'?days='+days+(kind==='inspection'?'&path='+encodeURIComponent(path):'')))}
  catch(e){say((e as Error).message)}finally{wait(false)}
 };
 return <section className={panel}>
  <h3 className="font-semibold"><HelpLabel label="Provider reports" text="Native totals above count layouts. Compare external metrics independently. Reports refresh within one minute, subject to provider delay."/></h3>
  {connections&&<div className="flex flex-wrap gap-2 text-sm">
   {reportingSources.map(s=><span key={s.id} className="min-w-0 break-all rounded-md bg-muted px-3 py-2">{s.label} · {s.resource(connections)||(s.id==='cloudflare'&&connections.reconnect?'Reconnect required':'Disconnected')}</span>)}
  </div>}
  <p className={muted}>Each provider uses its own reporting window. Keep these totals separate from layout requests. Connecting reports leaves tracking unchanged.</p>
  <div className="flex gap-3 flex-wrap items-center">
   <select className={input+' sm:max-w-xs'} aria-label="Report source" value={kind} disabled={busy} onChange={e=>{select(e.target.value);set(undefined);say('')}}>
     {reportingSources.map(s=><optgroup key={s.id} label={s.label}>
       {s.reports.map(([k,label])=><option key={k} value={k}>{label}</option>)}
     </optgroup>)}
   </select>
   {kind==='inspection'&&<input aria-label="Canonical path" className={input+' sm:max-w-xs'} placeholder="/published-page/" value={path} disabled={busy} onChange={e=>{edit(e.target.value);set(undefined)}}/>}
   {linked&&<Button disabled={busy} onClick={load}>{busy?'Checking…':'Load report'}</Button>}
   <Button asChild variant={linked?'outline':'default'}><a href={reportingPath(source)}>
     {linked?'Manage':connections?'Connect':'Set up'} {reportingProviders[source.provider].name}
   </a></Button>
  </div>
  <p role="status" className={muted}>{info}</p>
  {result&&<><h4 className="break-all font-medium">{result.scope}</h4><p className={muted}>{result.note} · Retrieved {result.at}</p>
   <dl className="divide-y overflow-auto max-h-96">{result.rows.map(([k,v],i)=><div key={i} className="flex justify-between gap-3 py-2 text-sm"><dt className="break-all">{k}</dt><dd className="tabular-nums">{v.toLocaleString()}</dd></div>)}</dl>
  </>}
 </section>
}
type Audit={checkedAt:string;canonical:string;title:string;description:string;locale:string;alternates:string[];issues:string[]};
function PageAudit({revision}:{revision:number}){
 const [audit,setAudit]=useState<Audit>(),[busy,wait]=useState(false),[error,say]=useState('');
 return <section className="space-y-2">
  <h3 className="font-medium">SEO & AI discovery check</h3>
  <p className={muted}>Check a published page in its own language. This private review does not enable agent discovery or change the page.</p>
  <form className="flex flex-wrap gap-2 items-end" onSubmit={async e=>{
    e.preventDefault();
    const path=(e.currentTarget.elements.namedItem('path') as HTMLInputElement).value.trim();
    setAudit(undefined);say('');wait(true);
    try{setAudit(await request('operations','POST',{action:'audit-page',input:{revision,path}}))}
    catch(e){say((e as Error).message)}finally{wait(false)}
  }}>
   <label className="flex-1 text-sm">Published path<input className={input} required name="path" maxLength={240} placeholder="/ar/" disabled={busy} onChange={()=>{setAudit(undefined);say('')}}/></label>
   <Button disabled={busy} variant="outline">{busy?'Checking…':'Check page'}</Button>
  </form>
  {error&&<p role="alert">{error}</p>}
  {audit&&<div role="status" className="space-y-1 rounded-lg border p-3 break-words text-sm">
   <p className={muted}>Read {new Date(audit.checkedAt).toLocaleString()} · {audit.locale} · Canonical {audit.canonical}</p>
   <strong dir="auto">{audit.title}</strong><p dir="auto">{audit.description}</p>
   {!!audit.alternates.length&&<p>Language links · {audit.alternates.join(', ')}</p>}
   {audit.issues.length?<ul className="list-disc pl-5">{audit.issues.map(i=><li key={i}>{i}</li>)}</ul>:<p>No metadata issues flagged.</p>}
   <p className={muted}>Compare these facts with the visible page. Read time does not indicate when the source was edited.</p>
  </div>}
 </section>
}
type Repair={source:string;target:string;origin:string;after:number;limit:number;seen:number;served:number;until:string};
type Ops={record?:{path:string;component:string;fields:string[]};repair?:Repair;compare?:boolean;revision:number;enabled:boolean;paths:string[];tasks:boolean;origin?:string;
 automation:{budget:number;until:string|null;codes:string[]};queue:Finding[];log:{when:string;actor:string;event:string}[]};
const categories=[['availability','Server errors'],['missing','Missing pages'],['latency','Slow templates'],['discovery','SEO & AI discovery'],['referrer','Same-site referrals']] as const;
export function Operations({publication=false}:{publication?:boolean}){
 const [data,set]=useState<Ops>(),[message,say]=useState(''),[busy,wait]=useState(false),[token,reveal]=useState(''),[simulation,preview]=useState<Finding[]>([]);
 const load=async()=>{try{set(await request('operations'))}catch(e){say((e as Error).message)}};
 const action=async(name:string,patch:object={})=>{
  wait(true);say('');preview([]);reveal('');
  try{
   const r=await request('operations','POST',{action:name,input:{revision:data?.revision,...patch}});
   if(r.token)reveal(r.token);
   if(name==='simulate')preview(r.items);
   say(r.simulation?'Checked live routes. No changes applied.':r.items? r.items.length+' eligible reviews'+(name==='simulate'?' · simulation only':''):'Saved');
   if(name!=='simulate'&&!r.simulation)await load();
  }catch(e){say((e as Error).message)}finally{wait(false)}
 };
 return <details className={panel} onToggle={e=>{if(e.currentTarget.open)void load();else reveal('')}}>
  <summary className="font-semibold cursor-pointer">{publication?'Agent discovery & public sources':'Review policy & audit'}</summary>
  {data&&<div key={data.revision} className="space-y-3">{publication?<>
   <p className={muted}>Public exports include title, description, language and canonical URL. Authenticated record lookup needs a separate grant. This is separate from chat. No tool credentials, drafts or conversation history are published.</p>
   <p>{data.enabled?'Enabled on '+data.origin:'Off'}</p>
   {data.enabled&&<code className="block break-all text-xs">{data.origin}/api/frontagent/discovery/card</code>}
   <form className="space-y-3" onSubmit={e=>{
    e.preventDefault();const f=new FormData(e.currentTarget);
    if(confirm('Publish these public metadata sources on this origin and revoke any previous lookup key?'))
      void action('publish',{enabled:true,tasks:f.has('tasks'),compare:f.has('compare'),
        ...(f.has('record')&&{recordCheck:f.get('recordCheck'),record:{path:f.get('recordPath'),component:f.get('component'),fields:String(f.get('fields')).split(',').map(x=>x.trim())}}),paths:String(f.get('paths')).split('\n').map(p=>p.trim()).filter(Boolean)});
   }}>
    <label className="block text-sm">Approved public paths · one per line, up to 12<textarea required className={input} name="paths" placeholder={'/\n/ar/'} defaultValue={data.paths.join('\n')}/></label>
    <label className="flex gap-2 text-sm"><input type="checkbox" name="tasks" defaultChecked={data.tasks}/>Allow authenticated read-only field lookup</label>
    <label className="flex gap-2 text-sm"><input type="checkbox" name="compare" defaultChecked={data.compare}/>Allow two-source comparison with the lookup key. Requires authenticated lookup.</label>
    <details className="space-y-2">
     <summary className="cursor-pointer font-medium">Public record lookup</summary>
     <p className={muted}>Requires an existing anonymous, viewed-record list grant on this host. Only the specified fields of a single requested ID can be returned. Verify the grant before publishing.</p>
     <label className="block text-sm"><input type="checkbox" name="record" defaultChecked={!!data.record}/> Allow authenticated record lookup</label>
     <label className="block text-sm">Approved page path<input className={input} name="recordPath" placeholder="/directory/" defaultValue={data.record?.path}/></label>
     <label className="block text-sm">Published list component ID<input className={input} name="component" defaultValue={data.record?.component}/></label>
     <label className="block text-sm">Public record ID for verification only<input className={input} name="recordCheck" autoComplete="off"/></label>
     <label className="block text-sm">Allowed columns · up to eight<input className={input} name="fields" placeholder="title, summary" defaultValue={data.record?.fields.join(', ')}/></label>
    </details>
    <div className="flex flex-wrap gap-2"><Button disabled={busy}>Publish sources</Button>
    {data.enabled&&<Button type="button" variant="outline" disabled={busy} onClick={()=>action('publish',{enabled:false,tasks:false,paths:[]})}>Disable and clear</Button>}</div>
   </form>
   {token&&<label className="block text-sm">One-time lookup key · store securely<input className={input} type="password" readOnly value={token} onFocus={e=>e.target.select()}/></label>}
  </>:<>
   <PageAudit revision={data.revision}/>
   <p className={muted}>This policy approves private review cards only. Temporary redirects require separate authorization below. Each run uses the last seven days or the shorter retained period across all traffic. No page, tag, crawler rule or advertising budget can change through reviews.</p>
   <p className="text-sm">{data.automation.until&&Date.parse(data.automation.until)>Date.now()&&data.automation.budget?data.automation.budget+' approvals left through '+data.automation.until:'Observation only'}</p>
   <form className="space-y-3" onSubmit={e=>{
    e.preventDefault();const f=new FormData(e.currentTarget);
    void action('policy',{codes:f.getAll('codes'),budget:Number(f.get('budget')),until:new Date(Date.now()+Number(f.get('hours'))*3600000).toISOString()});
   }}>
    <div className="flex gap-4 flex-wrap">{categories.map(([code,label])=><label key={code} className="flex gap-2 text-sm"><input type="checkbox" name="codes" value={code} defaultChecked={data.automation.codes.includes(code)}/>{label}</label>)}</div>
    <div className="flex gap-3 flex-wrap"><label className="text-sm">Review limit<input name="budget" className={input} type="number" min="1" max="5" required defaultValue={data.automation.budget||1}/></label>
    <label className="text-sm">Expires in hours<input type="number" name="hours" min="1" max="168" required defaultValue="24" className={input}/></label></div>
    <Button disabled={busy}>Save review policy</Button>
   </form>
   <details className="rounded-lg border p-3">
    <summary className="font-semibold cursor-pointer">Temporary redirect for a missing page</summary>
    <p className={muted}>Applies only on {window.location.origin}. Choose one broken public path and its verified replacement. Only anonymous GET requests without cookies or query strings qualify. The target is checked on each redirect, which adds a page lookup. A restored page takes precedence.</p>
    {data.repair?<div className="space-y-2 break-all">
     <p>{data.repair.origin}{data.repair.source} → {data.repair.target}</p>
     <p>{Date.parse(data.repair.until)<=Date.now()?'Expired':data.repair.served>=data.repair.limit?'Limit reached':'Armed'} · {data.repair.seen} observed · {data.repair.served} of {data.repair.limit} redirected · expires {data.repair.until}</p>
     <Button type="button" variant="outline" disabled={busy} onClick={()=>action('stop-repair')}>Remove redirect</Button>
    </div>:<form className="space-y-3" onSubmit={e=>{
        e.preventDefault();
        const f=new FormData(e.currentTarget);
        const payload={source:f.get('source'),target:f.get('target'),after:Number(f.get('after')),limit:Number(f.get('limit')),hours:Number(f.get('hours'))};
        const arm=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='arm';
        if(!arm||confirm('Authorize a temporary 302 from '+payload.source+' to '+payload.target+' starting on eligible miss '+payload.after+' for up to '+payload.limit+' requests in '+payload.hours+' hours?'))
          void action(arm?'arm':'check-repair',payload);
    }}>
     <div className="grid gap-3 sm:grid-cols-2">
       <label className="text-sm">Missing path<input className={input} name="source" placeholder="/old/" required/></label>
       <label className="text-sm">Replacement path<input className={input} name="target" placeholder="/current/" required/></label>
     </div>
     <div className="grid gap-3 sm:grid-cols-3">
      <label className="text-sm">Start on miss<input className={input} name="after" type="number" min="1" max="100" required defaultValue="3"/></label>
      <label className="text-sm">Redirect limit<input className={input} name="limit" type="number" min="1" max="250" required defaultValue="10"/></label>
      <label className="text-sm">Hours active<input className={input} name="hours" type="number" min="1" max="168" required defaultValue="1"/></label>
     </div>
     <div className="flex flex-wrap gap-2"><Button value="check" variant="outline" disabled={busy}>Check paths</Button><Button value="arm" disabled={busy}>Approve temporary redirect</Button></div>
    </form>}
   </details>
   <p className={muted}>Stop disables reviews and any redirect immediately. Clearing also removes the private review queue.</p>
   <div className="flex flex-wrap gap-2">{[['simulate','Simulate'],['run','Run approved reviews'],['policy','Stop'],['rollback','Clear reviews and stop']].map(([key,label])=><Button key={key} variant="outline" disabled={busy} onClick={()=>action(key,key==='policy'?{budget:0,codes:[],until:null}:{})}>{label}</Button>)}</div>
   {simulation.length>0&&<><h4>Simulation</h4><Findings items={simulation}/></>}
   {data.queue.length>0&&<><h4>Open reviews</h4><Findings items={data.queue}/></>}
  </>}
  {data.log.length>0&&<details><summary className="text-sm cursor-pointer">Activity history</summary>{data.log.map((e,i)=><p key={i} className={muted}>{e.when} · {e.actor} · {e.event}</p>)}</details>}
  </div>}
  <p role="status" className={muted}>{message}</p>
 </details>
}

export function ConfirmOutcome({refresh}:{refresh:()=>void}){
 const [stage,select]=useState('qualified'),[pending,wait]=useState(false),[message,say]=useState('');
 const submit=async(e:React.FormEvent<HTMLFormElement>)=>{
  e.preventDefault();
  const form=e.currentTarget,f=new FormData(form);
  const submissionId=String(f.get('receipt')).trim();
  const outcome=stage==='won'?{stage,currency:String(f.get('currency')).toUpperCase(),amountMinor:Number(f.get('value'))}:{stage};
  if(!confirm('Record this verified CRM outcome for '+submissionId+'? A confirmed sale cannot be replaced here.'))return;
  wait(true);say('');
  try{
    await request('outcomes','POST',{submissionId,outcome});
    form.reset();select('qualified');refresh();
  }catch(e){say((e as Error).message)}finally{wait(false)}
 };
 return <details className="space-y-3">
  <summary className="font-medium cursor-pointer">Record a verified CRM outcome</summary>
  <p className={muted}>Use the original Frontbase submission ID and a result you verified in your CRM. Do not enter a name or email. Repeating an identical confirmation counts it once.</p>
  <form className="grid gap-3 sm:grid-cols-2 items-end" onSubmit={submit}>
   <label className="text-sm">Submission ID<input className={input} autoComplete="off" name="receipt" required minLength={8} maxLength={128}/></label>
   <label className="text-sm">CRM stage<select className={input} value={stage} onChange={e=>select(e.target.value)}>
    <option value="qualified">Qualified</option><option value="won">Won</option>
   </select></label>
   {stage==='won'&&<>
    <label className="text-sm">Currency code<input className={input} placeholder="USD" name="currency" pattern="[a-zA-Z]{3}" required/></label>
    <label className="text-sm">Amount in minor units<input className={input} type="number" name="value" min="0" max="100000000000" placeholder="1250 for USD 12.50" required/></label>
   </>}
   <Button disabled={pending}>Confirm outcome</Button>
  </form>
  {message&&<p role="status">{message}</p>}
 </details>;
}
