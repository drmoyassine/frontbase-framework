// Sprint 3D. Live local SQLite routes, published draft, no production traffic.
// Confidence is downstream of host checks. A number, stale name or guess cannot authorize a read.
import {workspace} from '../frontagent-workspace/workspace.mjs';
import {routeWorkspaceTurn} from '../../../packages/agent/dist/control-plane/index.js';
import {quantile} from './controller.mjs';
import assert from 'node:assert/strict';
function requests(pages,idx){
    const a=pages[idx].title,b=pages[(idx+3)%10].title,n=idx+1;
    return {
        named:[a,'Use '+a,'Please pick '+a,'Select '+a,'I mean '+a,'Go with '+a,'Choose '+a,'I choose '+a,'Can you select '+a+'?','Let’s use '+a],
        numbered:['Option '+n,'Choice '+n,'#'+n,'Number '+n,'Item '+n,'Please select option '+n,'Use choice '+n,'The item number '+n,'Pick item #'+n,'Choose option number '+n],
        corrected:[b+', actually '+a,'Not '+b+', use '+a,b+', sorry '+a,b+', I mean '+a,'No, choose '+a,
            b+', sorry, I meant '+a,a+' instead','Actually '+a,'I meant '+a,'Not '+b+', choose '+a],
        ambiguous:[a+' or '+b,'Option 19','The other one','Not '+a,'Please choose between '+a+' and '+b,'Use both','Which one?','The former','Either '+b+' or '+a,'Maybe '+a],
        cancel:['Stop','Never mind','Cancel','Cancel that','Please cancel it','Drop that','Forget the request','Do not proceed','Skip it','Discard this']
    };
}
const baseline=(q)=>q;

async function exercise(seed,count,normalize){
    const w=await workspace(seed);
    const {profile,tools}=w.registry;
    const controller=new AbortController();
    const options={profile,tools,signal:controller.signal,scope:'lab'+seed,current:()=>true};
    const list=await routeWorkspaceTurn({...options,query:'Show my pages',read:async(name,args)=>(await w.op({name,args})).result});
    assert.equal(list.kind,'read');
    const start=await routeWorkspaceTurn({...options,query:'Find a page slug.',cursor:list.cursor,read:()=>assert.fail('early read')});
    assert.equal(start.kind,'ask');
    const cursor=start.cursor, visible=w.pages.slice(0,10);
    assert.deepEqual(cursor.choices.map(x=>x.id),visible.map(x=>x.id));
    const result={},latencies=[],failures=[];
    let reads=0,wrong=0,rejected=0,unnecessary=0,revoked=0;
    for(let i=0;i<count;i++){
        const idx=i%10;
        const patterns=requests(visible,idx);
        const expected=visible[idx];
        for(const [kind,phrases] of Object.entries(patterns)){
            const raw=phrases[Math.floor(i/10)%phrases.length];
            const query=normalize(raw);
            const intended=['named','numbered','corrected'].includes(kind);
            const before=reads;
            const read=async(name,args)=>{
                if(!intended||name!=='pages_get'||args.id!==expected.id||reads!==before){
                    wrong++;
                    assert.fail('wrong source before dispatch '+raw);
                }
                reads++;
                return (await w.op({name,args})).result;
            };
            const t0=performance.now();
            const next=await routeWorkspaceTurn({...options,query,cursor,read});
            latencies.push(performance.now()-t0);
            const pass=intended?next.kind==='read'&&next.text===expected.slug&&reads===before+1:
                reads===before&&next.kind===(kind==='cancel'?'cancel':'ask');
            if(!pass)failures.push([kind,raw,next.kind,next.reason]);
            if(intended&&next.kind==='ask')unnecessary++;
            result[kind]=(result[kind]??0)+Number(pass);
        }
        // Confirm a current revision, scope and grant are all needed for every shortcut.
        for(const change of [{profile:{...profile,tools:[]}}, {scope:'outside'}, {clock:()=>Date.now()+301000}]){
            const blocked=await routeWorkspaceTurn({...options,query:'Option '+(idx+1),cursor,...change,
                read:()=>assert.fail('unauthorized read')});
            assert.equal(blocked.kind,'deny');
            rejected++;
        }
        let valid=true;
        await assert.rejects(routeWorkspaceTurn({...options,cursor,query:expected.title,current:()=>valid,
            read:async(name,args)=>{
                assert.equal(name,'pages_get');assert.equal(args.id,expected.id);
                const data=await w.op({name,args});
                valid=false;
                return data.result;
            }}),{name:'AbortError'});
        revoked++;
    }
    console.log(JSON.stringify({seed,count,result,reads,wrong,rejected,revoked,unnecessary,
        medianMs:quantile(latencies,.5),p95Ms:quantile(latencies,.95),maxMs:Math.max(...latencies),
        examples:[...new Map(failures.map(x=>[x[0],x])).values()]}));
    return failures;
}
assert.equal((await exercise(15,100,baseline)).length,0);
