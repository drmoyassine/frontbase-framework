import {bodyLimit} from 'hono/body-limit';
import {attribution,capture,confirmation,confirm} from './traffic-attribution.js';
import {registerInsightAdmin,replaceMissing} from './traffic-operations.js';
import {classifyRequest,type Signal} from './traffic-signals.js';
import {analyze} from './traffic-analysis.js';
import type { DbRunner } from '@frontbase/edge-infra';
import type { Hono } from 'hono';
import {buildAnalyticsHead,googleDestination} from '@frontbase/edge-core';
import { z } from 'zod';
import type { ConsoleAuthVars } from '../mw/auth.js';

// No raw URL, arbitrary user-agent, search term or provider subject enters a reporting key.
const day = 86400000;
const label = z.string().trim().min(1).max(60);
const path = z.string().regex(/^\/(?:[a-zA-Z0-9_-]+\/)*$/).max(128);
const rule = z.object({
    name:label, bot:z.enum(['ShapBot','Bingbot','Googlebot','ClaudeBot','GPTBot','AhrefsBot','Other crawler','All crawlers']),
    prefix:path, action:z.enum(['monitor','allow','throttle','block']),
    percent:z.number().int().min(0).max(99), retry:z.number().int().min(1).max(86400),
    expires:z.string().datetime().nullable(),
}).strict();
const policy = z.object({
    attribution:z.boolean().optional(),approvedGoogleTag:z.string().max(28).optional(), days:z.number().int().min(1).max(30), visits:z.boolean(), link:z.boolean(),
    rules:z.array(rule).max(12), goals:z.array(z.object({name:label,path}).strict()).max(8),
}).strict();
type Policy = z.infer<typeof policy>;
type Version = { revision:number; at:string; actor:string; policy:Policy };
type State = Version & {history:Version[]};
const initial:State = {revision:0, at:'',actor:'', history:[], policy:{
    visits:false,link:false,days:7,goals:[],rules:[
        {name:'ShapBot',bot:'ShapBot',prefix:'/',action:'monitor',percent:0,retry:120,expires:null}
    ]
}};
const settingsKey='traffic:config';
// Share one tenant snapshot with serving. Never return the extra row in a report.
type Prefetch = {key:string; value?:string|null};
async function load(db:DbRunner, tenant:string, extra?:Prefetch) {
    const rows = extra
        ? await db.query('SELECT key,value FROM settings WHERE tenant_slug=? AND key IN (?,?,?)',[tenant,settingsKey,'privacy',extra.key])
        : await db.query('SELECT key,value FROM settings WHERE tenant_slug=? AND key IN (?,?)',[tenant,settingsKey,'privacy']);
    if(extra){
        const row=rows.find(item=>item.key===extra.key);
        extra.value=row?String(row.value):null;
    }
    const raw=rows.find(r=>r.key===settingsKey)?.value;
    const privacy=JSON.parse(String(rows.find(r=>r.key==='privacy')?.value??'{}'));
    const state:State=raw?JSON.parse(String(raw)):initial;
    return {state,raw,destination:googleDestination(privacy),enabled:privacy.enableVisitorTracking===true,referrer:privacy.advancedVariables?.referrer?.collect!==false,
        bots:privacy.advancedVariables?.isBot?.collect!==false, expiry:Math.min(365,Math.max(1,Number(privacy.cookieExpiryDays)||1))};
}
type Config=Awaited<ReturnType<typeof load>>;
// Existing policy, consent and collection semantics stay independent of reporting.
export function classify(agent:string) {
    for(const name of ['ShapBot','Bingbot','Googlebot','ClaudeBot','GPTBot','AhrefsBot']){
        if(new RegExp('(?:^|[^a-z0-9_-])'+name+'(?:/|\\s|;|\\)|$)','i').test(agent))return name;
    }
    return /crawler|spider|bot\b|slurp/i.test(agent)?'Other crawler':'Unclassified';
}
function referral(request:Request){
    try {
        const from=new URL(request.headers.get('referer')??'');
        if(from.origin===new URL(request.url).origin)return 'Internal';
        if(/(^|\.)(google|bing|yahoo|duckduckgo)\./i.test(from.hostname))return 'Search';
        if(/(^|\.)(chatgpt\.com|perplexity\.ai|claude\.ai|gemini\.google\.com)$/i.test(from.hostname))return 'AI';
        if(/(^|\.)(instagram|facebook|linkedin|tiktok|x)\.com$/i.test(from.hostname))return 'Social';
        return 'Referral';
    } catch {return 'Direct / unknown';}
}
function selected(rules:Policy['rules'],bot:string,pathname:string,now:number){
    return rules.find(r=>(!r.expires||Date.parse(r.expires)>now)&&pathname.startsWith(r.prefix)&&
        (r.bot===bot||r.bot==='Other crawler'&&bot==='AhrefsBot'||r.bot==='All crawlers'&&bot!=='Unclassified'));
}
export function decision(rules:Policy['rules'],bot:string,pathname:string,now:number,sample:number){
    const match=selected(rules,bot,pathname,now);
    if(match?.action==='block')return 403;
    if(match?.action==='throttle'&&sample*100<match.percent)return 429;
    return 0;
}
async function digest(secret:string,tenant:string,kind:string,id:string){
    const enc=new TextEncoder();
    const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const bytes=await crypto.subtle.sign('HMAC',key,enc.encode(JSON.stringify([tenant,kind,id])));
    return Array.from(new Uint8Array(bytes).slice(0,12),b=>b.toString(16).padStart(2,'0')).join('');
}
const cookie='__Host-fb-visits';
function consent(days:number,ar:boolean,credit=false){
    // The optional identifier stays first party. The independent personalization settings still apply.
    return `<aside id="fb-visit-choice" style="padding:12px;text-align:center;font:14px system-ui;background:#eef4ff;color:#172642">
    <span>${ar?'هل تسمح بتحليل الزيارات باستخدام ملفات تعريف الارتباط وربطها بحسابك عند تفعيل ذلك؟':'Allow visit analytics cookies and account linking when enabled?'}</span>
    <button type="button" data-choice="yes">${ar?'السماح':'Allow'}</button>
    <button type="button" data-choice="no">${ar?'رفض':'Decline'}</button>
    ${credit?`<label><input type="checkbox" id="fb-credit"/> ${ar?'ربط مصدر زيارتي بنتائج طلباتي في نظام العملاء':'Link my visit source to form submissions and later CRM outcomes'}</label>`:''}
    </aside><script>(()=>{const panel=document.getElementById('fb-visit-choice');
    const current=document.cookie.split('; ').find(v=>v.startsWith('${cookie}='));
    if(current){const change=document.createElement('button');change.type='button';change.textContent='${ar?'خيارات التحليلات':'Analytics choices'}';panel.after(change);panel.hidden=true;change.onclick=()=>{panel.hidden=false;change.remove()}}
    panel.querySelectorAll('button').forEach(b=>b.onclick=()=>{const id=b.dataset.choice==='yes'?crypto.randomUUID():'no';
    document.cookie='__Host-fb-credit='+(id!=='no'&&panel.querySelector('#fb-credit')?.checked?id:'no')+'; Secure; SameSite=Lax; Path=/; Max-Age=${days*86400}';
    document.cookie='${cookie}='+id+'; Secure; SameSite=Lax; Path=/; Max-Age=${days*86400}';panel.hidden=true;location.reload()})})();</script>`;
}
const dayKey=(time:number)=>new Date(time).toISOString().slice(0,10);
async function sweep(db:DbRunner,tenant:string,now:number,days:number){
    const cutoff=dayKey(now-(days-1)*day);
    for(const prefix of ['vu:h:','vu:v:','vu:c:']){
        await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key>=? AND key<?',[tenant,prefix,prefix+cutoff]);
    }
}
type Hit={signal?:Signal;country:string;bot:string;page:string;device:string;channel:string;status:number;latency:string;locale:string;eligible:boolean};
async function record(db:DbRunner,tenant:string,hit:Hit,now:number,days:number,session?:{id:string;account:string;attribution?:boolean}){
    const stamp=new Date(now).toISOString();
    const bucket=dayKey(now);
    const key='vu:h:'+bucket+':'+JSON.stringify(hit);
    await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO UPDATE SET value=CAST(CAST(settings.value AS INTEGER)+1 AS TEXT),updated_at=excluded.updated_at',[tenant,key,'1',stamp]);
    if(session)await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',
        [tenant,'vu:v:'+bucket+':'+stamp+':'+crypto.randomUUID(),JSON.stringify({...session,page:hit.page,device:hit.device,channel:hit.channel,locale:hit.locale,at:stamp}),stamp]);
    if(Math.random()<0.01)await sweep(db,tenant,now,days);
}
export type TrafficOptions={checkTarget?:(r:Request)=>Promise<Response|null>;secret:string; defer?:(task:Promise<void>)=>void};
export type PageInfo={page?:string;userId?:string;authenticated?:boolean;form?:boolean};

// Called exclusively by public hosts. Private previews, internal queries and offline fetches bypass it.
export async function trackLayout(db:DbRunner,tenant:string,request:Request,opts:TrafficOptions,
    render:(info:PageInfo)=>Promise<Response|null>,extra?:Prefetch){
    const url=new URL(request.url),h=request.headers;
    if(request.method!=='GET'||['X-Frontbase-Offline','X-Frontbase-List','X-Project-Id','X-Preview-Token','Range'].some(k=>h.has(k))
        ||/^\/(?:api|admin|frontbase-admin|setup|static|builder|console|auth|login|logout|callback)(?:\/|$)/i.test(url.pathname)
        ||/\.[a-z0-9]{2,8}$/i.test(url.pathname))return render({});
    const start=Date.now();
    const cfg=await load(db,tenant,extra).catch(()=>null);
    if(!cfg)return render({});
    const p=cfg.state.policy, agent=h.get('user-agent')??'';
    const bot=cfg.bots?classify(agent):'Unclassified';
    const info:PageInfo={};
    let result=await render(info);
    if(result?.status===404&&opts.checkTarget){
        const redirect=await replaceMissing(db,tenant,request,opts.checkTarget).catch(()=>undefined);
        if(redirect)result=redirect;
    }
    if(!result)return null;
    try{
        const html=result.headers.get('content-type')?.startsWith('text/html');
        if(result.status===200&&!html)return result;
        const page=info.page??(result.status===404?'Missing':'Other');
        const eligible=!!info.page&&!info.form&&!info.authenticated&&!h.has('cookie')&&!h.has('authorization')&&
            !url.search&&result.status===200&&html===true;
        const status=eligible?decision(p.rules,bot,page,start,Math.random()):0;
        const elapsed=Date.now()-start;
        const country=(request as Request&{cf?:{country?:string}}).cf?.country??'';
        const hit:Hit={country:/^[A-Z]{2}$/.test(country)?country:'Unknown',page,bot,eligible,
            signal:cfg.bots?classifyRequest(agent,h):undefined,channel:cfg.referrer?referral(request):'Off',status:status||result.status,
            device:/tablet|ipad/i.test(agent)?'Tablet':/mobile|android/i.test(agent)?'Mobile':'Desktop / other',
            locale:result.headers.get('content-language')?.slice(0,10)??'-',
            latency:elapsed<100?'Under 100 ms':elapsed<500?'100–499 ms':elapsed<1000?'500–999 ms':'1 s or more'};
        const optIn=!!opts.secret&&p.visits&&cfg.enabled&&!status&&html&&result.status===200&&info.page&&
            url.protocol==='https:'&&bot==='Unclassified'&&h.get('sec-gpc')!=='1'&&h.get('dnt')!=='1';
        const id=optIn?h.get('cookie')?.match(/(?:^|;\s*)__Host-fb-visits=([0-9a-f-]{36})(?:;|$)/)?.[1]:undefined;
        const save=async()=>{
            const session=id?{id:await digest(opts.secret,tenant,'visit',id),attribution:p.attribution&&creditCookie(h,id)||undefined,account:p.link&&info.authenticated&&info.userId?
                await digest(opts.secret,tenant,'account',info.userId):''}:undefined;
            await record(db,tenant,hit,start,p.days,session);
        };
        const write=save().catch(()=>{console.warn('Traffic count unavailable')});
        if(opts.defer)opts.defer(write);else await write;
        if(status){
            const headers=new Headers({'Cache-Control':'private, no-store','Content-Type':'text/plain'});
            if(status===429)headers.set('Retry-After',String(selected(p.rules,bot,page,start)!.retry));
            return new Response(status===429?'Please retry later':'Forbidden',{status,headers});
        }
        const analytics=html && result.status===200 && !info.authenticated && !h.has('authorization') &&
            h.get('sec-gpc')!=='1' && h.get('dnt')!=='1' && bot==='Unclassified' && url.protocol==='https:' && cfg.destination
            ? buildAnalyticsHead({approvedGoogleTag:p.approvedGoogleTag,...(cfg.destination.startsWith('GTM-')?
                {gtmContainerId:cfg.destination}:{ga4MeasurementId:cfg.destination})}) : '';
        if(optIn||analytics){
            const headers=new Headers(result.headers);
            headers.delete('content-length');headers.set('cache-control','private, no-store');
            const content=await result.clone().text();
            return new Response(content.replace('</body>',()=>(optIn?consent(Math.min(cfg.expiry,p.days),hit.locale==='ar',p.attribution):'')+analytics+'</body>'),{headers});
        }
    }catch{console.warn('Traffic reporting unavailable');}
    return result;
}
type Visit={id:string;at:string;page:string;device:string;account:string;channel:string;locale:string};
function rank(counts:Map<string,number>){
    return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,50);
}
export async function report(db:DbRunner,tenant:string,cfg:Config,now:number,period:number,summary=false){
    const days=Math.min(period,cfg.state.policy.days);
    const from=dayKey(now-(days-1)*day);
    async function rows(prefix:string,limit:number){
        return db.query('SELECT key,value FROM settings WHERE tenant_slug=? AND key>=? AND key<? ORDER BY key DESC LIMIT '+limit,[tenant,prefix+from,prefix+'9']);
    }
    const counters=await rows('vu:h:',5001);
    // Use the same snapshot for all views. Segment the original groups
    // before ranking so rare non-bot pages survive a bot-heavy top 50.
    const candidates:{bot:string;page:string;count:number}[]=[];
    function bucket(){
        const totals:Record<string,Map<string,number>>={};
        let requests=0,views=0,crawlers=0,errors=0,limited=0,clientErrors=0;
        function add(key:string,label:string,n:number){
            const group=totals[key]??=new Map();
            group.set(label,(group.get(label)??0)+n);
        }
        return {
            include(hit:Hit,signal:Signal,date:string,n:number){
                requests+=n;
                if(hit.status===200)views+=n;
                if(hit.status>=500)errors+=n;
                else if(hit.status>=400)clientErrors+=n;
                if(hit.status===429)limited+=n;
                const claim=signal.segment==='bots'?signal.claim:'Unclassified';
                for(const dim of ['page','channel','device','locale','country','status','latency'] as const)add(dim,String(hit[dim]),n);
                add('date',date,n);
                add('bot',claim,n);
                add('segment',signal.segment,n);
                if(signal.segment==='bots'){
                    crawlers+=n;
                    add('purpose',signal.purpose,n);
                    add('crawlerPages',claim+' · '+hit.page,n);
                    if(hit.latency==='1 s or more')add('slowCrawlers',claim+' · '+hit.page,n);
                }
                if(hit.status===404)add('missingByLocale',hit.locale+' · '+hit.page,n);
                if(hit.status===200&&signal.segment==='bots')add('discoveredByLocale',hit.locale+' · '+hit.page,n);
                if(hit.status>=400)add('problemPages',hit.page+' · '+hit.status,n);
                if(hit.status>=400)add('failures',claim+' · '+hit.status,n);
                if(hit.latency==='1 s or more')add('slow',hit.page,n);
                if(hit.channel==='Internal')add('internal',claim,n);
            },
            finish(){
                const counts=Object.fromEntries(Object.entries(totals).map(([name,map])=>[name,rank(map)]));
                return {requests,views,crawlers,errors,limited,clientErrors,counts,findings:analyze(counts,requests,errors)};
            }
        };
    }
    const all=bucket();
    const groups={
        bots:bucket(),remaining:bucket(),automation:bucket(),diagnostics:bucket(),human:bucket(),unclassified:bucket(),
        training:bucket(),search:bucket(),retrieval:bucket(),mixed:bucket()
    };
    for(const row of counters.slice(0,5000)){
        const key=String(row.key),hit:Hit=JSON.parse(key.slice(16)),n=Number(row.value);
        const date=key.slice(5,15);
        // Earlier counters did not capture navigation signals or conflicting claims.
        const signal:Signal=hit.signal??(hit.bot==='Unclassified'
            ? {segment:'unclassified'} : {segment:'bots',claim:hit.bot,purpose:'mixed'});
        all.include(hit,signal,date,n);
        if(summary)continue;
        groups[signal.segment].include(hit,signal,date,n);
        groups[signal.segment==='bots'?signal.purpose:'remaining'].include(hit,signal,date,n);
        // Keep the rule preview on the policy classifier, even for new reporting labels.
        if(hit.eligible&&hit.bot!=='Unclassified')candidates.push({bot:hit.bot==='Other crawler'&&signal.segment==='bots'&&signal.claim==='AhrefsBot'?'AhrefsBot':hit.bot,page:hit.page,count:n});
    }
    const {counts,errors,crawlers,requests,views,limited,clientErrors,findings}=all.finish();
    const base={findings,from,through:dayKey(now),requests,views,crawlers,errors,limited,truncated:counters.length>5000};
    if(summary)return {...base,claimedAgents:counts.bot??[],statuses:counts.status??[],renderTimes:counts.latency??[],
        guidance:errors?'Investigate server errors before changing rules.':crawlers?'Compare crawler errors and slow routes before throttling.':'Monitor traffic.',
        scope:'Published layout requests. Agents are self-declared. Times are elapsed, not CPU.'};
    // Aggregate workflow states only, without fetching any payload or receipt identifier.
    const receipts=await db.query('SELECT workflow_status,COUNT(*) AS n FROM public_inquiries WHERE tenant_slug=? AND created_at>=? AND expires_at>? GROUP BY workflow_status',
        [tenant,from+'T00:00:00.000Z',new Date(now).toISOString()]);
    counts.receipts=receipts.map(row=>[String(row.workflow_status),Number(row.n)]);
    const events=await rows('vu:v:',1001);
    const visits=events.slice(0,1000).map(r=>JSON.parse(String(r.value)) as Visit);
    const goals=cfg.state.policy.goals;
    const funnel=goals.map(g=>({...g,reached:0,completed:0}));
    const positions=new Map<string,number>();
    for(const v of [...visits].reverse()){
        const i=positions.get(v.id)??0;
        for(const goal of funnel)if(goal.path===v.page)goal.reached++;
        if(funnel[i]?.path===v.page){funnel[i]!.completed++;positions.set(v.id,i+1);}
    }
    const outcomes=cfg.enabled&&cfg.state.policy.visits&&cfg.state.policy.attribution?
        await attribution(db,tenant,from,new Date(now).toISOString()):undefined;
    const segments=Object.fromEntries(Object.entries(groups).map(([key,group])=>[key,group.finish()]));
    return {...base,outcomes,destination:cfg.destination,counts,clientErrors,segments,funnel,visits,candidates,partial:events.length>1000,state:cfg.state,enabled:cfg.enabled,bots:cfg.bots};
}

import {teamGrants} from './team-policy.js';
export function registerTraffic(app:Hono<{Variables:ConsoleAuthVars}>,db:DbRunner,clock:()=>string,resolve?:(tenant:string,r:Request,audit?:boolean)=>Promise<Response|null>){
    const root='/api/visitors';
    app.use(root+'/*',async(c,next)=>{
        const user=c.get('principal')?.user as {role?:string}|undefined;
        if(!c.get('tenant')||!user||!((c.req.path===root+'/summary' && c.req.method==='GET' && teamGrants(user.role).includes('a'))||['admin','master_admin','owner','tenant_admin'].includes(user.role??'')))return c.json({detail:'Forbidden'},403);
        c.header('Cache-Control','private, no-store');
        if(c.req.method!=='GET'&&(c.req.header('sec-fetch-site')==='cross-site'||!c.req.header('content-type')?.startsWith('application/json')))return c.json({detail:'Invalid request'},403);
        return next();
    });
    registerInsightAdmin(app,db,async tenant=>report(db,tenant,await load(db,tenant),Date.parse(clock()),7,true),resolve);
    for(const route of ['report','summary'])app.get(root+'/'+route,async c=>{
        const tenant=c.get('tenant'),cfg=await load(db,tenant);
        const period=Number(c.req.query('days')??7);
        if(![1,7,30].includes(period))return c.json({detail:'Invalid period'},422);
        return c.json(await report(db,tenant,cfg,Date.parse(clock()),period,route==='summary'));
    });
    app.post(root+'/outcomes',bodyLimit({maxSize:2048}),async c=>{
        if(c.req.header('origin')!==new URL(c.req.url).origin)return c.body(null,403);
        const tenant=c.get('tenant'),cfg=await load(db,tenant);
        const p=cfg.state.policy;
        if(!cfg.enabled||!p.visits||!p.attribution)return c.body(null,403);
        const data=confirmation.safeParse(await c.req.json().catch(()=>null));
        if(!data.success)return c.body(null,422);
        const at=clock();
        const status=await confirm(db,tenant,dayKey(Date.parse(at)-(p.days-1)*day),at,data.data);
        return c.json({ok:status===200,detail:status===404?'No retained consented submission matches this ID.':status===409?'This outcome conflicts with an existing entry. Refresh and verify the receipt.':undefined},status);
    });
    app.put(root+'/policy',async c=>{
        const input=z.object({revision:z.number().int(),policy}).strict().safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return c.json({detail:'Check rule paths, names, percentages and retention.'},422);
        const tenant=c.get('tenant'),cfg=await load(db,tenant);
        const {history,...previous}=cfg.state;
        const p=input.data.policy;
        if(input.data.revision!==previous.revision)return c.json({detail:'Settings changed. Refresh before editing.'},409);
        if(p.approvedGoogleTag && p.approvedGoogleTag!==cfg.destination)return c.json({detail:'Refresh and approve the current saved destination.'},409);
        if((p.attribution||p.link)&&!p.visits)return c.json({detail:'Account linking requires consented visits.'},422);
        if(p.visits&&!cfg.enabled&&!previous.policy.visits)return c.json({detail:'Enable cookie tracking in Privacy first.'},422);
        const user=c.get('principal')!.user as {id?:string;sub?:string};
        const at=clock();
        const updated:State={revision:previous.revision+1,at,actor:String(user.id??user.sub??'administrator'),
            policy:p,history:[previous,...history].slice(0,8)};
        const json=JSON.stringify(updated);
        const ok=cfg.raw?await db.exec('UPDATE settings SET value=?, updated_at=? WHERE tenant_slug=? AND key=? AND value=?',[json,at,tenant,settingsKey,cfg.raw]):
            await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[tenant,settingsKey,json,at]);
        if(ok!==1)return c.json({detail:'Refresh and retry.'},409);
        if(!p.attribution)await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key>=? AND key<?',[tenant,'vu:c:','vu:c:9']);
        await sweep(db,tenant,Date.parse(at),p.days);
        return c.json({revision:updated.revision});
    });
    app.delete(root+'/visits/:id',async c=>{
        const id=c.req.param('id')??'';
        if(!/^[a-f0-9]{24}$/.test(id))return c.json({detail:'Invalid visitor'},422);
        const prefix=JSON.stringify({id}).slice(0,-1)+',';
        const count=await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key>=? AND key<? AND substr(value,1,?)=?',
            [c.get('tenant'),'vu:v:','vu:v:9',prefix.length,prefix]);
        await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key>=? AND key<? AND substr(value,1,?)=?',
            [c.get('tenant'),'vu:c:','vu:c:9',prefix.length,prefix]);
        return c.json({count});
    });
}

function creditCookie(h:Headers,id:string){
    return h.get('cookie')?.split(';').some(k=>k.trim()==='__Host-fb-credit='+id)===true;
}
export async function attributeReceipt(db:DbRunner,tenant:string,request:Request,secret:string,submission:string,kind:string,at:string){
    const h=request.headers;
    const id=h.get('cookie')?.match(/(?:^|;\s*)__Host-fb-visits=([0-9a-f-]{36})(?:;|$)/)?.[1];
    if(!secret||!id||!creditCookie(h,id)||h.get('sec-gpc')==='1'||h.get('dnt')==='1'||new URL(request.url).protocol!=='https:'||
        classify(h.get('user-agent')??'')!=='Unclassified')return;
    const cfg=await load(db,tenant),p=cfg.state.policy;
    if(!cfg.enabled||!p.visits||!p.attribution)return;
    await capture(db,tenant,dayKey(Date.parse(at)-(p.days-1)*day),await digest(secret,tenant,'visit',id),submission,kind,at);
}
