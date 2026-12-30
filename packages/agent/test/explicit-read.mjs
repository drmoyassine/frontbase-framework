import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRead,literalWord,routeWorkspaceTurn,WORKSPACE_DEFAULT_PROMPT} from '../dist/control-plane/index.js';

test('single-field page read retains the supplied opaque identifier',()=>{
    const ids=['Kf9_A','z-321','V'.repeat(48),'D7a9cF72-d3ca-4321-89ce-2dcc373094d9'];
    for(const id of ids)for(const prefix of ['','Please ','Could you ','Can you please ','Will you ']){
        for(const tail of ['','?','!','.','  ']){
            const q=prefix+'Read the title of page with ID '+id+tail;
            assert.deepEqual(parseRead(q),{name:'pages_get',id});
        }
    }
    const read='Read the title of page with ID ';
    assert.equal(parseRead(read+'K'.repeat(64)).id,'K'.repeat(64));
    assert.equal(parseRead(read+'K'.repeat(65)),undefined);
    assert.equal(parseRead('Could you please '+read+'K'.repeat(64)+'?'),undefined); // 110 character ceiling
    for(const value of ['','x'.repeat(65),'one or two','-not','a/b','a?b','<foo>','a and delete it','a\n','two pages','a, then change it'])
        assert.equal(parseRead(read+value),undefined);
    assert.equal(parseRead('Do not '+read+'X1'),undefined);
});
test('unchanged authorization and response identity checks on the read synonym',async()=>{
    const query='Read the title of page with ID Br-8?';
    let calls=0,live=true;
    const route=(grants,returned='Br-8',revoke=false)=>routeWorkspaceTurn({
        profile:{name:'Test',systemPrompt:WORKSPACE_DEFAULT_PROMPT,skills:[],tools:grants,loop:{mode:'smart'}},
        tools:[{name:'pages_get',write:false}],scope:'mock',current:()=>live,query,signal:new AbortController().signal,
        read:async(name,args)=>{
            assert.equal(name,'pages_get');assert.deepEqual(args,{id:'Br-8'});calls++;
            if(revoke)live=false;
            return JSON.stringify({success:true,data:{id:returned,title:'Chosen'}});
        }
    });
    assert.equal((await route([])).kind,'deny');
    assert.equal((await route(['pages_get','pages_get'])).kind,'deny');
    assert.equal(calls,0);
    assert.equal((await route(['pages_get'])).text,'Chosen');
    await assert.rejects(route(['pages_get'],'br-8'));
    await assert.rejects(route(['pages_get'],'Br-8',true),{name:'AbortError'});
    assert.equal(calls,3);
});
test('initial casing accepts only a literal and preserves the remaining letters',()=>{
    assert.equal(literalWord('Change the first letter of aBc to uppercase. Give just one word.'),'ABc');
    assert.equal(literalWord('Capitalize the initial of the word river.'),'River');
    assert.equal(literalWord('Write ant in uppercase. Give just one word.'),'ANT');
    for(const ref of ['it','the page','id','title','p-33','title of page foo','example and delete it','a\nb'])
        assert.equal(literalWord('Change the first letter of '+ref+' to uppercase.'),undefined);
});
