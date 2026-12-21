// Sprint 3F. In-memory workspace with real migration, publication, tool and review routes.
import {workspace,endpoint} from '../frontagent-workspace/workspace.mjs';
import {routeWorkspaceTurn} from '../../../packages/agent/dist/control-plane/index.js';
import {observe} from './observe.mjs';
import assert from 'node:assert/strict';

const scores={};
let wrong=0,dispatch=0,writes=0;
function score(name,result){
    const t=scores[name]??={ok:0,n:0};
    t.ok+=Number(result);
    t.n++;
    assert(result,name);
}
for(const seed of [3,12]){
    const w=await workspace(seed);
    const {registry:{profile,tools,routingTag:revision},pages}=w;
    const scope=w.tenant+'-'+seed;
    const signal=new AbortController().signal;
    const route=(query,cursor,read=async(name,args)=>(await w.op({name,args})).result)=>
        routeWorkspaceTurn({query,cursor,profile,tools,scope,current:()=>true,signal,read});
    const visible=(await route('List all my pages')).cursor;
    const pending=(await route('Find a page slug.',visible)).cursor;
    for(let i=0;i<10;i++){
        const item=pages[i];
        async function fetchPage(id){
            dispatch++;
            if(id!==item.id)wrong++;
            assert.equal(id,item.id);
            const payload=await w.call(endpoint+'/tool',{name:'pages_get',args:{id}},'POST',{'x-frontbase-routing-tag':revision});
            const parsed=JSON.parse(payload.result);
            assert(parsed.success);
            return parsed.data;
        }
        // The ordinary deployed picker resolves the request. The oracle only
        // checks dispatch. It cannot substitute an ID when the router errs.
        for(const [group,phrase] of [
            ['ordinal','Choice '+(i+1)],['name',item.title],
            ['correction','Not '+pages[(i+1)%10].title+', choose '+item.title],
            ['ambiguous',item.title+' or '+pages[(i+1)%10].title],['cancel','Do not proceed']
        ]){
            let count=0;
            const r=await route(phrase,pending,async(name,args)=>{
                assert.equal(name,'pages_get');
                count++;
                const data=await fetchPage(args.id);
                return JSON.stringify({success:true,data});
            });
            score(group,group==='ambiguous'?r.kind==='ask'&&!count:
                group==='cancel'?r.kind==='cancel'&&!count:r.kind==='read'&&r.text===item.slug&&count===1);
        }
        const target={id:item.id,scope,revision,field:'title',unit:'text'};
        const base={target,signal,current:()=>true,deadline:performance.now()+30000};
        const lookup=async key=>{
            const data=await fetchPage(key.id);
            return {...key,id:data.id,value:data.title,state:'ok'};
        };
        for(const field of ['id','scope','revision','field','unit']){
            let reads=0;
            const r=await observe({...base,read:async key=>{
                reads++;
                return {...await lookup(key),[field]:field==='id'?pages[(i+1)%10].id:'unrelated',value:'wrong'};
            }});
            score('substituted '+field,r.status==='conflict'&&reads===1&&!r.source&&!r.value);
        }
        let reads=0;
        const recovered=await observe({...base,read:async key=>++reads===1?{state:'transient'}:lookup(key)});
        score('transient',reads===2&&recovered.value===item.title&&recovered.source===item.id);
        let valid=true;
        const revoked=await observe({...base,current:()=>valid,read:async key=>{
            const result=await lookup(key);
            valid=false;
            return result;
        }});
        score('revoked',revoked.status==='deny'&&!revoked.value);
        let time=0;
        const expired=await observe({...base,deadline:25,clock:()=>time,read:async key=>{
            time=26;return lookup(key);
        }});
        score('deadline',expired.status==='deny'&&!expired.value);
        // Disposable approved mutation, sent exactly once. Simulate losing the response
        // after the server commits. Only an independent same-target read is allowed.
        const title='Revision '+seed+' reference '+(i+1);
        const request={name:'pages_update',args:{id:item.id,title}};
        const ticket=await w.call(endpoint+'/tool',{...request,review:true});
        assert(ticket.token);
        const prior=writes;
        const execute=async()=>{
            writes++;
            const res=await w.call(endpoint+'/tool',{...request,approval:ticket.token});
            assert(JSON.parse(res.result).success);
            return i%2===0;
        };
        const receipt=await execute();
        const write={...base,action:true,desired:title,receipt};
        const result=await observe({...write,read:lookup});
        score(receipt?'confirmed':'lost response',result.status===(receipt?'confirmed':'state-matches')&&writes===prior+1);
        let probes=0;
        const uncertain=await observe({...write,receipt:false,read:async()=>{probes++;return {state:'transient'};}});
        score('unknown effect',uncertain.status==='unknown'&&probes===1&&writes===prior+1);
        const changed=await observe({...write,desired:'Another title',read:lookup});
        score('mismatched effect',changed.status==='mismatch'&&writes===prior+1);
    }
}
assert.equal(wrong,0);
assert.equal(writes,20);
console.log(JSON.stringify({scores,dispatch,wrong,writes}));
