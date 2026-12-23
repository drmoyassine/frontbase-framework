// Sprint 3E. Exercise faults at each asynchronous boundary without allocating any weights.
import assert from 'node:assert/strict';
import {localQueue} from './queue.mjs';
import {withLocalCost} from './cost.mjs';
for(const via of ['deny','ask','exact','defer','direct']){
    const route={via};
    assert.equal(withLocalCost(route,0,null),route);
}
const high={via:'bounded'};
for(const recent of [[],[1],[0,1],[4,NaN],[1,Infinity],undefined])assert.equal(withLocalCost(high,3,recent).via,'defer');
assert.equal(withLocalCost(high,45,[20,40],6).via,'defer');
assert.equal(withLocalCost(high,46,[20,40],6).via,'bounded');
assert.equal(withLocalCost(high,Infinity,[20,40],6).via,'defer');
assert.equal(withLocalCost(high,46,[20,40],-1).via,'defer');
let controls=0;
for(let trial=0;trial<2;trial++){
    for(const stage of ['before','wait','ready','loading','render','answer','after','absent','failure','close']){
        const called=[],visible=[],clean=[];
        let current=true,barrier;
        const first=Promise.withResolvers();
        const next=Promise.withResolvers();
        const controller=new AbortController();
        const stop=()=>{if(trial%2)controller.abort();else current=false;};
        const owner={signal:controller.signal,current:()=>current,emit:v=>visible.push(v)};
        const other={signal:new AbortController().signal,current:()=>true,emit(){assert.fail('Wrong chat');}};
        const queue=localQueue({
            async ready(id){
                called.push('check:'+id);
                if(stage==='ready'&&id==='B')stop();
                return id!=='B'||stage!=='absent';
            },
            async execute({id},job){
                called.push('run:'+id);
                if(id==='A'){first.resolve();await next.promise;}
                if(id==='B'){
                    job.loading(true);
                    if(stage==='loading'){stop();job.guard();}
                    if(stage==='failure')throw Error('Could not open');
                    job.loading(false);
                    if(stage==='render')stop();
                    job.emit(id);
                    if(stage==='answer')stop();
                    if(stage==='close')barrier=queue.close();
                }
                return {id};
            },
            async drop(){clean.push(true);}
        });
        const a=queue.submit({id:'A'},other);
        if(stage==='before')stop();
        const b=queue.submit({id:'B'},owner).catch(e=>e.name);
        await first.promise;
        if(stage==='wait')stop();
        next.resolve();
        assert.equal((await a).id,'A');
        const reply=await b;
        if(['before','wait','ready','render','answer','close'].includes(stage))assert.equal(reply,'AbortError');
        if(stage==='absent')assert.equal(reply.status,'unavailable');
        if(['loading','failure'].includes(stage)){
            assert.equal(reply,stage==='loading'?'AbortError':'Error');
            assert.equal(clean.length,1);
        }
        if(['before','wait'].includes(stage))assert(!called.includes('check:B'));
        if(['ready','before','wait','absent'].includes(stage))assert(!called.includes('run:B'));
        if(stage==='after')assert.equal(reply.id,'B');
        if(stage==='close'){
            await barrier;
            await assert.rejects(queue.submit({id:'new'},other),{name:'AbortError'});
        }else{
            assert.equal((await queue.submit({id:'new'},other)).id,'new');
            await queue.close();
        }
        assert.deepEqual(visible,['answer','after','close'].includes(stage)?['B']:[]);
        controls++;
    }
}
console.log('Queue boundary controls',controls);
