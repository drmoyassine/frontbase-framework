import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sqliteRunner} from '@frontbase/edge-infra';
import {createApiApp} from '../dist/api/app.js';
import {migrateUp} from '../dist/db/migrations.js';
import {adsTransport,installationType} from '../dist/api/installed-mcp.js';
import {streamVideo} from '../dist/api/ads-video.js';
import {runBatch} from '../dist/api/ads-jobs.js';

const origin='https://workspace.example',registry='/api/mcp-servers',profile='/api/edge-workspace-models/profile';
const customer='1234567890',manager='9876543210',root='customers/'+customer;
const url='frontbase://google-ads-rest/0.1.0/';
async function workspace(mock){
    const db=sqliteRunner(':memory:');
    await migrateUp(db);
    const calls=[];
    const deps={sessionSecret:'test-lifecycle-01234567890123456789',makeRunner:async()=>db,
        resolvePrincipal:async r=>({user:{id:'owner',role:r.headers.get('role')},tenant:r.headers.get('tenant')}),
        externalFetch:async(input,init)=>{
            const r=new Request(input,init);
            calls.push(r);
            if(!mock)throw Error('external transport forbidden');
            return mock(r);
        }};
    let app=await createApiApp(deps);
    async function request(path,data,headers={},method='POST'){
        return app.fetch(new Request(origin+path,{method,headers:{origin,tenant:'_root',role:'owner','content-type':'application/json',...headers},
            body:data instanceof Uint8Array?data:JSON.stringify(data)}));
    }
    const created=await request(registry,{slug:'ads',name:'Ads',url:url+(mock?'mcc/'+manager+'/'+customer:'simulation'),...(mock?{token:'fake-credential'}:{})});
    assert.equal(created.status,201,await created.clone().text());
    const {id}=await created.json(),base=registry+'/'+id,review=base+'/search-review';
    const {tools}=await (await request(base+'/tools',undefined,{},'GET')).json();
    const prefix='mcp:'+id+':';
    const grant=await request(profile,{name:'Agent',systemPrompt:'Test',tools:tools.map(t=>prefix+t.name),skills:[]},{},'PUT');
    assert.equal(grant.status,204,await grant.clone().text());
    const tool=async(name,args)=>{
        const r=await request(profile+'/tool',{name:prefix+name,args});
        assert.equal(r.status,200,await r.clone().text());
        const rpc=JSON.parse((await r.json()).result);
        assert.ok(rpc.structuredContent,JSON.stringify(rpc));
        return rpc.structuredContent;
    };
    const pending=async()=> (await (await request(review,{action:'review'})).json()).plan;
    const apply=async(plan,action='apply')=>request(review,{action,id:plan.id,customer});
    return {request,tool,pending,apply,base,review,calls,restart:async()=>{app=await createApiApp(deps);}};
}

const base={name:'Example',dailyBudgetMicros:'15000000',locationId:'2414',languageId:'1000',
    euPoliticalAdvertising:'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING'};
const images={landscapeImageId:'1',squareImageId:'2',logoId:'3'};
const creative={businessName:'Example',headline:'Discover our plans',description:'Compare plans today',finalUrl:'https://example.org/'};
const display={...base,...images,...creative,longHeadline:'Explore available plans',cpcBidMicros:'1000000'};
const {languageId,...shopping}=base;
test('FrontAgent creates five paused drafts, reports after restart, changes a budget and rejects stale or replayed proposals',async()=>{
    const w=await workspace();
    for(const [tool,type,args,asset] of [
        ['propose_display_campaign','DISPLAY',display,'responsiveDisplayAd'],
        ['propose_performance_max','PERFORMANCE_MAX',{...base,...images,finalUrl:creative.finalUrl,businessNameId:'4',headlineIds:['5','6','7'],
            longHeadlineId:'8',descriptionIds:['9','10']},'assetGroupAssetOperation'],
        ['propose_shopping_campaign','SHOPPING',{...shopping,merchantId:'123',feedLabel:'US',cpcBidMicros:'1000000'},'shoppingProductAd'],
        ['propose_demand_gen','DEMAND_GEN',{...base,...images,...creative},'demandGenMultiAssetAd'],
        ['propose_demand_gen_video','DEMAND_GEN',{...base,...creative,longHeadline:'Discover more',logoId:'3',videoAssetId:'9'},'demandGenVideoResponsiveAd'],
    ]){
        const proposed=await w.tool(tool,args);
        const plan=await w.pending();
        assert.equal(plan.id,proposed.id);
        const ops=plan.operations[0].body.mutateOperations;
        assert.equal(ops[1].campaignOperation.create.status,'PAUSED');
        assert.equal(ops[1].campaignOperation.create.advertisingChannelType,type);
        assert.match(JSON.stringify(ops),new RegExp(asset));
        const result=await (await w.apply(plan)).json();
        assert.equal(result.simulated,true);
        assert.equal((await w.apply(plan)).status,404);
    }
    await w.restart();
    const report=async()=> (await w.tool('campaign_performance',{channel:'DISPLAY'})).result.results[0];
    const row=await report();
    assert.equal(row.metrics.conversions,4);
    assert.equal(row.campaignBudget.amountMicros,base.dailyBudgetMicros);
    const change={campaignId:row.campaign.id,channel:'DISPLAY',expectedBudgetMicros:base.dailyBudgetMicros,dailyBudgetMicros:'12000000'};
    await w.tool('propose_budget_optimization',change);
    assert.equal((await w.apply(await w.pending())).status,200);
    assert.equal((await report()).campaignBudget.amountMicros,change.dailyBudgetMicros);
    await w.tool('propose_budget_optimization',change);
    assert.equal((await w.apply(await w.pending())).status,409);
    await w.apply(await w.pending(),'discard');
    assert.match((await w.tool('video_campaign_report',{})).request.body.query,/VIDEO/);
    assert.equal(w.calls.length,0);
});

test('bulk approval submits one job, tracks outcomes and paginates partial failures',async()=>{
    const w=await workspace();
    await w.tool('propose_display_campaign',display);
    const {result}=await (await w.apply(await w.pending())).json();
    const campaignIds=[result.campaignId,...Array.from({length:202},(_,i)=>String(i+1))];
    await w.tool('propose_bulk_pause',{campaignIds});
    const receipt=await (await w.apply(await w.pending())).json();
    assert.equal(receipt.uploaded,203);
    const jobId=receipt.jobId;
    assert.equal((await w.tool('batch_job_status',{jobId})).result.results[0].batchJob.status,'DONE');
    const page=(await w.tool('batch_job_results',{jobId})).result;
    assert.equal(page.results[0].status.code,0);
    assert.equal(page.results[1].status.code,3);
    assert.equal((await w.tool('batch_job_results',{jobId,pageToken:page.nextPageToken})).result.results[0].operationIndex,'10');
    assert.equal(w.calls.length,0);
});

test('manager routing reaches the installed client through reads and approved writes only',async()=>{
    const w=await workspace(async r=>Response.json({results:[]}));
    assert.equal(installationType(url+'mcc/'+customer+'/'+customer),'unsupported');
    assert.equal(installationType(url+'mcc/'+manager+'/simulation'),'unsupported');
    await w.tool('campaign_performance',{channel:'DISPLAY'});
    await w.tool('propose_display_campaign',display);
    assert.equal(w.calls.length,1);
    const proposal=await w.pending();
    assert.equal(proposal.manager,manager);
    assert.equal((await w.apply(proposal)).status,200);
    assert.equal(w.calls.length,2);
    for(const r of w.calls){
        assert.equal(r.headers.get('login-customer-id'),manager);
        assert.ok(r.url.startsWith('https://googleads.googleapis.com/v26/'+root+'/googleAds:'));
    }
    assert.deepEqual(await w.calls[1].json(),proposal.operations[0].body);
});

test('guarded upload stages a large image without disclosing bytes and accepts bulk JSON',async()=>{
    const w=await workspace(),path=w.base+'/ads-upload';
    const image=new Uint8Array(1024*1024);image.set([137,80,78,71,13,10,26,10]);
    const headers={'content-type':'image/png'};
    assert.equal((await w.request(path,image,{...headers,role:'viewer'})).status,403);
    assert.equal((await w.request(path,image,{...headers,origin:'https://other.example'})).status,403);
    assert.equal((await w.request(path,image,{...headers,tenant:'other'})).status,404);
    assert.equal((await w.request(path,image,headers)).status,201);
    const plan=await w.pending();
    assert.equal(plan.upload.bytes,image.length);
    assert.ok(JSON.stringify(plan).length<1024);
    assert.equal((await w.request(path,image,headers)).status,409);
    assert.match(await (await w.apply(plan)).text(),/assets\/1001/);
    assert.equal((await w.request(path,[{campaignOperation:{remove:'customers/3333333333/campaigns/1'}}])).status,400);
    const ops=Array.from({length:300},(_,i)=>({campaignOperation:{remove:root+'/campaigns/'+(i+1)}}));
    assert.equal((await w.request(path,ops)).status,201);
    assert.equal((await w.pending()).operations.length,300);
    assert.equal(w.calls.length,0);
});
test('chunked video sends the exact offsets and strips session URLs from receipts',async()=>{
    const bytes=new Uint8Array(2*1024*1024+13);
    bytes.set([102,116,121,112],4);
    const headers={'content-type':'video/mp4','x-video-confirm':'simulate','x-video-disclosure':'NON_GENERATIVE_CONTENT',
        'x-video-title':'Demo','x-video-bytes':String(bytes.length)};
    const sim=await workspace();
    assert.equal((await sim.request(sim.base+'/ads-video',bytes,headers)).status,200);
    assert.equal(sim.calls.length,0);
    const calls=[];
    const mock=adsTransport(url+'mcc/'+manager+'/'+customer,async(input,init)=>{
        const r=new Request(input,init);calls.push(r);
        if(calls.length===1)return new Response(null,{headers:{'x-goog-upload-url':'https://googleads.googleapis.com/session?opaque=hidden'}});
        return Response.json({resourceName:root+'/youTubeVideoUploads/1'});
    });
    const request=()=>new Request(origin,{method:'POST',headers:{...headers,'x-video-confirm':'upload'},body:bytes});
    const receipt=await streamVideo(request(),customer,'fake',mock);
    assert.doesNotMatch(JSON.stringify(receipt),/hidden/);
    assert.ok(calls.every(c=>c.headers.get('login-customer-id')===manager));
    assert.deepEqual(calls.slice(1).map(c=>c.headers.get('x-goog-upload-offset')),['0','1048576','2097152']);
    assert.equal(calls.at(-1).headers.get('x-goog-upload-command'),'upload, finalize');
    await assert.rejects(streamVideo(request(),customer,'fake',async()=>new Response(null,{headers:{'x-goog-upload-url':'https://other.example/'}})));
});
test('missing sequence tokens stop submission without replaying earlier operations',async()=>{
    const ops=Array.from({length:101},()=>({campaignOperation:{remove:root+'/campaigns/1'}}));
    const seen=[];
    const result=await runBatch(customer,ops,async call=>{
        seen.push(call.method);
        return seen.length===1?{result:{result:{resourceName:root+'/batchJobs/3'}}}:{result:{totalOperations:'100'}};
    });
    assert.equal(result.status,'CHECK_JOB');
    assert.equal(result.jobId,'3');
    assert.equal(seen.length,2);
});
