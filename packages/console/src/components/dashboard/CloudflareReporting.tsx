import React,{useState} from 'react';
import {Button} from '@/components/ui/button';
import {HelpLabel} from '@/components/ui/context-help';
import {useEdgeProviders} from '@/hooks/useEdgeInfrastructure';
import {ConnectProviderDialog} from './settings/shared/ConnectProviderDialog';

type Option={id:string;name:string};
type Inventory={accounts:Option[];account?:string;zones:Option[];workers:string[];suggested?:string;warnings:string[]};
type Props={status:Record<string,string>;initial?:string;busy:boolean;
 discover:(body:object)=>Promise<Inventory>;connect:(form?:HTMLFormElement)=>Promise<void>};
const input='mt-1 block w-full min-w-0 rounded-md border bg-background px-3 py-2 text-sm';
const muted='text-xs leading-5 text-muted-foreground';
const blank={account:'',zone:'',worker:'',host:''};

export function CloudflareReporting({status,initial,busy,discover,connect}:Props){
 const {data=[],isLoading,isError,refetch}=useEdgeProviders();
 const providers=data.filter(p=>p.provider==='cloudflare'&&p.is_active);
 const [manual,setManual]=useState(false),[selected,pick]=useState(initial??status.connection??'');
 const source=providers.find(p=>p.id===(selected||(providers.length===1?providers[0]?.id:'')));
 const [dialog,show]=useState<'add'|'edit'>(),[pending,wait]=useState(false);
 const [inventory,setInventory]=useState<Inventory>(),[form,set]=useState(blank),[error,say]=useState('');
 const blocked=pending||busy;
 const linked=!!status.host;
 const current=providers.find(p=>p.id===status.connection);
 const field=(key:keyof typeof blank,title:string,hint:string)=> <label className="block text-sm min-w-0">{title}
    <input className={input} name={key} required placeholder={hint} value={form[key]} autoComplete="off"
     onChange={e=>set({...form,[key]:e.target.value.trim()})}/></label>;
 function reset(){setInventory(undefined);set(blank);say('')}
 async function scan(account?:string,zone?:string){
    if(!source)return;
    wait(true);say('');
    try{
        const items=await discover({connection:source.id,account,zone});
        const host=window.location.hostname;
        const sites=items.zones;
        const exact=sites.filter(s=>host===s.name||host.endsWith('.'+s.name));
        const site=zone?sites.find(s=>s.id===zone):exact.length===1?exact[0]:sites.length===1?sites[0]:undefined;
        const hostname=site&&(site.name===host||host.endsWith('.'+site.name))?host:site?.name??'';
        setInventory(items);
        set({account:items.account??'',zone:site?.id??'',host:hostname,
            worker:items.suggested&&hostname===site?.name?items.suggested:items.workers.length===1?items.workers[0]!:''});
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
    <Button variant="outline" type="button" disabled={busy} onClick={()=>void connect()}>Disconnect reporting</Button>
  </div>:<form onSubmit={e=>{e.preventDefault();void connect(e.currentTarget)}}>
   <fieldset className="space-y-3 min-w-0" disabled={blocked}>
    <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
     {['Connected account','Read-only token'].map((s,i)=><Button key={s} type="button" variant={manual===!!i?'secondary':'ghost'}
         aria-pressed={manual===!!i} size="sm" onClick={()=>{reset();setManual(!!i)}}>{s}</Button>)}
    </div>
    {manual?<p className={muted}>For reporting only, use a token with Account Analytics Read and Zone Analytics Read limited to your account and zone.</p>:<>
     <p className={muted}>Reuse an encrypted Cloudflare connection. Only the selected site and Worker will be used for reports.</p>
     {isError?<Button type="button" variant="outline" onClick={()=>void refetch()}>Retry account list</Button>:isLoading?<p role="status">Loading accounts…</p>:providers.length?
      <label className="block text-sm">Cloudflare connection
       <select className={input} name="connection" required value={source?.id??''} onChange={e=>{reset();pick(e.target.value)}}>
        <option value="" disabled>Choose a connection</option>
        {providers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
       </select>
      </label>:<p className="text-sm">No active Cloudflare accounts yet.</p>}
     <div className="flex flex-wrap gap-2">
      {source&&<Button type="button" variant="outline" onClick={()=>void scan()}>{pending?'Checking…':inventory?'Refresh resources':'Find sites and Workers'}</Button>}
      <Button type="button" variant="outline" onClick={()=>show('add')}>Add Cloudflare account</Button>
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
  {edit&&!manual&&<details className={muted}>
   <summary className="cursor-pointer underline">Permissions and reconnection</summary>
   <p>Reporting needs Account Analytics Read and Zone Analytics Read. Discovery can also use Zone Read, Workers Scripts Read and Workers Routes Read. For token accounts, edit permissions in Cloudflare. For OAuth, reconnect with the scopes configured by your host. Changing credentials affects every module using this account.</p>
   <div className="flex flex-wrap items-center gap-3 mt-2">
    <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer" className="underline">Cloudflare tokens</a>
    <Button type="button" disabled={blocked} variant="outline" size="sm" onClick={()=>show('edit')}>Reconnect account</Button>
   </div>
  </details>}
  {dialog&&<ConnectProviderDialog provider="cloudflare" open onOpenChange={o=>{if(!o)show(undefined)}}
    editProvider={dialog==='edit'?edit:undefined} onConnected={id=>{show(undefined);reset();pick(id);void refetch()}}/>}
 </section>
}
