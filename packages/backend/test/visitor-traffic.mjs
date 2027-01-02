import assert from 'node:assert/strict';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createApiApp} from '../dist/api/app.js';
import {migrateUp} from '../dist/db/migrations.js';
import {classifyRequest} from '../dist/api/traffic-signals.js';
import {trackLayout,decision,report} from '../dist/api/visitor-traffic.js';

const db=sqliteRunner(':memory:');
await migrateUp(db);
let time=Date.now();
const secret='visitors-qa-tenant-fixture-123456789';
const app=await createApiApp({makeRunner:async()=>db,sessionSecret:secret,now:()=>new Date(time).toISOString(),
    resolvePrincipal:async req=>({tenant:req.headers.get('tenant')??'_root',user:req.headers.get('actor')?{id:'fixture',role:req.headers.get('actor')}:null})});
const host='https://project.example';
const call=(path,method='GET',body,actor='owner',tenant='_root')=>app.fetch(new Request(host+'/api/'+path,{method,
    headers:{actor,tenant,origin:host,'content-type':'application/json'},body:body?JSON.stringify(body):undefined}));
const get=async(tenant)=>{const res=await call('visitors/report','GET',undefined,'owner',tenant);assert.equal(res.status,200);return res.json()};
const visit=(headers={},page='/',info={},tenant='_root',method='GET')=>trackLayout(db,tenant,new Request(host+page,{headers,method}),{secret},async data=>{
    Object.assign(data,{page,...info});
    return new Response('<body>OK</body>',{headers:{'content-type':'text/html','content-language':'en'}});
});
for(const actor of ['', 'viewer']){
    for(const [path,method] of [['report','GET'],['summary','GET'],['visits/id','DELETE'],['policy','PUT']]){
        assert.equal((await call('visitors/'+path,method,undefined,actor)).status,actor?403:401);
    }
}
let state=(await get()).state;
const save=(policy,revision=state.revision)=>call('visitors/policy','PUT',{policy,revision});
const bot={'user-agent':'ShapBot/1.0'};
for(let i=0;i<3;i++)assert.equal((await visit(bot)).status,200);
await visit({'x-frontbase-offline':'snapshot-v1'});
await visit({},'/api/me');
await visit({},'/',{},'_root','POST');
const baseline=await get();
assert.equal(baseline.requests,3);
assert.equal(baseline.crawlers,3);
assert.equal((await get('other')).requests,0);
// A synthetic tenant has two distinct same-site sources. All values
// are request counts, never an assertion of human identity.
const same={referer:host+'/previous/?q=private'};
await visit({...same,...bot},'/bot-page/',{},'mixed');
await visit(same,'/reader-page/',{},'mixed');
await visit({},'/reader-page/',{},'mixed');
const mixed=await get('mixed');
assert.equal(mixed.requests,3);
assert.equal(mixed.segments.remaining.requests,2);
assert.equal(mixed.segments.bots.requests,1);
assert.deepEqual(mixed.segments.remaining.counts.page,[['/reader-page/',2]]);
assert.deepEqual(mixed.segments.bots.counts.page,[['/bot-page/',1]]);
assert.deepEqual(mixed.segments.bots.counts.internal,[['ShapBot',1]]);
assert.deepEqual(mixed.segments.remaining.counts.internal,[['Unclassified',1]]);
assert(!JSON.stringify(mixed).includes('previous'));
for(const segment of Object.values(mixed.segments)){
    for(const key of ['date','status','channel','country','bot','page','device','locale','latency'])
        assert.equal((segment.counts[key]??[]).reduce((n,row)=>n+row[1],0),segment.requests,key);
    assert(!('receipts' in segment.counts));
}
for(let i=0;i<51;i++)await visit(bot,'/crawl-'+i+'/',{},'ranking');
await visit({},'/quiet/',{},'ranking');
assert.deepEqual((await get('ranking')).segments.remaining.counts.page,[['/quiet/',1]]);
// New request groups partition before ranking. Legacy bot evidence permits
// a label, but no retroactive purpose or positive evidence of a human.
const navigation={'sec-fetch-mode':'navigate','sec-fetch-dest':'document','sec-fetch-user':'?1'};
const browser='Mozilla/5.0 Chrome/136 Safari/537.36';
const samples=[
    ['bingbot/2.0','Bingbot','search'],
    ['Mozilla/5.0 (compatible; bInGbOt/2.0; +https://www.bing.com/bingbot.htm)','Bingbot','search'],
    ['GOOGLEBOT/2.1','Googlebot','search'],
    ['GPTBot/1.2 GPTBot/1.3','GPTBot','training'],
    ['ClaudeBot/1.0','ClaudeBot','training'],
    ['OAI-SearchBot/1.0','OAI-SearchBot','search'],
    ['Claude-SearchBot/1.0','Claude-SearchBot','search'],
    ['PerplexityBot/1.0','PerplexityBot','search'],
    ['Perplexity-User/1.0','Perplexity-User','retrieval'],
    ['ChatGPT-User/1.0; +https://openai.com/bot','ChatGPT-User','retrieval'],
    ['Claude-User/1.0','Claude-User','retrieval'],
    ['GPTBot/1 bingbot/2','Multiple claims','mixed'],
    ['ShapBot/1.0','ShapBot','mixed'],
    ['UnknownPrivateBot/1.0','Other crawler','mixed'],
    ['NotBingbot/1.0','Other crawler','mixed'],
];
for(const [ua,claim,purpose] of samples){
    assert.deepEqual(classifyRequest(ua),{segment:'bots',claim,purpose});
    await visit({...navigation,'user-agent':ua},'/declared/',{},'signals');
}
for(const [ua,headers] of [
    ['curl/1',{}],['python-requests/2',{}],[browser+' HeadlessChrome/1',navigation],
    ['UptimeRobot/1',{}],[browser+' Chrome-Lighthouse/10',navigation],
    [browser,navigation],[browser,{}],['PrivateClient/1',navigation],['',{}],
]){
    await visit({...headers,'user-agent':ua},'/noncrawler/',{},'signals');
}
const stamp=new Date(time).toISOString();
for(const bot of ['Unclassified','Googlebot']){
    const old={country:'Unknown',page:'/legacy/',bot,eligible:true,channel:'Internal',status:503,
        device:'Desktop / other',locale:'en',latency:'1 s or more'};
    await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',
        ['signals','vu:h:'+stamp.slice(0,10)+':'+JSON.stringify(old),'2',stamp]);
}
const signals=await get('signals');
const partitions={bots:17,automation:3,diagnostics:2,human:1,unclassified:5};
const purposes={training:2,search:6,retrieval:3,mixed:6};
assert.equal(signals.requests,28);
assert.equal(signals.crawlers,17);
assert.equal(signals.segments.remaining.requests,11);
assert.deepEqual(Object.fromEntries(signals.counts.segment),partitions);
assert.deepEqual(Object.fromEntries(signals.counts.purpose),purposes);
assert.equal(signals.segments.mixed.errors,2);
assert.equal(signals.segments.unclassified.errors,2);
assert.deepEqual(signals.segments.mixed.counts.slowCrawlers,[['Googlebot · /legacy/',2]]);
assert(!signals.segments.remaining.counts.purpose);
for(const [key,count] of Object.entries({...partitions,...purposes})){
    const segment=signals.segments[key];
    assert.equal(segment.requests,count,key);
    for(const dimension of ['date','status','channel','country','bot','page','device','locale','latency','segment'])
        assert.equal(segment.counts[dimension].reduce((sum,row)=>sum+row[1],0),count,key+' '+dimension);
    assert(!('visits' in segment||'outcomes' in segment||'receipts' in segment.counts));
}
const stored=await db.query("SELECT key,value FROM settings WHERE tenant_slug='signals'");
assert.doesNotMatch(JSON.stringify([stored,signals]),/Private|Chrome|Safari|https:\/\/openai|Mozilla|sec-fetch|requests\/2/);
await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',
    ['disabled','privacy',JSON.stringify({advancedVariables:{isBot:{collect:false}}}),stamp]);
for(const ua of ['bingbot/2','curl/1',browser])await visit({...navigation,'user-agent':ua},'/',{},'disabled');
const disabled=await get('disabled');
assert.equal(disabled.bots,false);
assert.deepEqual(disabled.counts.segment,[['unclassified',3]]);
assert.deepEqual(disabled.candidates,[]);

// Every partition uses the same bounded snapshot, even when its rare page
// falls outside the top 50 overall and the 5,001st group is much larger.
const capped=await report({query:async(_sql,params)=>{
    if(!params[1]?.startsWith('vu:h:'))return [];
    return Array.from({length:5001},(_,i)=>{
        const hit={country:'Unknown',page:'/page-'+i+'/',bot:'Unclassified',eligible:false,channel:'Internal',
            status:200,device:'Desktop / other',locale:'en',latency:'Under 100 ms',
            signal:classifyRequest(i>=4999?'Claude-User/1':'curl/1')};
        return {key:'vu:h:'+stamp.slice(0,10)+':'+JSON.stringify(hit),value:i===5000?'9999':'1'};
    });
}},'bounded',{state},time,7);
assert(capped.truncated);
assert.equal(capped.requests,5000);
assert.equal(capped.segments.automation.requests,4999);
assert.equal(capped.segments.bots.requests,1);
assert.deepEqual(capped.segments.retrieval.counts.page,[['/page-4999/',1]]);
assert.equal(capped.counts.page.length,50);
const policy=state.policy;
// The reporting registry cannot change the meaning of existing rules.
const block={...policy.rules[0],bot:'Other crawler',action:'block'};
assert.equal((await call('visitors/policy','PUT',{revision:0,policy:{...policy,rules:[block]}},'owner','rules')).status,200);
assert.equal((await visit({'user-agent':'Claude-User/1'},'/',{},'rules')).status,200);
assert.equal((await visit({'user-agent':'Claude-SearchBot/1'},'/',{},'rules')).status,403);
const rules=await get('rules');
assert.deepEqual(rules.candidates,[{bot:'Other crawler',page:'/',count:1}]);
assert.equal(rules.segments.search.clientErrors,1);
assert.equal(rules.segments.retrieval.views,1);
assert.equal((await visit({'user-agent':'AhrefsBot/7.0'},'/',{},'rules')).status,403);
const ahrefs={...block,name:'Ahrefs',bot:'AhrefsBot',action:'monitor'};
assert.equal((await call('visitors/policy','PUT',{revision:1,policy:{...policy,rules:[ahrefs,block]}},'owner','rules')).status,200);
assert.equal((await visit({'user-agent':'ahrefsbot/7.0'},'/',{},'rules')).status,200);
const separated=await get('rules');
assert.equal(Object.fromEntries(separated.counts.bot).AhrefsBot,2);
assert.equal(separated.candidates.filter(c=>c.bot==='AhrefsBot').reduce((n,c)=>n+c.count,0),2);
assert.equal((await save({...policy,visits:true})).status,422);
const active={...policy.rules[0],action:'throttle',percent:25};
for(const n of [0,0.24,0.25,0.99])assert.equal(decision([active],'ShapBot','/',time,n),n<0.25?429:0);
assert.equal(decision([{...active,expires:new Date(time).toISOString()}],'ShapBot','/',time,0),0);
assert.equal(decision([{...active,action:'allow'},active],'ShapBot','/',time,0),0);
assert.equal((await save({...policy,rules:[{...active,percent:100}]})).status,422);
assert.equal((await save({...policy,rules:[{...active,action:'block'}]})).status,200);
assert.equal((await save(policy)).status,409);
assert.equal((await visit(bot)).status,403);
assert.equal((await visit(bot,'/',{},'other')).status,200);
for(const h of [{cookie:'a=b'},{authorization:'Bearer fixture'},{'user-agent':'NotShapBot'}])assert.equal((await visit({...bot,...h})).status,200);
assert.equal((await visit(bot,'/',{form:true})).status,200);
await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',['_root','privacy',JSON.stringify({enableVisitorTracking:true}),new Date().toISOString()]);
state=(await get()).state;
assert.deepEqual(state.history[0].policy,policy);
assert.equal((await save({...policy,visits:true,link:true,goals:[{name:'Start',path:'/'},{name:'Done',path:'/done/'}]})).status,200);
assert.match(await (await visit()).text(),/Allow visit/);
const cookies={cookie:'__Host-fb-visits='+crypto.randomUUID(),referer:'https://google.com/?q=private'};
await visit({...cookies,'sec-gpc':'1'});
await visit({...cookies,dnt:'1'});
assert.equal((await get()).visits.length,0);
await visit(cookies,'/',{userId:'private'});
await visit(cookies,'/done/',{authenticated:true,userId:'private'});
const data=await get();
assert.equal(data.visits.length,2);
assert(data.visits.every(v=>!('signal' in v||'segment' in v||'purpose' in v)));
assert.deepEqual(data.counts.receipts,[]);
assert.equal(data.counts.country[0][0],'Unknown');
assert.equal(data.funnel[1].completed,1);
assert.equal(data.visits[1].account,'');
assert.equal(data.visits[0].account.length,24);
assert(!JSON.stringify(data).includes('private'));
assert(!JSON.stringify(data).includes(cookies.cookie.slice(-36)));
const model='edge-workspace-models/profile';
const invoke=()=>call(model+'/tool','POST',{name:'traffic_summary',args:{}});
assert.equal((await invoke()).status,403);
assert.equal((await call(model,'PUT',{name:'Analyst',systemPrompt:'Answer briefly',tools:['traffic_summary'],skills:[]})).status,204);
const answer=await invoke();
assert.equal(answer.status,200);
const summary=JSON.parse((await answer.json()).result);
assert.equal(summary.requests,data.requests);
assert(!('state' in summary||'visits' in summary));
const erase=tenant=>call('visitors/visits/'+data.visits[0].id,'DELETE',undefined,'owner',tenant);
assert.equal((await (await erase('other')).json()).count,0);
assert.equal((await (await erase('_root')).json()).count,2);
assert.equal((await get()).visits.length,0);
time+=86400000*10;
assert.equal((await get()).requests,0);
console.log('Traffic, isolation, policy, consent, funnel, erasure and Workspace Agent checks passed');
