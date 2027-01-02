import React, {useEffect, useRef, useState} from 'react';
import {Button} from '@/components/ui/button';
import {ControlHint, HelpLabel} from '@/components/ui/context-help';
import {BASE_PATH,getApiBase} from '@/lib/edition';
import {reportingSources, type ReportingStatus} from './reportingCatalog';

export type GoogleHint = {source: string|null; result: string|null};
type Service = 'analytics'|'search';
type Access = {analytics:boolean; search:boolean; edit?:Service};
type Named = {id:string; name:string};
type Inventory = Access & {
  ready:true; managed:boolean; revision:string; partial:boolean;
  accounts:Named[]; properties:(Named & {account:string})[];
  sites:{url:string; permission:string}[];
};
type Resource =
  | {kind:'property'; account:string; name:string; timeZone:string; currency:string}
  | {kind:'stream'; property:string; name:string; url:string}
  | {kind:'site'; url:string};
type Created = {kind:Resource['kind']; id:string; measurementId?:string; verificationRequired?:boolean};
type Start = (access:Access, credentials?:{client:string; secret:string})=>void;

const muted='text-sm text-muted-foreground';
const input='mt-1 block w-full min-w-0 max-w-full rounded-md border bg-background px-3 py-2 text-sm';
const action='h-auto min-h-10 max-w-full whitespace-normal';
const path='/api/visitors/providers/google';
const messages=new Map([
  ['denied','Access denied. Check your Google account permissions and authorize the requested services again.'],
  ['expired','Google authorization expired. Start again to get fresh access.'],
  ['failed','Google could not complete authorization. Check the sign-in setup and try again.'],
  ['invalid','Check the selected resources, names and formats, then try again.'],
  ['conflict','The connection changed or the resource already exists. Refresh resources before continuing.'],
  ['verification','Verify ownership in Search Console, then refresh resources.'],
  ['setup','Ask your administrator to check Google authorization and encrypted storage on this installation.'],
  ['uncertain','Google may have created this resource. Check Google and refresh resources before trying again.'],
  ['unavailable','Google reporting is unavailable. Check your connection and try again.'],
]);

async function request<T>(operation:'inventory'|'create'|'select'|'start'|'cancel'|'disconnect', body?:object):Promise<T>{
  const disconnect=operation==='disconnect';
  const fallback=operation==='create'?'uncertain':'unavailable';
  const response=await fetch(getApiBase()+path+(disconnect?'':'/'+operation), {
    method:disconnect?'DELETE':body?'POST':'GET', credentials:'same-origin', cache:'no-store',
    headers:{'Content-Type':'application/json'}, body:body?JSON.stringify(body):undefined,
  }).catch(()=>null);
  const data=await response?.json().catch(()=>null);
  // Never show provider replies, credentials or callback parameters in an error.
  if(!response?.ok||!data)throw Error(messages.has(data?.error)?data.error:fallback);
  return data;
}

function signInDashboard(origin?:string){
  if(!origin?.startsWith('https://'))return;
  try{
    const url=new URL(origin);
    if(url.origin===origin && origin!==window.location.origin)return url;
  }catch{ /* Unavailable reporting host. Keep manual setup available. */ }
}

function Authorize({access,managed,signIn,start,title,children}:{children?:React.ReactNode; access:Access; managed:boolean; signIn?:URL; start:Start; title:string}){
  const [advanced,show]=useState(false);
  const disabled=!access.analytics&&!access.search;
  const secure=window.location.protocol==='https:';
  return <div className="space-y-3">
    {(!signIn||advanced)&&children}
    {managed?<Button type="button" className={action} disabled={disabled} onClick={()=>start(access)}>{title}</Button>:
      signIn?<div className="space-y-2">
        <p className={muted}>Google sign-in is set up on <strong className="break-all">{signIn.host}</strong>. Open that dashboard to choose your reports. You may need to sign in to Frontbase again.</p>
        <a className="inline-flex items-center rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
          href={signIn.origin+BASE_PATH+'/settings?tab=accounts&report=google'+(access.search&&!access.analytics?'&source=search':'')}
          target="_blank" rel="noopener noreferrer">Open Google setup in a new tab</a>
      </div>:<p className={muted}>Managed Google sign-in is unavailable here. Ask the site administrator to configure Google reporting. Never enter a Gmail password.</p>}
    {!secure&&<p>Open this dashboard over HTTPS before entering application credentials.</p>}
    <button type="button" className="block text-sm underline underline-offset-4 focus-visible:ring-2"
      disabled={!secure} aria-expanded={advanced} onClick={()=>show(!advanced)}>Advanced · Use your own Google OAuth client{access.edit?' for '+(access.edit==='analytics'?'Analytics':'Search Console')+' editing':''}</button>
    {advanced&&<form className="space-y-3 rounded-lg border p-3" method="post" autoComplete="off" onSubmit={event=>{
      event.preventDefault();
      const form=event.currentTarget;
      const fields=new FormData(form);
      form.reset();
      start(access,{client:String(fields.get('client')).trim(),secret:String(fields.get('secret'))});
    }}>
      <p>Use application credentials from Google Cloud. Never enter your Gmail password.</p>
      <p className={muted}>Enable the Analytics Admin and Data APIs for GA4 or the Search Console API for search reports. Register this exact HTTPS redirect URI for a web application.</p>
      <code className="block break-all text-xs">{window.location.origin+path+'/callback'}</code>
      <label className="block">Client ID<input className={input} name="client" required maxLength={256}
        autoComplete="off" placeholder="…apps.googleusercontent.com"/></label>
      <label className="block">Client secret<input className={input} name="secret" type="password" required
        minLength={8} maxLength={4096} autoComplete="new-password"/></label>
      <Button type="submit" disabled={disabled} className={action}>{title} with web client</Button>
    </form>}
  </div>;
}

function CreateResource({inventory,create}:{inventory:Inventory; create:(resource:Resource)=>void}){
  const {accounts,properties,edit}=inventory;
  const [kind,setKind]=useState<Resource['kind']>(edit==='search'?'site':'property');
  function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    const get=(key:string)=>String(fields.get(key)??'').trim();
    const name=get('name'), url=get('url');
    if(kind==='property')create({kind,account:get('account'),name,timeZone:get('timeZone'),currency:get('currency').toUpperCase()});
    else if(kind==='stream')create({kind,property:get('property'),name,url});
    else create({kind,url});
  }
  return <form onSubmit={submit} className="space-y-3 rounded-lg border bg-background p-3">
    {edit==='analytics'&&<label className="block">Create in Google Analytics
      <select className={input} value={kind} onChange={e=>setKind(e.target.value as Resource['kind'])}>
        <option value="property">GA4 property</option>
        <option value="stream" disabled={!properties.length}>Web stream for a property</option>
      </select>
    </label>}
    <div key={kind} className="space-y-3">
      {kind==='property'&&<>
        <label className="block">Analytics account<select name="account" className={input} required defaultValue="">
          <option value="" disabled>Choose an existing account</option>
          {accounts.map(a=><option key={a.id} value={a.id}>{a.name} · {a.id}</option>)}
        </select></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Reporting time zone<input className={input} name="timeZone" required maxLength={80} defaultValue="UTC" placeholder="Europe/Paris"/></label>
          <label>Currency code<input className={input} name="currency" required maxLength={3} pattern="[A-Za-z]{3}" placeholder="USD"/></label>
        </div>
      </>}
      {kind==='stream'&&<>
        <p className={muted}>A web stream gives the site a measurement ID. Frontbase will not install a tag or change collection.</p>
        <label className="block">GA4 property<select className={input} name="property" required defaultValue="">
          <option value="" disabled>Select a property</option>
          {properties.map(p=><option key={p.id} value={p.id}>{p.name} · {p.id} · Account {p.account}</option>)}
        </select></label>
      </>}
      {kind!=='site'&&<label className="block">{kind==='property'?'Property name':'Stream name'}
        <input className={input} name="name" required maxLength={kind==='property'?100:255}/></label>}
      {kind!=='property'&&<>
        {kind==='site'&&<p>Adding a site does not verify ownership. Complete verification in Search Console before linking reports.</p>}
        <label className="block">{kind==='site'?'Search Console site':'Website URL'}
          <input className={input} name="url" required maxLength={262} placeholder="https://example.org/"/>
        </label>
        <p className={muted}>Use the HTTPS root without a path or query.{kind==='site'&&' A domain property can also use sc-domain:example.org.'}</p>
      </>}
    </div>
    <Button className={action} type="submit">{kind==='site'?'Add site':kind==='stream'?'Create web stream':'Create GA4 property'}</Button>
  </form>;
}

function summary(resource:Resource){
  switch(resource.kind){
    case 'property':return 'Create GA4 property “'+resource.name+'” in account '+resource.account+' · '+resource.timeZone+' · '+resource.currency+'?';
    case 'stream':return 'Create web stream “'+resource.name+'” for '+resource.url+' in property '+resource.property+'?';
    case 'site':return 'Add '+resource.url+' to Search Console? You will need to verify ownership.';
  }
}

const permissionLabels:Record<string,string>={
  siteOwner:'Owner',siteFullUser:'Full access',siteRestrictedUser:'Restricted access',siteUnverifiedUser:'Verify ownership',
};

export function GoogleReporting({status,hint,busy,refresh}:{
  status:ReportingStatus; hint?:GoogleHint; busy:boolean; refresh:()=>Promise<void>;
}){
  const linked=!!(status.property||status.site);
  const [access,setAccess]=useState<Access>({
    analytics:!!status.property||hint?.source==='analytics'||(!linked&&hint?.source!=='search'),
    search:!!status.site||hint?.source==='search',
  });
  const [pending,setPending]=useState<Inventory>();
  const [property,pickProperty]=useState(''),[site,pickSite]=useState('');
  const [loading,wait]=useState(true),[error,fail]=useState(''),[message,say]=useState('');
  const [needsRefresh,requireRefresh]=useState(false);
  const [returned,setReturned]=useState(hint?.result??'');
  const running=useRef(false), started=useRef(false);
  const managed=status.googleManaged===true;
  const signIn=managed?undefined:signInDashboard(status.googleSignInOrigin);

  async function run(job:()=>Promise<void>){
    if(running.current)return;
    running.current=true;
    wait(true);fail('');say('');
    try{await job()}
    catch(e){
      const code=e instanceof Error?e.message:'unavailable';
      fail(messages.get(code)??messages.get('unavailable')!);
      if(['uncertain','conflict','expired'].includes(code))requireRefresh(true);
    }finally{running.current=false;wait(false)}
  }
  function reset(){
    setReturned('');pickProperty('');pickSite('');setPending(undefined);requireRefresh(false);
  }
  async function inventory(){
    requireRefresh(true);
    const data=await request<Inventory|{ready:false}>('inventory');
    if(data.ready){
      setPending(data);
      setAccess({analytics:data.analytics||!!status.property,search:data.search||!!status.site});
    }else setPending(undefined);
    pickProperty('');pickSite('');requireRefresh(false);
  }
  useEffect(()=>{
    if(started.current)return;
    started.current=true;
    void run(inventory);
  },[]);
  const start:Start=(grant,credentials)=>void run(async()=>{
    setReturned('');
    const {url}=await request<{url:string}>('start',{...grant,...credentials});
    const destination=new URL(url);
    if(destination.origin!=='https://accounts.google.com'||destination.username||destination.password)throw Error('setup');
    window.location.assign(destination.href);
  });
  function create(resource:Resource){
    if(!pending?.edit||pending.partial||needsRefresh||!window.confirm(summary(resource)))return;
    const revision=pending.revision;
    void run(async()=>{
      // A write attempt can rotate the server revision even on failure.
      requireRefresh(true);
      const result=await request<Created>('create',{revision,confirm:true,resource});
      if(result.kind!==resource.kind||!result.id)throw Error('uncertain');
      say(result.kind==='site'?'Site added. Verify ownership in Search Console before linking reports.':
        result.kind==='property'?'GA4 property '+result.id+' created. You can now add a web stream.':
        'Web stream created.'+(result.measurementId?' Measurement ID '+result.measurementId+'.':'')+' Tracking is unchanged.');
      await inventory();
    });
  }
  function select(){
    if(!pending||pending.edit||needsRefresh||!property&&!site)return;
    const revision=pending.revision;
    const summary=[property&&'GA4 property '+property,site].filter(Boolean).join(' · ');
    if(linked&&!window.confirm('Replace the current Google reporting link with '+summary+' after verification? Unselected sources will be disconnected.'))return;
    void run(async()=>{
      const result=await request<{connected:boolean}>('select',{revision,property:property||undefined,site:site||undefined});
      if(!result.connected)throw Error('unavailable');
      reset();say('Reports verified and linked. Tracking is unchanged.');await refresh();
    });
  }
  function clear(disconnect:boolean){
    if(disconnect&&!window.confirm('Disconnect Google reports and clear pending setup? This keeps Google resources and site tracking unchanged.'))return;
    void run(async()=>{
      if(disconnect)await request('disconnect');
      else await request('cancel',{});
      reset();say(disconnect?'Google reports disconnected. Revoke access in Google if no longer needed.':'Setup canceled. Existing reports are unchanged.');
      if(disconnect)await refresh();
    });
  }

  const noAccounts=pending?.analytics&&!pending.accounts.length&&!pending.partial;
  const editing=pending?.edit;
  const selection=pending&&!editing;
  return <section className="min-w-0 space-y-3 rounded-xl border bg-card p-4 text-sm">
    <h3 className="font-semibold"><HelpLabel label="Google reporting"
      text="Choose one GA4 property, one Search Console site or both. Report access is separate from Google Sheets and visitor consent."/></h3>
    <p className={muted}>This connection leaves tags and visitor consent unchanged. Manage collection in Privacy &amp; Tracking.</p>
    {linked&&<div className="space-y-1 rounded-lg bg-muted p-3">
      {status.property&&<p className="break-all">Linked GA4 property · {status.property}</p>}
      {status.site&&<p className="break-all">Linked Search Console site · {status.site}</p>}
      <p className={muted}>The current link stays active until a replacement passes verification or you disconnect.</p>
      <Button type="button" disabled={busy||loading} className={action} size="sm" variant="outline" onClick={()=>clear(true)}>Disconnect Google reports</Button>
    </div>}
    {['denied','expired','failed'].includes(returned)&&<p role="alert">{messages.get(returned)}</p>}
    {returned==='ready'&&!pending&&!loading&&!error&&<p role="status">No pending Google setup was found. Start again if you need to connect.</p>}
    {loading&&<p role="status">Checking Google reporting…</p>}
    {error&&<p role="alert">{error}</p>}
    {message&&<p role="status" className="break-words">{message}</p>}
    <fieldset className="min-w-0 space-y-4" disabled={busy||loading}>
      {(pending||needsRefresh)&&<div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className={action} onClick={()=>void run(inventory)}>Refresh resources</Button>
        <Button type="button" variant="outline" className={action} onClick={()=>clear(false)}>Cancel setup</Button>
      </div>}
      {pending&&<p className={muted}>Current authorization · {pending.managed?'Managed Google sign-in':'Your web client'} · {editing?'Temporary edit access':'Read-only'}</p>}
      {pending?.partial&&<p role="alert">Google returned an incomplete resource list. Refresh before creating anything.</p>}
      {noAccounts&&<p>No Analytics account found. Create one in Google Analytics or sign in with an account that has access.</p>}
      {pending?.sites.some(s=>s.permission==='siteUnverifiedUser')&&<p>Verify ownership in Search Console before selecting unverified sites.</p>}
      {selection&&!needsRefresh&&<>
        <div className="space-y-3">
          <h4 className="font-medium">Choose reports to link</h4>
          {pending.analytics&&<label className="block">GA4 property
            <select className={input} value={property} onChange={e=>pickProperty(e.target.value)}>
              <option value="">No GA4 property selected</option>
              {pending.properties.map(p=><option key={p.id} value={p.id}>{p.name} · {p.id} · Account {p.account}</option>)}
            </select>
          </label>}
          {pending.search&&<label className="block">Search Console site
            <select className={input} value={site} onChange={e=>pickSite(e.target.value)}>
              <option value="">No Search Console site selected</option>
              {pending.sites.map(s=><option key={s.url} value={s.url} disabled={s.permission==='siteUnverifiedUser'}>
                {s.url} · {permissionLabels[s.permission]}</option>)}
            </select>
          </label>}
          <p className={muted}>Frontbase checks a report for each selection before saving. Only the selected resources will be linked.</p>
          <ControlHint text="Check report access and save this project’s reporting connection. This does not create resources.">
            <Button type="button" disabled={!property&&!site} className={action} onClick={select}>Verify and link reports</Button>
          </ControlHint>
        </div>
        {!pending.partial&&(!noAccounts||pending.search)&&<details className="rounded-lg border p-3">
          <summary className="cursor-pointer font-medium">Create a missing resource</summary>
          <p className={muted+' my-3'}>Approve edit access for one service for up to 10 minutes. Each creation requires separate confirmation. Return with read-only access to link reports.</p>
          <div className="space-y-4">
            {pending.analytics&&!noAccounts&&<Authorize managed={managed} signIn={signIn} title="Request Analytics edit access"
              start={start} access={{analytics:true,search:false,edit:'analytics'}}/>}
            {pending.search&&<Authorize managed={managed} signIn={signIn} title="Request Search Console edit access"
              start={start} access={{analytics:false,search:true,edit:'search'}}/>}
          </div>
        </details>}
      </>}
      {pending&&editing&&<>
        <p>Temporary {editing==='analytics'?'Analytics':'Search Console'} edit access lasts up to 10 minutes. Creating a resource changes your Google account. Canceling setup will not remove it.</p>
        {!pending.partial&&!needsRefresh&&!noAccounts&&<CreateResource inventory={pending} key={pending.revision} create={create}/>}
      </>}
      {!selection&&!needsRefresh&&<Authorize managed={managed} signIn={signIn} title={editing?'Continue with read-only access':linked?'Reconnect Google':'Connect Google'} access={access} start={start}>
        <div className="space-y-2">
          <h4 className="font-medium">Read-only permissions</h4>
          <p className={muted}>Choose the services to list resources and read reports. Sign in on Google’s website.</p>
          {reportingSources.map(s=>s.provider==='google'&&<label key={s.id} className="flex items-center gap-2">
            <input type="checkbox" checked={access[s.id]} onChange={e=>setAccess({...access,[s.id]:e.target.checked})}/>{s.label}
          </label>)}
        </div>
      </Authorize>}
    </fieldset>
  </section>;
}
