// Parameterized invariant checks. Rotations test mechanics, never independent NLP accuracy.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {createClarifier}=await import(pathToFileURL(process.env.CLARIFIER??resolve('packages/agent/src/control-plane/clarification.ts')));
function setup(i){
    const scope={workspace:'org'+(i%5),user:'actor'+i,session:'auth'+(i%4),agent:'worker'+(i%7),revision:'r1',permissions:'p2',chat:'chat'+i};
    const [op,field,other]=[['package','weight','status'],['asset','owner','cost'],['room','code','floor'],['order','address','value']][i%4];
    const choices=Array.from({length:3+i%9},(_,j)=>op+'-'+i+'-'+j);
    const host={scope,choices,operations:[{key:op,write:false,fields:[field,other]},{key:'set',write:true,fields:['name']}]};
    const id=choices[i%choices.length],alt=choices[(i+1)%choices.length];
    return {host,id,alt,begin:{kind:'begin',key:op},reply:{kind:'answer',ids:[id]},field,other};
}
for(const category of ['partial','single','competing','change','replace','cancel','replay','expiry','restart','boundary','review','late']){
    test('100 synthetic rotations · '+category, async()=>{
        for(let i=0;i<100;i++){
            const {host,id,alt,begin,reply,field,other}=setup(i);
            let seq=0,c=createClarifier(),result;
            const step=(input,h=host,clock=i)=>c.step(h,++seq,input,clock,1000);
            const start={...begin,field};
            const signal=new AbortController().signal;
            if(category==='partial'){
                assert.equal(step(begin).need,'target');
                assert.equal(step(reply).need,'field');
                result=step({kind:'answer',field});
            }else if(category==='competing'){
                assert.equal(step({...start,ids:[alt,id]}).need,'choose');
                result=step(reply);
            }else if(category==='change'){
                assert.equal(step({...begin,ids:[alt]}).need,'field');
                result=step({...reply,correct:true,field});
            }else if(category==='review'){
                const first=step({kind:'begin',key:'set',field:'name',ids:[alt],value:'test'});
                assert.equal(first.kind,'review');
                result=step({...reply,correct:true});
                assert.deepEqual(result,{kind:'review',key:'set',id,field:'name',value:'test'});
                assert.equal(await c.read(result,()=>host,()=>i,signal,async()=>1),undefined);
                continue;
            }else{
                assert.equal(step(start).need,'target');
                if(category==='cancel'||category==='replace'){
                    assert.equal(step({kind:category}).kind,category==='cancel'?'cancel':'pass');
                    assert.equal(step(reply).kind,'orphan');
                    continue;
                }
                if(category==='expiry'){
                    assert.equal(step(reply,host,i+1000).kind,'stop');
                    continue;
                }
                if(category==='restart')c=createClarifier(seq,JSON.parse(JSON.stringify(c.checkpoint())));
                if(category==='boundary'){
                    const k=Object.keys(host.scope)[i%7];
                    assert.deepEqual(step(reply,{...host,scope:{...host.scope,[k]:'changed'}}),{kind:'stop'});
                    assert.equal(step(reply).kind,'orphan');
                    continue;
                }
                result=step(reply);
                if(category==='replay')assert.equal(c.step(host,seq,reply,i,1000).kind,'duplicate');
            }
            assert.equal(result.kind,'read');
            assert.equal(result.id,id);
            assert.equal(result.field,field);
            let dispatched=0;
            const invoke=()=>c.read(result,()=>host,()=>i,signal,async(k,f)=>{
                assert.equal(k,id);assert.equal(f,field);dispatched++;
                if(category==='late')assert.equal(step({kind:'answer',field:other,correct:true}).field,other);
                return k;
            });
            assert.deepEqual(await Promise.all([invoke(),invoke()]),[category==='late'?undefined:id,undefined]);
            assert.equal(dispatched,1);
        }
    });
}
