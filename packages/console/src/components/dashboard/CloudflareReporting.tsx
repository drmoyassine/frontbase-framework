import React,{useState} from 'react';
import {Button} from '@/components/ui/button';
import type {ReportingStatus} from './reportingCatalog';
import {HelpLabel} from '@/components/ui/context-help';
import {useEdgeProviders} from '@/hooks/useEdgeInfrastructure';
import {ConnectProviderDialog} from './settings/shared/ConnectProviderDialog';

type Option={id:string;name:string};
type Inventory={accounts:Option[];account?:string;zones:Option[];workers:string[];suggested?:string;warnings:string[]};
type Review={checks:Record<string,string>;inventory:Inventory|null};
type Props={review:(body:object)=>Promise<Review>;status:ReportingStatus;initial?:string;tokenOnly?:boolean;busy:boolean;
 discover:(body:object)=>Promise<Inventory>;connect:(form?:HTMLFormElement)=>Promise<void>};
const input='mt-1 block w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm';
const muted='text-xs leading-5 text-muted-foreground';
const blank={account:'',zone:'',worker:'',host:''};

export function CloudflareReporting({status,initial,tokenOnly=false,busy,discover,connect,review}:Props){
 const {data=[],isLoading,isError,refetch}=useEdgeProviders();
 const providers=data.filter(p=>p.provider==='cloudflare'&&p.is_active);
 const sameNames=providers.some((p,i)=>providers.some((other,j)=>i!==j&&other.name===p.name));
 const [manual,setManual]=useState(tokenOnly),[selected,pick]=useState(initial??status.connection??'');
 const source=providers.find(p=>p.id===(selected||(providers.length===1?providers[0]?.id:'')));
 const [dialog,show]=useState<'add'|'edit'>(),[pending,wait]=useState(false);
 const [inventory,setInventory]=useState<Inventory>(),[form,set]=useState(blank),[error,say]=useState('');
 const blocked=pending||busy;
 const linked=!!status.host;
 const current=providers.find(p=>p.id===status.connection);
 const field=(key:keyof typeof blank,title:string,hint:string)=> <label className="block text-sm min-w-0">{title}
    <input className={input} name={key} required placeholder={hint} value={form[key]} autoComplete="off"
     onChange={e=>{if(key==='account'||key==='zone')clearReview();set({...form,[key]:e.target.value.trim()})}}/></label>;
 const [report,record]=useState<Review>(),[reviewError,fail]=useState('');
 function clearReview(){record(undefined);fail('')}
 async function checkAccess(){
    if(blocked||!linked&&(!source||manual))return;
    wait(true);clearReview();
    try{
        const next=await review(linked?{current:true}:{connection:source!.id,account:form.account||undefined,zone:form.zone||undefined});
        record(next);
        if(!linked&&next.inventory&&!inventory)fill(next.inventory);
    }catch(e){fail((e as Error).message)}finally{wait(false)}
 }
 function fill(items:Inventory,zone?:string){
    const host=window.location.hostname;
    const sites=items.zones;
    const exact=sites.filter(s=>host===s.name||host.endsWith('.'+s.name));
    const site=zone?sites.find(s=>s.id===zone):exact.length===1?exact[0]:sites.length===1?sites[0]:undefined;
    const hostname=site&&(site.name===host||host.endsWith('.'+site.name))?host:site?.name??'';
    setInventory(items);
    set({account:items.account??'',zone:site?.id??'',host:hostname,
        worker:items.suggested&&hostname===site?.name?items.suggested:items.workers.length===1?items.workers[0]!:''});
 }
 function reset(){clearReview();setInventory(undefined);set(blank);say('')}
 async function scan(account?:string,zone?:string){
    if(!source)return;
    wait(true);clearReview();say('');
    try{
        const items=await discover({connection:source.id,account,zone});
        fill(items,zone);
    }catch(e){reset();say((e as Error).message)}finally{wait(false)}
 }
 const missing=linked&&status.connection&&!isLoading&&(!current||status.reconnect);
 const edit=linked?current:source;
 const choose=(title:string,choices:Option[],key:'account'|'zone'|'worker')=>
    <label className="block text-sm min-w-0">{title}
      <select className={input} name={key} value={form[key]} required onChange={e=>{
          const v=e.target.value;
          if(key==='worker')set({...form,worker:v});
          else if(key==='account')void scan(v);
          else void scan(form.account,v);
      }}>
        <option disabled value="">Select {title.toLowerCase()}</option>
        {choices.map(o=><option key={o.id} value={o.id}>{o.name}{key==='account'&&o.name!==o.id?' · '+o.id.slice(-6):''}</option>)}
      </select>
    </label>;
 return <section className="rounded-xl border bg-card p-4 space-y-3 min-w-0">
  <div className="flex items-center justify-between gap-2 flex-wrap">
    <h3 className="font-semibold"><HelpLabel label="Cloudflare Analytics" text="Use an existing account for read-only reports. This does not enable tracking or grant deployment access."/></h3>
    <span className="rounded-md bg-muted px-2 py-1 text-xs">{missing?'Reconnect required':linked?'Linked':'Not linked'}</span>
  </div>
  {linked?<div className="space-y-3">
    <p className="break-all text-sm">{status.host} · {status.worker}</p>
    <p className={muted}>{status.connection?status.label||'Linked account unavailable':'Dedicated analytics token'} · Disconnecting reports leaves infrastructure unchanged.</p>
    {missing&&<p role="alert">Restore the original account or disconnect reporting and select another account.</p>}
    <Button variant="outline" type="button" disabled={blocked} onClick={()=>void connect()}>Disconnect reporting</Button>
  </div>:<form onSubmit={e=>{e.preventDefault();void connect(e.currentTarget)}}>
   <fieldset className="space-y-3 min-w-0" disabled={blocked}>
    {!initial&&!tokenOnly&&<div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
     {['Connected account','Read-only token'].map((s,i)=><Button key={s} type="button" variant={manual===!!i?'secondary':'ghost'}
         aria-pressed={manual===!!i} size="sm" onClick={()=>{reset();setManual(!!i)}}>{s}</Button>)}
    </div>}
    {manual?<p className={muted}>For reporting only, use a token with Account Analytics Read and Zone Analytics Read limited to your account and zone.</p>:<>
     <p className={muted}>Reuse an encrypted Cloudflare connection. Only the selected site and Worker will be used for reports.</p>
     {isError?<Button type="button" variant="outline" onClick={()=>void refetch()}>Retry account list</Button>:isLoading?<p role="status">Loading accounts…</p>:initial&&source?
      <input type="hidden" name="connection" value={source.id}/>:providers.length?
      <label className="block text-sm">Cloudflare connection
       <select className={input} name="connection" required value={source?.id??''} onChange={e=>{reset();pick(e.target.value)}}>
        <option value="" disabled>Choose a connection</option>
        {providers.map(p=><option key={p.id} value={p.id}>{p.name}{sameNames?' · '+p.id.slice(-8):''}</option>)}
       </select>
      </label>:<p className="text-sm">No active Cloudflare accounts yet.</p>}
     {sameNames&&!initial&&<p className={muted}>Multiple saved connections share a name. Match the ID ending with the provider card below. Reconnect the entry you use to keep its links.</p>}
     {initial&&!source&&!isLoading&&<p role="alert">The selected connection is unavailable. Refresh the list or choose another connection.</p>}
     <div className="flex flex-wrap gap-2">
      {source&&<Button type="button" variant="outline" onClick={()=>void scan()}>{pending?'Checking…':inventory?'Refresh resources':'Find sites and Workers'}</Button>}
      <Button type="button" variant="outline" onClick={()=>show('add')}>{providers.length?'Add a different account':'Add Cloudflare account'}</Button>
      <Button type="button" variant="outline" onClick={()=>void refetch()}>Refresh list</Button>
     </div>
     {error&&<p role="alert" className="text-sm">{error}</p>}
          {source&&error&&<button type="button" className="underline text-xs" onClick={()=>{say('');setInventory({accounts:[],zones:[],workers:[],warnings:[]})}}>Enter resource details manually</button>}
     {inventory?.warnings.map((w,i)=><p key={i} className={muted}>{w}</p>)}
    </>}
    {(manual||inventory&&source)&&<>
     {inventory?.accounts.length?choose('Account',inventory.accounts,'account'):field('account','Account ID','32 hexadecimal characters')}
     {(!inventory?.accounts.length||form.account)&&<>
       {inventory?.zones.length?choose('Zone',inventory.zones,'zone'):field('zone','Zone ID','32 hexadecimal characters')}
       {field('host','Site hostname','example.org')}
       {inventory?.workers.length?choose('Worker',inventory.workers.map(id=>({name:id,id})),'worker'):field('worker','Worker name','example-app')}
       {inventory&&<button type="button" className="underline text-xs" onClick={()=>setInventory({...inventory,accounts:[],zones:[],workers:[]})}>Enter resource details manually</button>}
       {manual&&<label className="block text-sm">Analytics token<input required type="password" className={input} name="token" autoComplete="off"/></label>}
       {inventory?.suggested&&inventory.suggested===form.worker&&inventory.zones.some(s=>s.id===form.zone&&s.name===form.host)&&<p className={muted}>Matched the published Cloudflare route.</p>}
       <p className={muted}>Confirm the hostname and Worker before connecting. Both analytics permissions will be tested.</p>
       <Button type="submit">{busy?'Checking access…':'Check and connect'}</Button>
     </>}
    </>}
   </fieldset>
  </form>}
  <details className="rounded-lg border bg-background p-3 text-sm" onToggle={e=>{
    if(e.currentTarget.open&&!blocked&&!report&&!reviewError&&(linked||source&&!manual))void checkAccess();
  }}>
   <summary className="cursor-pointer font-medium">Review &amp; upgrade permissions</summary>
   <div className="mt-3 space-y-3">
    <p className={muted}>Checking access only reads Cloudflare. It won’t change your permissions, tracking or deployment.</p>
    {!linked&&!source&&!manual&&<p>Select a connection or add your existing Cloudflare account above. A deployment login alone does not authorize this project.</p>}
    {!!report&&<div role="status" className="space-y-2">
      {Object.entries(report.checks).map(([label,value])=><div key={label} className="flex flex-wrap items-center justify-between gap-1">
        <span>{label}</span><span className="rounded bg-muted px-2 py-1 text-xs">{value}</span>
      </div>)}
      {report.inventory&&<p className={muted}>Visible resources · {report.inventory.accounts.length} accounts · {report.inventory.zones.length} zones · {report.inventory.workers.length} Workers</p>}
      {report.inventory?.warnings.map((w,i)=><p key={i} className={muted}>{w}</p>)}
      {Object.values(report.checks).includes('Select a resource')&&<p className={muted}>Choose the account and zone above, then check again.</p>}
    </div>}
    {reviewError&&<p role="alert">{reviewError}</p>}
    <p className={muted}>Reports need Account Analytics Read and Zone Analytics Read. For discovery include Account Settings Read, Zone Read, Workers Scripts Read and Workers Routes Read. Limit access to your account and site.</p>
    {report&&Object.values(report.checks).some(v=>v==='Check access or resource'||v==='Access denied')&&<p role="alert">Confirm the selected site. If access is missing, reconnect the same account and allow both analytics reads, then check again.</p>}
    <p className={muted}>For an API token, update its permissions in Cloudflare and check again. For OAuth, reconnect and approve the requested scopes. Only scopes configured by your host are available. A shared credential change affects all its uses.</p>
    <div className="flex flex-wrap items-center gap-3">
     {(linked||source&&!manual)&&<Button type="button" disabled={blocked} variant="outline" size="sm" onClick={()=>void checkAccess()}>{pending?'Checking…':'Check again'}</Button>}
     {edit&&!manual&&<Button type="button" disabled={blocked} variant="outline" size="sm" onClick={()=>show('edit')}>Reconnect account</Button>}
     <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer" className="underline text-xs">Manage Cloudflare tokens</a>
    </div>
   </div>
  </details>
  {dialog&&<ConnectProviderDialog provider="cloudflare" reporting open onOpenChange={o=>{if(!o)show(undefined)}}
    editProvider={dialog==='edit'?edit:undefined} onConnected={id=>{show(undefined);reset();pick(id);void refetch()}}/>}
 </section>
}
