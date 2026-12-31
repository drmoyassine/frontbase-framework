import {type Finding,Findings,ConfirmOutcome,ProviderReport,Operations} from './TrafficIntelligence';
import React, {useState} from 'react';
import {Activity, ArrowDown, ArrowUp, AlertCircle, Download, Eye, Globe2, Plus, RefreshCw, Trash2, Users} from 'lucide-react';
import {ControlHint, HelpLabel} from '@/components/ui/context-help';
import {Button} from '@/components/ui/button';
import {getApiBase} from '@/lib/edition';

type Rule={name:string; bot:string; prefix:string; action:string; percent:number; retry:number; expires:string|null};
type Goal={name:string; path:string};
type Policy={attribution?:boolean;approvedGoogleTag?:string;days:number;visits:boolean;link:boolean;rules:Rule[];goals:Goal[]};
type Version={revision:number;actor:string;at:string;policy:Policy};
type Visit={id:string;account:string;page:string;device:string;channel:string;locale:string;at:string};
type Scope='all'|'remaining'|'bots';
const audienceKey='frontbase.analytics.traffic';
function savedScope():Scope{
  try{
    const value=sessionStorage.getItem(audienceKey);
    if(value==='remaining'||value==='bots')return value;
  }catch{/* Storage is optional. */}
  return 'all';
}
type Segment={findings?:Finding[];requests:number;views:number;crawlers:number;errors:number;limited:number;clientErrors:number;counts:Record<string,[string,number][]>};
type Report={
  outcomes?:{rows:[string,number][];partial:boolean};
  findings?:Finding[];
  segments?:Record<'remaining'|'bots',Segment>;clientErrors?:number;
  destination?:string;state:Version&{history:Version[]};enabled:boolean;bots:boolean;from:string;through:string;
  requests:number;views:number;crawlers:number;errors:number;limited:number;partial:boolean;truncated:boolean;
  counts:Record<string,[string,number][]>;visits:Visit[];funnel:(Goal&{reached:number;completed:number})[];
  candidates:{bot:string;page:string;count:number}[];
};
const box='rounded-xl border bg-card p-4 space-y-4 min-w-0';
const hint='text-sm text-muted-foreground';
const input='mt-1 block h-9 w-full rounded-md border bg-background px-2 text-sm';
const labels=['ShapBot','Bingbot','Googlebot','GPTBot','ClaudeBot','Other crawler','All crawlers'];
const num=(n:number)=>n.toLocaleString();

async function api(path:string,method='GET',body?:unknown){
  const res=await fetch(getApiBase()+'/api/visitors/'+path,{method,cache:'no-store',credentials:'same-origin',
    headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>null);
  if(!res.ok||!data)throw Error(res.status===403?'Administrator access required.':typeof data?.detail==='string'?data.detail:'Traffic data unavailable.');
  return data;
}

const help:Record<string,string>={
  'All traffic':'Every recorded layout request, including repeat visits and detected crawlers. The percentages use this total.',
  'Exclude bots':'Hide detected crawlers throughout Analytics. Other automation can still appear. This changes the report only.',
  'Bots only':'Show requests that identify as crawlers. Names can be imitated. This filter never changes access rules.',
  Requests:'Each request to render a published page counts once. Repeat requests count again. Static assets and API calls are excluded.',
  'Page responses':'Requests that returned a page with HTTP 200. A successful response does not confirm that someone read the page.',
  'Client errors (4xx)':'Requests the site could not fulfill, such as a missing page (404), a refused request (403) or a rate limit (429).',
  'Server errors':'HTTP 500–599 responses recorded by the page renderer. Failures before rendering may appear only in provider reports.',
  Intelligence:'Evidence from this traffic selection. Suggestions do not change public behavior.',
  Providers:'Read Google or Cloudflare reports separately from Frontbase layout counts.',
  'Crawler requests by page':'Reported crawler and page template. These are unverified claims.',
  'Slow crawler requests':'Claimed crawler requests taking at least a second of elapsed time.',
  'Errors by page':'Client and server responses grouped by template and status.',
  Overview:'Compare daily volume, requested pages, response codes and time spent preparing pages.',
  Audience:'See device, language and country for requests in this selection. A single visitor can make many requests.',
  Acquisition:'See which sites referred requests. A crawler following another link on this site can count as same-site navigation.',
  Behavior:'Compare the most requested pages with the pages that took at least a second to render.',
  Crawlers:'Inspect reported agent names and errors. Use Access & Rules to preview traffic controls.',
  Conversions:'Compare consented navigation steps and retained form outcomes. Only All traffic shows receipts without a bot label.',
  'Daily requests':'Requests grouped by UTC date. Today is a partial day. Each bar is relative to the busiest day shown.',
  'Pages and templates':'Dynamic records share a template. For example, /program/ includes all program detail pages. Missing means a 404 without a matched page. Other covers remaining unmatched responses.',
  'HTTP responses':'Status codes returned by the renderer. 200 means success, 4xx indicates a rejected or missing request and 5xx indicates a server error.',
  'Render time':'Elapsed time from loading traffic settings through page preparation, including database waits. It excludes browser download and display time.',
  'Device class':'Estimated from the user agent. Desktops and requests with unknown device types share a category.',
  'Page language':'The language served by the page. A dash means the response did not specify a language.',
  'Country · host supplied':'The hosting platform supplies a country code when available. Unknown means no usable code was provided.',
  'Referrer category':'Same-site uses the same origin. Direct / unknown includes missing referrers. Referral means another site outside the named groups.',
  'Same-site referrals by agent':'Requests whose referrer had the same protocol, host and port. This can include bots following links. It does not identify employees.',
  'Renders of one second or longer':'Count of requests that took at least 1,000 ms to prepare. Compare with total requests for that template to assess frequency.',
  'User-agent claims':'Names come from request headers. Unclassified means no recognized bot signature was found.',
  'Errors by agent and status':'The reported agent paired with the HTTP error code. A 404 often indicates a broken or outdated link.',
  'Form submissions by workflow status · retained receipts':'Retained workflow results are separate from page views. They cannot confirm email delivery.',
};
function Breakdown({title,rows=[]}:{title:string;rows?:[string,number][]}){
  const max=Math.max(1,...rows.map(r=>r[1]));
  return <section className={box}><h3 className="font-semibold"><HelpLabel label={title} text={help[title]}/></h3>
    {!rows.length&&<p className={hint}>No matching requests in this period.</p>}
    <div className="space-y-3 max-h-80 overflow-y-auto">{rows.map(([name,count])=><div key={name}>
      <div className="flex justify-between gap-3 pb-1 text-sm">{name==='Missing'||name==='Other'||name==='Unclassified'||name==='Same-site navigation'||name==='Direct / unknown'
          ?<HelpLabel label={name} text={name==='Missing'?'No published page matched this request. The renderer returned HTTP 404.':name==='Other'?'The renderer had no page label for this response.':name==='Unclassified'?help['User-agent claims']:name==='Same-site navigation'?help['Same-site referrals by agent']:help['Referrer category']}/>
          :<span className="truncate" title={name}>{name}</span>}
        <strong className="tabular-nums">{num(count)}</strong></div>
      <div className="rounded bg-muted"><div className="rounded h-1.5 bg-primary" style={{width:100*count/max+'%'}} /></div>
    </div>)}</div></section>;
}

function Visits({data,reload}:{data:Report;reload:()=>void}){
  const [search,filter]=useState(''),[segment,select]=useState('All'),[open,expand]=useState('');
  const [error,setError]=useState('');
  const grouped=new Map<string,Visit[]>();
  for(const v of data.visits){const group=grouped.get(v.id)??[];group.push(v);grouped.set(v.id,group)}
  const shown=[...grouped].filter(([id,events])=>{
    const match=segment==='All'||(segment==='Returning'?sessions(events)>1:segment==='Linked'?events.some(e=>e.account):events.some(e=>e.device===segment));
    return match&&[id,...events.flatMap(v=>[v.page,v.account,v.channel,v.locale])].join(' ').toLowerCase().includes(search.trim().toLowerCase());
  });
  return <section className={box}><h3 className="font-semibold">Visitor activity</h3>
    <p className={hint}>{data.enabled&&data.state.policy.visits?'Only consented visits are logged.':'Visit logging is off. Enable cookies and visit history in Privacy & Tracking to collect future visits.'} Identifiers represent a browser or a verified account. Sessions end after 30 minutes of inactivity.</p>
    <div className="flex flex-wrap items-center gap-3"><input aria-label="Search visits" placeholder="Search visitor, account, page or source" className={input+' flex-1 min-w-48'} value={search} onChange={e=>filter(e.target.value)}/>
      <select aria-label="Audience segment" className={input+' w-auto'} value={segment} onChange={e=>select(e.target.value)}>
        {['All','Linked','Returning','Mobile','Tablet','Desktop / other'].map(s=><option key={s}>{s}</option>)}</select></div>
    <p role="status">{num(shown.length)} browsers · {num(shown.reduce((n,[,events])=>n+sessions(events),0))} sessions</p>
    {error&&<p role="alert">{error}</p>}
    {shown.map(([id,events])=><div key={id} className="border-t pt-3 space-y-3">
      <button className="flex flex-wrap justify-between gap-2 w-full text-sm" aria-expanded={id===open} onClick={()=>expand(open===id?'':id)}>
        <strong>Visitor {id.slice(0,10)}</strong><span>{events[0].device}</span><span>{num(events.length)} views</span><span>{new Date(events[0].at).toLocaleString()}</span></button>
      {id===open&&<><div className="max-h-72 overflow-auto">{events.map((v,i)=><div className="text-sm py-1 break-all" key={i}>
        {new Date(v.at).toLocaleString()} · {v.page} · {v.channel} · {v.locale} {v.account&&'· Account '+v.account}</div>)}</div>
        <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={()=>{
          const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(events,null,2)],{type:'application/json'}));
          a.download='visits-'+id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
        }}><Download className="size-4 mr-2"/>Export visible events</Button>
        <Button variant="outline" onClick={async()=>{
          if(!window.confirm('Permanently erase all retained visits for this browser across all dates? Anonymous counts remain.'))return;
          try{await api('visits/'+id,'DELETE');reload()}catch(e){setError(String(e))}
        }}>Erase history</Button></div></>}
    </div>)}</section>;
}
function sessions(events:Visit[]){
  return events.filter((v,i)=>!i||Date.parse(events[i-1].at)-Date.parse(v.at)>=1800000).length;
}

const groups:Record<string,[string,string][]>={
  Overview:[['date','Daily requests'],['page','Pages and templates'],['status','HTTP responses'],['latency','Render time']],
  Audience:[['device','Device class'],['locale','Page language'],['country','Country · host supplied']],
  Acquisition:[['channel','Referrer category'],['internal','Same-site referrals by agent']],
  Behavior:[['page','Pages and templates'],['slow','Renders of one second or longer']],
  Crawlers:[['bot','User-agent claims'],['failures','Errors by agent and status']],
  Conversions:[],Intelligence:[['crawlerPages','Crawler requests by page'],['slowCrawlers','Slow crawler requests'],['problemPages','Errors by page']],Providers:[]
};

export function Traffic({tab}:{tab:string}){
  const [data,set]=useState<Report>(),[draft,change]=useState<Policy>(),[days,range]=useState(7),[version,refresh]=useState(0);
  const [view,choose]=useState('Overview'),[message,say]=useState(''),[error,fail]=useState(''),[busy,saving]=useState(false);
  const [selection,select]=useState<Scope>(savedScope);
  const reload=()=>refresh(n=>n+1);
  React.useEffect(()=>{
    let current=true;
    set(undefined);change(undefined);fail('');
    api('report?days='+days).then((d:Report)=>{if(current){set(d);change(d.state.policy)}}).catch(e=>{if(current)fail(String(e))});
    return ()=>{current=false};
  },[days,version]);
  if(!data||!draft)return <div className={box}>{error?<><div role="alert">{error}</div><Button onClick={reload}>Retry</Button></>:'Loading traffic…'}</div>;
  const p=draft;
  const dirty=JSON.stringify(data.state.policy)!==JSON.stringify(p);
  const update=(patch:Partial<Policy>)=>{change({...p,...patch});say('');fail('')};
  const setRule=(i:number,patch:Partial<Rule>)=>update({rules:p.rules.map((r,k)=>k===i?{...r,...patch}:r)});
  const save=async()=>{
    if(!dirty||busy)return;
    if(data.state.policy.attribution&&!p.attribution&&!confirm('Disabling attribution erases retained CRM links and values. Continue?'))return;
    if(p.days<data.state.policy.days&&!confirm('Shortening retention permanently erases older traffic data. Continue?'))return;
    if(JSON.stringify(p.rules)!==JSON.stringify(data.state.policy.rules)&&p.rules.some(r=>r.action==='block'||r.action==='throttle'&&r.percent>0)
      &&!confirm('Apply the listed rules to public crawler requests now?'))return;
    saving(true);
    try{await api('policy','PUT',{revision:data.state.revision,policy:p});say('Changes saved');reload()}
    catch(e){fail(String(e))}finally{saving(false)}
  };
  const controls=<div className="flex flex-wrap items-center gap-3">
    <Button disabled={!dirty||busy} onClick={save}>{busy?'Saving…':'Save changes'}</Button>
    {dirty&&<Button variant="outline" onClick={()=>change(data.state.policy)}>Discard</Button>}
    {error&&<span role="alert">{error}</span>}<span role="status">{message}</span></div>;
  if(tab==='privacy')return <section className={box}>
    <h3 className="font-semibold">Google analytics consent</h3>
    <p className={hint}>Save a measurement or container ID above and refresh this page. Tag Manager takes precedence. Review your container and disable automatic event collection before activation. Advertising consent stays denied.</p>
    <label className="flex items-center gap-2"><input type="checkbox" disabled={!data.destination&&!p.approvedGoogleTag}
      checked={Boolean(p.approvedGoogleTag && p.approvedGoogleTag===data.destination)}
      onChange={e=>update({approvedGoogleTag:e.target.checked?data.destination:undefined})}/>
      Request Google consent for {data.destination||'a saved Google destination'}</label>
    <h3 className="font-semibold">First-party analytics</h3>
    <p className={hint}>Anonymous layout counts run without cookies. Visit history also needs cookie tracking enabled and saved above. Visitors must opt in on HTTPS. Global Privacy Control and Do Not Track prevent individual logging.</p>
    <label className="block">Retention in days (1–30)<input className={input+' max-w-28'} type="number" value={p.days} min={1} max={30} onChange={e=>update({days:+e.target.value})}/></label>
    <label className="block"><input type="checkbox" checked={p.visits} disabled={!data.enabled&&!p.visits} onChange={e=>update({visits:e.target.checked,attribution:p.attribution&&e.target.checked,link:p.link&&e.target.checked})}/> Offer opt-in visit history</label>
    <label className="block"><input type="checkbox" disabled={!p.visits} checked={p.link} onChange={e=>update({link:e.target.checked})}/> Link verified sign-ins using a masked account identifier</label>
    {tab==='privacy'&&<label className="block"><input type="checkbox" disabled={!p.visits} checked={!!p.attribution} onChange={e=>update({attribution:e.target.checked})}/> Offer separate consent to link visit sources with CRM outcomes</label>}
    {controls}</section>;
  const period=<div className="flex items-center flex-wrap gap-3"><span className={hint}>{data.from} – {data.through} UTC · {data.state.policy.days} days retained</span>
    <ControlHint text="Choose UTC calendar days. Retention limits how far back you can look."><select className="ml-auto h-9 max-w-full rounded-md border bg-background px-2 text-sm" disabled={dirty} aria-label="Reporting period" value={days} onChange={e=>range(+e.target.value)}>
      <option value={1}>Today</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option></select></ControlHint>
    <ControlHint text="Reload the latest counts for this date range and keep your filter."><Button variant="outline" disabled={dirty} onClick={reload}><RefreshCw className="mr-2 size-4"/>Refresh</Button></ControlHint>
    {(data.partial||data.truncated)&&<p className="w-full text-amber-600">Partial report. Showing up to 5,000 count groups and 1,000 recent consented views. Choose a shorter range.</p>}</div>;
  if(tab==='visitors')return <>{period}<Visits data={data} reload={reload}/></>;
  if(tab==='access-rule')return <div className={box}><h3 className="font-semibold">Crawler traffic rules</h3>
    <p className={hint}>First match wins. Only anonymous public HTML reads without cookies, credentials, form submissions or query parameters qualify. Crawlers can spoof their names. Rules run inside the host after rendering and still consume CPU. Provider challenges are unavailable.</p>
    {!data.bots&&<p role="alert">Bot detection is off. Crawler rules will have no effect.</p>}
    {period}
    {p.rules.map((r,i)=>{
      const eligible=data.candidates.reduce((n,c)=>p.rules.findIndex(rule=>
        (!rule.expires||Date.parse(rule.expires)>Date.now())&&(rule.bot===c.bot||rule.bot==='All crawlers')&&c.page.startsWith(rule.prefix))===i?n+c.count:n,0);
      const blocked=Math.round(eligible*(r.action==='block'?1:r.action==='throttle'?r.percent/100:0));
      return <fieldset key={i} className="border rounded-lg p-3 space-y-3">
        <legend className="px-2 font-medium">{i+1} · {r.name}</legend>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
          <label>Name<input className={input} maxLength={60} value={r.name} onChange={e=>setRule(i,{name:e.target.value})}/></label>
          <label>Agent<select className={input} value={r.bot} onChange={e=>setRule(i,{bot:e.target.value})}>{labels.map(l=><option key={l}>{l}</option>)}</select></label>
          <label>Page or template prefix<input className={input} placeholder="/" value={r.prefix} onChange={e=>setRule(i,{prefix:e.target.value})}/></label>
          <label>Action<select className={input} value={r.action} onChange={e=>setRule(i,{action:e.target.value})}>
            <option value="monitor">Monitor</option><option value="allow">Allow</option><option value="throttle">Throttle</option><option value="block">Block</option></select></label>
          {r.action==='throttle'&&<><label>Throttle % (0–99)<input className={input} type="number" value={r.percent} onChange={e=>setRule(i,{percent:+e.target.value})}/></label>
            <label>Retry after (seconds)<input className={input} type="number" value={r.retry} onChange={e=>setRule(i,{retry:+e.target.value})}/></label></>}
          <label>Expires (UTC, optional)<input className={input} type="datetime-local" value={r.expires?.slice(0,16)??''} onChange={e=>setRule(i,{expires:e.target.value?e.target.value+':00.000Z':null})}/></label>
        </div>
        <div className="flex items-center flex-wrap gap-2"><p className={hint+' mr-auto'}>{r.expires&&Date.parse(r.expires)<=Date.now()?'Expired':num(eligible)+' matching requests · about '+num(blocked)+' affected'}</p>
        {[-1,1].map(dir=><Button size="icon" variant="outline" key={dir} aria-label={dir<0?'Move rule up':'Move rule down'} disabled={!p.rules[i+dir]} onClick={()=>{
          const rules=[...p.rules];rules.splice(i,1);rules.splice(i+dir,0,r);update({rules});
        }}>{dir<0?<ArrowUp size={16}/>:<ArrowDown size={16}/>}</Button>)}
        <Button variant="outline" size="icon" aria-label="Remove rule" onClick={()=>update({rules:p.rules.filter((_,k)=>k!==i)})}><Trash2 size={16}/></Button></div>
      </fieldset>;
    })}
    <Button variant="outline" disabled={p.rules.length>=12} onClick={()=>update({rules:[...p.rules,{name:'New rule',bot:'Other crawler',prefix:'/',action:'monitor',percent:0,retry:120,expires:null}]})}><Plus size={16}/> Add rule</Button>
    {controls}
    <details><summary>Rule history · Revision {data.state.revision}</summary>
      {[data.state,...data.state.history].map(v=><div className="py-2 text-sm space-y-2 border-t" key={v.revision}>
        <p className="break-all">{v.revision?'Revision '+v.revision+' · '+v.at+' · '+v.actor:'Factory defaults'}</p>
        <p>{v.policy.rules.map(r=>r.name+' · '+r.action+(r.action==='throttle'?' '+r.percent+'%':'')).join(', ')||'No rules'}</p>
        <Button variant="outline" size="sm" onClick={()=>update({rules:v.policy.rules})}>Restore rules for review</Button>
      </div>)}</details></div>;
  const scope=data.segments?selection:'all';
  const stats=scope==='all'?data:data.segments![scope];
  const trafficChoices=[
    ['all','All traffic',data.requests],['remaining','Exclude bots',data.requests-data.crawlers],['bots','Bots only',data.crawlers],
  ] as const;
  const selectScope=(key:Scope)=>{
    select(key);
    try{sessionStorage.setItem(audienceKey,key)}catch{/* Continue in memory. */}
  };
  return <>
    {period}
    {data.segments&&<div className="flex flex-wrap gap-2" role="group" aria-label="Traffic filter">
      {trafficChoices.map(([key,label,value])=><ControlHint key={key} text={help[label]}><Button variant={scope===key?'default':'outline'}
        aria-label={label} aria-pressed={scope===key} disabled={dirty&&key!==scope} onClick={()=>selectScope(key)} className="gap-2 tabular-nums">
        {label}<span>{num(value)}</span>{key!=='all'&&data.requests>0&&<span className="opacity-80">{(value*100/data.requests).toFixed(1)}%</span>}
      </Button></ControlHint>)}
    </div>}
    {!data.bots&&<p role="alert">Bot detection is off. New requests remain unclassified.</p>}
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{([
      ['Requests',stats.requests,Globe2],['Page responses',stats.views,Eye],['Client errors (4xx)',stats.clientErrors??'—',AlertCircle],['Server errors',stats.errors,Activity]
    ] as const).map(([title,value,Icon])=><HelpLabel key={title} label={title+' '+(typeof value==='number'?num(value):value)} text={help[title]} className="min-w-0 rounded-xl border bg-card p-4 hover:border-muted-foreground/60">
      <span className="flex justify-between gap-2 text-sm text-muted-foreground">{title}<Icon aria-hidden className="size-4 shrink-0"/></span>
      <span className="mt-2 block text-2xl font-semibold tabular-nums">{typeof value==='number'?num(value):value}</span></HelpLabel>)}</div>
    <p className={hint}>Bot detection uses the reported user agent. Excluding known bots leaves unclassified requests, which can include automation. Counts cover published layouts. Page responses are HTTP 200. Render time is elapsed time.</p>
    <div className="flex flex-wrap gap-2">{Object.keys(groups).map(s=><ControlHint key={s} text={help[s]}><Button variant={view===s?'default':'outline'} size="sm" disabled={dirty&&s!==view} aria-pressed={view===s} onClick={()=>{choose(s);say('')}}>{s}</Button></ControlHint>)}</div>
    {view==='Intelligence'&&<>
      <p className={hint}>Based on this selection. No verified bot identity or AI citations can be inferred from request headers.</p>
      {!!stats.findings?.length?<Findings items={stats.findings}/>:<p className={hint}>No recommendations for this selection.</p>}
      {scope==='all'?<Operations/>:<p className={hint}>Select All traffic to review or simulate the site policy.</p>}
    </>}
    {view==='Providers'&&(scope==='all'?<ProviderReport key={days} days={days}/>:<p className={hint}>Select All traffic for provider reports. Native bot filters do not apply to external reports.</p>)}
    {view==='Crawlers'&&<p className={hint}>Self-declared names. Unclassified requests can include automation. {num(stats.limited)} rate-limited responses. Manage rules under Access & Rules.</p>}
    {view==='Acquisition'&&<p className={hint}>Same-site means the request referred from another page on this site. It includes navigation and crawlers following links. It does not identify staff. Direct / unknown includes requests with no referrer.</p>}
    {view==='Audience'&&scope!=='bots'&&<p className={hint}><Users className="inline size-4"/> {new Set(data.visits.map(v=>v.id)).size} consented browsers in this sample. Anonymous requests cannot identify unique visitors.</p>}
    <div className="grid gap-4 lg:grid-cols-2">{groups[view].map(([key,title])=><Breakdown key={key} title={title} rows={key==='date'?stats.counts.date?.slice().sort():key==='channel'?stats.counts.channel?.map(([label,n])=>[label==='Internal'?'Same-site navigation':label,n]):stats.counts[key]}/>)}</div>
    {view==='Conversions'&&scope!=='all'&&<p className={hint}>Workflow receipts have no bot classification. Select All traffic to see them.{scope==='bots'&&' Funnels use consented visits and exclude detected bots.'}</p>}
    {view==='Conversions'&&scope==='all'&&<Breakdown title="Form submissions by workflow status · retained receipts" rows={data.counts.receipts}/>}
    {view==='Conversions'&&scope==='all'&&<section className={box}>
      <h3 className="font-semibold">CRM attribution</h3>
      <p className={hint}>{data.outcomes?'First retained, consented source by submission date. Workflow completion does not confirm a sale. CRM milestones show the latest confirmed stage. Amounts stay in each currency’s minor units.':'Off · Enable visit history and separate CRM consent under Privacy & Tracking. Only new opt-ins qualify.'}</p>
      {data.outcomes?.partial&&<p role="status">Partial report · up to 1,000 linked submissions</p>}
      {data.outcomes&&<>
       {data.outcomes.rows.length?<dl className="divide-y">{data.outcomes.rows.map(([k,n])=><div key={k} className="flex justify-between py-2 text-sm"><dt>{k}</dt><dd className="tabular-nums">{n.toLocaleString()}</dd></div>)}</dl>:<p className={hint}>No consented submissions in this period.</p>}
       <ConfirmOutcome refresh={()=>{say('CRM outcome confirmed');reload()}}/>
      </>}
    </section>}
    {view==='Conversions'&&scope!=='bots'&&<section className={box}><h3 className="font-semibold"><HelpLabel label="Page funnel" text="Each step counts consented browsers that reached it in the specified order during the selected period."/></h3>
      <p className={hint}>Use the page or template labels shown in Behavior, including trailing slashes. A completion counts a consented browser reaching these steps in order within the period. Page visits alone cannot verify sales or form delivery.</p>
      {data.funnel.map((g,i)=><p key={i}>{i+1}. {g.name} · {g.reached} views · {g.completed} completed this step</p>)}
      {p.goals.map((g,i)=><div key={i} className="flex flex-wrap items-end gap-2">
        <label className="flex-1">Step {i+1}<input className={input} value={g.name} onChange={e=>update({goals:p.goals.map((v,k)=>i===k?{...v,name:e.target.value}:v)})}/></label>
        <label className="flex-1">Page<input className={input} placeholder="/thank-you/" value={g.path} onChange={e=>update({goals:p.goals.map((v,k)=>i===k?{...v,path:e.target.value}:v)})}/></label>
        <Button variant="outline" aria-label="Remove step" onClick={()=>update({goals:p.goals.filter((_,k)=>k!==i)})}><Trash2 size={16}/></Button>
      </div>)}
      <Button variant="outline" disabled={p.goals.length>=8} onClick={()=>update({goals:[...p.goals,{name:'New step',path:'/'}]})}>Add step</Button>
      {controls}</section>}
  </>;
}
