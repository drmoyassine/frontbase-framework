import {z} from 'zod';
import {registerGoogleSetup,reportingHost,readToken,type GoogleReportingHost,type GoogleLink} from './google-setup.js';
import {classifyRequest,type Purpose} from './traffic-signals.js';
import type {Phase2Store} from '../db/phase2-store.js';
import {deploymentReport,discoverCloudflare,providerId,reportingSource,resourceId,workerName} from './connected-cloudflare.js';
import type {DbRunner} from '@frontbase/edge-infra';
import type {Hono} from 'hono';
import type {ConsoleAuthVars} from '../mw/auth.js';
import type {SecretCipher} from '../db/secret-cipher.js';
import {guardedExternalFetch,type ApiFetch} from './external-http.js';

const dns=z.string().max(253).regex(/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$/);
const property=z.string().regex(/^\d{1,20}$/);
const site=z.string().max(300).refine(s=>s.startsWith('sc-domain:')?dns.safeParse(s.slice(10)).success:
    s.startsWith('https://')&&s.endsWith('/')&&dns.safeParse(s.slice(8,-1)).success);
const privateValue=z.string().trim().min(8).max(4096).regex(/^[!-~]+$/);
const google=z.object({client:z.string().max(256).regex(/^[a-z0-9-]+\.apps\.googleusercontent\.com$/),
    secret:privateValue,property:property.optional(),site:site.optional()}).strict().refine(v=>v.property||v.site);
const id=resourceId;
const cf=z.object({token:privateValue,account:id,zone:id,host:dns,worker:workerName}).strict();
const linked=cf.omit({token:true}).extend({connection:providerId}).strict();
type Google=GoogleLink;
type CF=z.infer<typeof cf>;
type Remote=(url:string,init:RequestInit)=>Promise<any>;
const request=(send:ApiFetch):Remote=>async(url,init)=>{
    const res=await guardedExternalFetch(send,url,{...init,signal:AbortSignal.timeout(10000),redirect:'error'});
    if(!res.ok)throw Error(res.status===429?'quota':res.status===401||res.status===403?'denied':'unavailable');
    const siteAddition=init.method==='PUT'&&url.startsWith('https://www.googleapis.com/webmasters/v3/sites/');
    if(siteAddition&&!res.body)return {};
    const reader=res.body?.getReader();
    if(!reader)throw Error('unavailable');
    const decoder=new TextDecoder();
    let raw='',size=0;
    try{
        for(;;){
            const chunk=await reader.read();
            if(chunk.done)break;
            size+=chunk.value.byteLength;
            if(size>500000)throw Error('limit');
            raw+=decoder.decode(chunk.value,{stream:true});
        }
    }finally{await reader.cancel().catch(()=>{})}
    return siteAddition&&!size?{}:JSON.parse(raw+decoder.decode());
};
const post=(token:string,body:object):RequestInit=>({method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
const tokenUrl='https://oauth2.googleapis.com/token';
const googleToken=async(send:Remote,g:z.infer<typeof google>,args:Record<string,string>)=>{
    const v=await send(tokenUrl,{method:'POST',body:new URLSearchParams({client_id:g.client,client_secret:g.secret,...args})});
    return {token:privateValue.parse(v.access_token),refresh:v.refresh_token};
};
type Line=[string,number];
const clean=(s:unknown)=>String(s??'').replace(/[\u0000-\u001f]/g,' ').slice(0,120);
const num=(v:unknown)=>{const n=Number(v);if(!Number.isFinite(n))throw Error('invalid');return n};
export async function googleReport(send:Remote,g:Google,kind:string,days:number,path?:string,tenant='',host?:ReturnType<typeof reportingHost>,access?:string){
    const token=access??await readToken(send,g,tenant,host);
    const rows:Line[]=[];
    if(kind==='search'||kind==='inspection'){
        if(!g.site)throw Error('denied');
        if(kind==='inspection'){
            if(!path||!/^\/(?:[\w-]+\/)*$/.test(path)||path.length>240)throw Error('invalid');
            const base=g.site.startsWith('sc-domain:')?'https://'+g.site.slice(10):g.site.slice(0,-1);
            const r=await send('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
                post(token,{siteUrl:g.site,inspectionUrl:base+path}));
            const i=r.inspectionResult.indexStatusResult;
            return {rows,scope:[i.verdict,i.coverageState,i.indexingState].map(clean).join(' · '),note:'Last indexed state. No crawl requested.'};
        }
        const date=(ago:number)=>new Date(Date.now()-ago*86400000).toLocaleDateString('sv-SE',{timeZone:'America/Los_Angeles'});
        const startDate=date(days+2),endDate=date(3);
        const root='https://www.googleapis.com/webmasters/v3/sites/'+encodeURIComponent(g.site)+'/searchAnalytics/query';
        for(const dimension of ['page','query']){
            const result=await send(root,post(token,{startDate,endDate,dimensions:[dimension],rowLimit:10}));
            for(const item of result.rows??[]){
                const name=dimension==='page'?new URL(item.keys[0]).pathname:clean(item.keys[0]);
                rows.push([clean(name)+' · '+num(item.impressions)+' impressions · '+(num(item.ctr)*100).toFixed(1)+'% CTR · pos '+num(item.position).toFixed(1)+' · clicks',num(item.clicks)]);
            }
        }
        return {rows,scope:g.site,note:startDate+' – '+endDate+' Pacific time. Top pages and queries separately. Private queries and recent data may be omitted.'};
    }
    if(!g.property)throw Error('denied');
    const live=kind==='realtime',ads=kind==='ads';
    const metrics=live?['activeUsers']:ads?['advertiserAdCost','advertiserAdClicks']:['sessions','engagedSessions','activeUsers','newUsers','keyEvents'];
    const dims=kind==='returning'?['newVsReturning']:kind==='journey'?['sessionDefaultChannelGroup','deviceCategory']:live?['deviceCategory']:ads?['sessionGoogleAdsCampaignName']:['sessionDefaultChannelGroup'];
    const r=await send('https://analyticsdata.googleapis.com/v1beta/properties/'+g.property+':'+(live?'runRealtimeReport':'runReport'),
        post(token,{metrics:metrics.map(name=>({name})),dimensions:dims.map(name=>({name})),limit:'12',
        ...(!live&&{dateRanges:[{startDate:days+'daysAgo',endDate:'yesterday'}]})}));
    for(const item of r.rows??[])metrics.forEach((name,i)=>rows.push([item.dimensionValues.map((d:{value:string})=>clean(d.value)).join(' · ')+' · '+name,num(item.metricValues[i].value)]));
    return {rows,scope:'GA4 property '+g.property,note:(live?'Last 30 minutes':days+' completed days · '+clean(r.metadata?.timeZone||'property time')+' · top 12 groups')+
        (ads?' · '+clean(r.metadata?.currencyCode||'currency unavailable')+' · linked Ads data':'')+
        (r.metadata?.subjectToThresholding?' · Thresholds apply':'')+(r.metadata?.samplingMetadatas?' · Sampled':'')};
}

const agentLimit=2500,reducedAgentLimit=500;
const purposes:Record<Purpose,string>={training:'Training',search:'Search',retrieval:'User-initiated retrieval',mixed:'Unknown or mixed'};

// Collapse the bounded provider groups on this server. No raw agent string
// reaches the report, its cache, storage or logs. Counts are already estimates.
function edgeClaims(rows:Line[],agents:unknown,total:number,limit:number){
    if(!Array.isArray(agents)||!agents.length)return ' Agent groups unavailable.';
    const claims=new Map<string,number>(),intent=new Map<Purpose,number>();
    let seen=0,invalid=false;
    for(const group of agents.slice(0,limit)){
        const agent=group?.dimensions?.userAgent,n=group?.count;
        if(typeof agent!=='string'||!Number.isFinite(n)||n<0){invalid=true;continue}
        seen+=n;
        const signal=classifyRequest(agent);
        if(signal.segment!=='bots')continue;
        claims.set(signal.claim,(claims.get(signal.claim)??0)+n);
        intent.set(signal.purpose,(intent.get(signal.purpose)??0)+n);
    }
    if(!seen&&invalid)return ' Agent groups unavailable.';
    rows.push(['Requests in returned agent groups',seen]);
    for(const [name,n] of claims)rows.push([name+' · claimed requests',n]);
    for(const [purpose,n] of intent)rows.push([purposes[purpose]+' · declared bot requests',n]);
    return ' Top agent groups only. Names and purposes describe the same requests. Multiple claims count once as mixed.'
        +(agents.length>=limit?' Agent group limit reached.':'')
        +(invalid||seen!==total||agents.length>=limit?' Incomplete agent coverage. Sampling and limits can produce different totals.':'');
}

// Fixed path filters keep URLs out of provider responses. A 499 often
// has no content type. Never infer that an untyped disconnect was HTML.
function responseClasses(rows:Line[],zone:any,total:number){
    if(!Array.isArray(zone.api)||!Array.isArray(zone.web))return ' Response classes unavailable.';
    let seen=0;
    const groups=new Map<string,[number,number,number]>();
    for(const bucket of ['api','web']){
        for(const {dimensions:d,count} of zone[bucket]){
            const type=d.edgeResponseContentTypeName;
            const label=bucket==='api'?'API paths':type==='html'?'HTML':
                /^(js|javascript|css|png|jpeg|jpg|gif|svg|webp|avif|ico|woff2?|ttf|wasm|font|image)$/.test(type)?'Static types':'Other or unknown';
            const values=groups.get(label)??[0,0,0],n=num(count),status=num(d.edgeResponseStatus);
            seen+=n;
            values[0]+=n;
            if(status===499)values[1]+=n;
            if(status>=500&&status<600)values[2]+=n;
            groups.set(label,values);
        }
    }
    for(const [label,values] of groups){
        rows.push([label+' · requests',values[0]],[label+' · disconnects (499)',values[1]],[label+' · 5xx',values[2]]);
    }
    return ' API paths include everything under /api/. Other classes use response type. Timings are per Worker version.'+
        (seen!==total||zone.api.length>=250||zone.web.length>=250?' Response classes may be partial.':'');
}

export async function edgeReport(send:Remote,input:CF,days:number,now=Date.now()){
    const c=cf.parse(input);
    const end=new Date(now).toISOString().slice(0,19)+'Z',start=new Date(now-days*86400000).toISOString().slice(0,19)+'Z';
    const window='datetime_geq:"'+start+'",datetime_lt:"'+end+'"';
    const filter=window+',clientRequestHTTPHost:"'+c.host+'",requestSource:"eyeball"';
    // Keep status totals independent. Classify each returned group once instead
    // of adding overlapping case-sensitive substring queries.
    const statuses='all:httpRequestsAdaptiveGroups(limit:50,filter:{'+filter+'}){dimensions{edgeResponseStatus}count}';
    const classes=['api','web'].map((key,i)=>key+':httpRequestsAdaptiveGroups(limit:250,filter:{'+filter+',clientRequestPath_'+(i?'not':'')+'like:"/api/%"}){dimensions{edgeResponseContentTypeName edgeResponseStatus}count}').join(' ');
    const run='workersInvocationsAdaptive(limit:100,filter:{'+window+',scriptName:"'+c.worker+'"}){dimensions{scriptVersion status}sum{requests errors subrequests}quantiles{cpuTimeP95 wallTimeP95}}';
    const read=(limit:number)=>{
        const agents='agents:httpRequestsAdaptiveGroups(limit:'+limit+',orderBy:[count_DESC],filter:{'+filter+'}){dimensions{userAgent}count}';
        const query='{viewer{accounts(filter:{accountTag:"'+c.account+'"}){runs:'+run+'} zones(filter:{zoneTag:"'+c.zone+'"}){'+statuses+' '+agents+' '+classes+'}}}';
        return send('https://api.cloudflare.com/client/v4/graphql',post(c.token,{query}));
    };
    let limit=agentLimit;
    const res=await read(limit).catch(error=>{
        // Retry once on the local body cap only. Keep quota and denial failures intact.
        if(!(error instanceof Error&&error.message==='limit'))throw error;
        limit=reducedAgentLimit;
        return read(limit);
    });
    if(res.errors?.length||!Array.isArray(res.data?.viewer?.accounts?.[0]?.runs)||!Array.isArray(res.data?.viewer?.zones?.[0]?.all))throw Error('denied');
    const rows:Line[]=[],zone=res.data.viewer.zones[0],runs=res.data.viewer.accounts[0].runs;
    const statusLimit=zone.all.length>=50;
    const partial=runs.length>=100||statusLimit;
    let total=0,errors=0;
    for(const r of zone.all){
        const status=num(r.dimensions.edgeResponseStatus),n=num(r.count);
        rows.push(['HTTP '+status,n]);
        total+=n;
        if(status>=500&&status<600)errors+=n;
    }
    const claims=(limit<agentLimit?' Response size limit reached. Retried with the top '+limit+' groups. Agent counts may be partial.':'')+
        edgeClaims(rows,zone.agents,total,limit)+responseClasses(rows,zone,total);
    for(const run of runs){
        const name=clean(run.dimensions.scriptVersion).slice(0,8)+' · '+clean(run.dimensions.status)+' · ';
        for(const metric of ['requests','errors','subrequests'])rows.push([name+metric,num(run.sum[metric])]);
        for(const [metric,key] of [['cpuTimeP95','CPU'],['wallTimeP95','Wall']] as const){
            const v=run.quantiles?.[metric];if(v!=null)rows.push([name+key+' p95 ms',num(v)/1000]);
        }
    }
    rows.push([statusLimit?'Edge requests · returned statuses':'Edge requests · all statuses',total],['Edge responses · 5xx',errors]);
    const coverage=(total?'':' No matching edge requests. Check hostname and window.')+(runs.length?'':' No matching Worker activity. Check script name and window.');
    return {rows,scope:c.host+' · '+c.worker,note:start+' – '+end+'. Sampled edge estimates. Crawler claims and purposes are unverified. Worker totals include all hosts. Recent data may lag.'+claims+coverage+(partial?' Group limit reached.':'')};
}

// Encrypted, tenant-bound credentials. Never expose a transport token in the console response.
async function analyticsChecks(send:Remote,token:string,account?:string,zone?:string){
    const now=Date.now(), end=new Date(now).toISOString().slice(0,19)+'Z';
    const since=new Date(now-3600000).toISOString().slice(0,19)+'Z';
    const checks:Record<string,string>={};
    for(const [key,tag,group,permission] of [
        ['zones','zoneTag','httpRequestsAdaptiveGroups','Zone Analytics Read'],
        ['accounts','accountTag','workersInvocationsAdaptive','Account Analytics Read']
    ] as const){
        const resource=key==='zones'?zone:account;
        if(!resource){checks[permission]='Select a resource';continue}
        const field=key==='zones'?'count':'sum{requests}';
        const query='{viewer{'+key+'(filter:{'+tag+':"'+resource+'"}){probe:'+group+'(limit:1,filter:{datetime_geq:"'+since+'",datetime_lt:"'+end+'"}){'+field+'}}}}';
        try{
            const v=await send('https://api.cloudflare.com/client/v4/graphql',post(token,{query}));
            if(v.errors?.length){
                checks[permission]=v.errors.some((e:any)=>/quota|limit exceeded|internal error|timeout|unavailable/i.test(String(e?.message)))?'Retry later':'Check access or resource';
            }else checks[permission]=Array.isArray(v.data?.viewer?.[key]?.[0]?.probe)?'Verified':'Check access or resource';
        }catch(e){checks[permission]=e instanceof Error&&e.message==='denied'?'Access denied':'Retry later'}
    }
    return checks;
}
async function diagnose(send:Remote,c:CF){
    const checks=await analyticsChecks(send,c.token,c.account,c.zone);
    if(Object.values(checks).includes('Retry later'))return 'Cloudflare unavailable. Retry later.';
    const missing=Object.keys(checks).filter(key=>checks[key]!=='Verified');
    return missing.length?'Check '+missing.join(' and ')+' and the selected resources. Update permissions or reconnect.':'Check the selected resources and reporting window.';
}
export function registerReports(app:Hono<{Variables:ConsoleAuthVars}>,db:DbRunner,cipher:SecretCipher,fetcher:ApiFetch,stores:(t:string)=>Phase2Store,config?:GoogleReportingHost,renew?:(tenant:string,id:string)=>Promise<unknown>,routes?:import('../dashboard-origins.js').DashboardRoutes){
    const renewal=(tenant:string)=>renew?.bind(null,tenant);
    const host=reportingHost(config,fetcher);
    const root='/api/visitors/providers',send=request(fetcher);
    const cache=new Map<string,{until:number;result:object}>();
    function store(tenant:string,kind:string){
        const key='vu:report:'+kind;
        async function read(){
            const [r]=await db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[tenant,key]);
            if(!r)return null;
            const blob=String(r.value);
            if(!cipher.isEncrypted(blob))throw Error('denied');
            const v=JSON.parse(await cipher.decrypt(blob));
            if(v.tenant!==tenant||v.key!==key)throw Error('denied');
            return {...v,blob};
        }
        return {read,async clear(blob:string){
            cache.clear();
            return 1===await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key=? AND value=?',[tenant,key,blob]);
        },async replace(previous:string,data:object){
            const blob=await cipher.encrypt(JSON.stringify({key,tenant,data,version:crypto.randomUUID()}));
            if(!cipher.isEncrypted(blob))throw Error('denied');
            cache.clear();
            return 1===await db.exec('UPDATE settings SET value=?,updated_at=? WHERE tenant_slug=? AND key=? AND value=?',
                [blob,new Date().toISOString(),tenant,key,previous])?blob:false;
        },async save(data:object,initial=false){
            const blob=await cipher.encrypt(JSON.stringify({key,tenant,data,version:crypto.randomUUID()}));
            if(!cipher.isEncrypted(blob))throw Error('denied');
            if(initial){
                const changed=await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',
                    [tenant,key,blob,new Date().toISOString()]);
                return changed===1;
            }
            await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at',
                [tenant,key,blob,new Date().toISOString()]);
            cache.clear();
        }};
    }
    app.use(root+'/*',async(c,next)=>{
        c.header('Referrer-Policy','no-referrer');
        if(c.req.method!=='GET'&&c.req.header('origin')!==new URL(c.req.url).origin)return c.json({detail:'Origin required'},403);
        await next();
    });
    app.get(root+'/status',async c=>{
        const tenant=c.get('tenant');
        const [g,edge]=await Promise.all(['google','cloudflare'].map(k=>store(tenant,k).read()));
        const ref=edge?.data?.connection;
        const current=ref?await reportingSource(stores(tenant),ref,renewal(tenant),true).catch(()=>null):undefined;
        return c.json({...(host&&(host.origin===new URL(c.req.url).origin||routes?.admitted(new URL(c.req.url).origin)?{googleManaged:true}:{googleSignInOrigin:host.origin})),property:g?.data.property,site:g?.data.site,host:edge?.data.host,worker:edge?.data.worker,
            ...(ref&&{connection:ref,label:current?.label,...(current?.renewable&&{cloudflareRenewal:true}),reconnect:!current})});
    });
    app.post(root+'/cloudflare/review',async c=>{
        const input=z.union([z.object({current:z.literal(true)}).strict(),
            z.object({connection:providerId,account:id.optional(),zone:id.optional()}).strict()]).safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return c.json({detail:'Choose an account and valid resource IDs.'},422);
        const tenant=c.get('tenant'),dbStore=store(tenant,'cloudflare'),providers=stores(tenant);
        try{
            const grant='current' in input.data?await dbStore.read():null;
            const selection=grant?.data??input.data;
            const ref=selection.connection;
            const source=ref?await reportingSource(providers,ref,renewal(tenant)):null;
            if(!source&&!grant)return c.json({detail:'Select an active Cloudflare account.'},409);
            const inventory=source?await discoverCloudflare(send,providers,{connection:ref,account:selection.account,zone:selection.zone}):null;
            const account=selection.account??inventory?.account;
            const zone=selection.zone??(inventory?.zones.length===1?inventory.zones[0]?.id:undefined);
            const checks=await analyticsChecks(send,source?.token??selection.token,account,zone);
            if(source&&source.revision!==(await reportingSource(providers,ref)).revision)throw Error('changed');
            if(grant&&(await dbStore.read())?.version!==grant.version)throw Error('changed');
            return c.json({checks,inventory});
        }catch{return c.json({detail:'Connection unavailable or changed. Refresh or reconnect and check again.'},409)}
    });
    app.post(root+'/cloudflare/setup',async c=>{
        const tenant=c.get('tenant'),reports=store(tenant,'cloudflare'),providers=stores(tenant);
        try{
            if(await reports.read())return c.json({detail:'Existing reporting settings preserved.'},409);
            const {source,data}=await deploymentReport(send,providers,await c.req.json(),new URL(c.req.url).hostname,renewal(tenant));
            const config={account:data.account,zone:data.zone,host:data.host,worker:data.worker,token:source.token};
            try{await edgeReport(send,config,1)}
            catch(e){
                if(e instanceof Error&&e.message==='denied')return c.json({detail:await diagnose(send,config)},422);
                return c.json({detail:'Cloudflare unavailable. Retry later in Connected Accounts.'},503);
            }
            if((await reportingSource(providers,data.connection)).revision!==source.revision)throw Error('changed');
            if(!await reports.save(data,true))return c.json({detail:'Existing reporting settings preserved.'},409);
            return c.json({connected:true});
        }catch{return c.json({detail:'Setup complete. Confirm the Cloudflare account, site and Worker in Connected Accounts to enable reports.'},422)}
    });
    app.post(root+'/cloudflare/discover',async c=>{
        try{return c.json(await discoverCloudflare(send,stores(c.get('tenant')),await c.req.json(),renewal(c.get('tenant'))))}
        catch{return c.json({detail:'Connection unavailable. Refresh the account list or reconnect Cloudflare.'},422)}
    });
    app.post(root+'/cloudflare',async c=>{
        const parsed=z.union([cf,linked]).safeParse(await c.req.json().catch(()=>null));
        if(!parsed.success)return c.json({detail:'Check zone, host, account and Worker.'},422);
        const tenant=c.get('tenant'), data=parsed.data;
        const resolve=()=> 'connection' in data?reportingSource(stores(tenant),data.connection,renewal(tenant)):Promise.resolve(undefined);
        try{
            const source=await resolve();
            const config='token' in data?data:{account:data.account,zone:data.zone,host:data.host,worker:data.worker,token:source!.token};
            if('connection' in data){
                const inventory=await discoverCloudflare(send,stores(tenant),{connection:data.connection,account:data.account,zone:data.zone});
                const selected=inventory.zones.find(z=>z.id===data.zone);
                if(selected&&data.host!==selected.name&&!data.host.endsWith('.'+selected.name))
                    return c.json({detail:'Choose a hostname in the selected zone.'},422);
                if(!inventory.warnings.length&&(!selected||!inventory.workers.includes(data.worker)))
                    return c.json({detail:'Resource no longer listed. Refresh sites and Workers.'},422);
            }
            try{await edgeReport(send,config,1)}
            catch(e){
                if(e instanceof Error&&e.message==='denied')return c.json({detail:await diagnose(send,config)},422);
                return c.json({detail:'Cloudflare unavailable or request limit reached. Retry later.'},503);
            }
            if(source&&source.revision!==(await resolve())?.revision)throw Error('reconnect');
            await store(tenant,'cloudflare').save(data);
            return c.json({connected:true});
        }catch{return c.json({detail:'Connection changed or unavailable. Check encrypted storage or reconnect Cloudflare.'},422)}
    });
    const finishGoogle=registerGoogleSetup(app,store,send,host,async (cfg,tenant)=>{
        if(cfg.property)await googleReport(send,cfg,'analytics',1,undefined,tenant,host);
        if(cfg.site)await googleReport(send,cfg,'search',1,undefined,tenant,host);
    },routes);
    const callback=root+'/google/callback';
    app.post(root+'/google',async c=>{
        const parsed=google.safeParse(await c.req.json().catch(()=>null));
        const origin=new URL(c.req.url).origin;
        if(!parsed.success||!origin.startsWith('https://'))return c.json({detail:'Use HTTPS, a web client and a property or site.'},422);
        const g=parsed.data,state=crypto.randomUUID(),verifier=crypto.randomUUID()+crypto.randomUUID();
        const challenge=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
        const scopes=[g.property?'analytics.readonly':'',g.site?'webmasters.readonly':''].filter(Boolean).map(s=>'https://www.googleapis.com/auth/'+s);
        const actor=c.get('principal')?.user as {id?:string;sub?:string};
        if(!(actor.id??actor.sub))return c.json({detail:'Admin identity required'},403);
        try{await store(c.get('tenant'),'pending').save({g,origin,state,verifier,actor:actor.id??actor.sub,expires:Date.now()+600000});}
        catch{return c.json({detail:'Encrypted server storage required.'},503)}
        return c.json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:g.client,response_type:'code',redirect_uri:origin+callback,
            scope:scopes.join(' '),state,code_challenge:challenge,code_challenge_method:'S256',access_type:'offline',prompt:'consent'})});
    });
    app.get(callback,async c=>{
        const finished=await finishGoogle(c);
        if(finished)return finished;
        const pending=store(c.get('tenant'),'pending'),actor=c.get('principal')?.user as {id?:string;sub?:string};
        const p=await pending.read(),a=p?.data,code=c.req.query('code');
        if(!a||!code||a.expires<=Date.now()||a.actor!==(actor.id??actor.sub)||a.origin!==new URL(c.req.url).origin||a.state!==c.req.query('state')||!await pending.clear(p.blob))
            return c.text('Authorization expired. Start again in Connected Accounts.',403);
        try{
            const v=await googleToken(send,a.g,{grant_type:'authorization_code',code,redirect_uri:a.origin+callback,code_verifier:a.verifier});
            const cfg={...a.g,refresh:privateValue.parse(v.refresh)};
            if(cfg.property)await googleReport(send,cfg,'analytics',1);
            if(cfg.site)await googleReport(send,cfg,'search',1);
            await store(c.get('tenant'),'google').save(cfg);
            return c.redirect('/frontbase-admin/users');
        }catch{return c.text('Connection unavailable. Check property permissions and API access.',422)}
    });
    app.delete(root+'/:service',async c=>{
        const name=c.req.param('service')??'';
        if(!['google','cloudflare'].includes(name))return c.body(null,404);
        for(const k of name==='google'?['selection','pending','google']:[name]){
            const s=store(c.get('tenant'),k),v=await s.read();
            if(v&&!await s.clear(v.blob))return c.json({detail:'Connection changed. Refresh.'},409);
        }
        return c.json({disconnected:true});
    });
    app.get(root+'/read/:kind',async c=>{
        const kind=c.req.param('kind')??'',tenant=c.get('tenant'),days=Number(c.req.query('days')??7);
        if(!['analytics','returning','journey','realtime','search','ads','inspection','cloudflare'].includes(kind)||![1,7,30].includes(days))return c.body(null,400);
        const s=store(tenant,kind==='cloudflare'?'cloudflare':'google'),grant=await s.read();
        if(!grant)return c.json({detail:'Connect this report in Settings → Connected Accounts.'},409);
        const key=JSON.stringify([tenant,grant.version,days,kind,c.req.query('path')]);
        const ref=kind==='cloudflare'&&grant.data.connection;
        const resolve=()=>reportingSource(stores(tenant),ref,renewal(tenant)).catch(()=>null);
        const live=ref?await resolve():undefined;
        if(ref&&!live)return c.json({detail:'Cloudflare connection unavailable. Reconnect it in Connected Accounts.'},409);
        const uncached=ref||grant.data.scopes;
        const hit=uncached||c.req.query('verify')==='1'?undefined:cache.get(key);
        if(hit&&hit.until>Date.now())return c.json(hit.result);
        try{
            const config=live?{token:live.token,host:grant.data.host,worker:grant.data.worker,zone:grant.data.zone,account:grant.data.account}:grant.data;
            const originalRefresh=grant.data.refresh;
            const token=kind==='cloudflare'?undefined:await readToken(send,grant.data,tenant,host);
            // Persist a rotated token even when the subsequent report is unavailable.
            let revision=grant.blob;
            if(grant.data.refresh!==originalRefresh){
                const rotated=await s.replace(grant.blob,grant.data);
                if(!rotated)throw Error('denied');
                revision=rotated;
            }
            const data=kind==='cloudflare'?await edgeReport(send,config,days):await googleReport(send,grant.data,kind,days,c.req.query('path'),tenant,host,token);
            if(live&&live.revision!==(await resolve())?.revision)throw Error('denied');
            if((await s.read())?.blob!==revision)throw Error('denied');
            const result={...data,at:new Date().toISOString()};
            if(uncached)return c.json(result);
            if(cache.size>=32)cache.delete(cache.keys().next().value!);
            cache.set(key,{result,until:Date.now()+(kind==='realtime'?10000:60000)});
            return c.json(result);
        }catch(e){
            return c.json({detail:e instanceof Error&&e.message==='quota'?'Provider quota reached. Retry later.':e instanceof Error&&e.message==='denied'?'Permission or provider window denied. Try Today or verify read access.':'Report unavailable. Check permissions, reporting period or connection.'},503);
        }
    });
}
