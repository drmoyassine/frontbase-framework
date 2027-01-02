// Protected release jobs submit a reviewed, exact receipt. No posting by default.
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

export async function deliver(input,env,send=fetch){
    const url=new URL(env.SUPPORT_ORIGIN);
    assert.equal(url.origin,env.SUPPORT_ORIGIN);
    assert.equal(url.protocol,'https:');
    assert.ok(env.SUPPORT_RECEIPT_KEY?.length>=32);
    assert.match(input.sha,/^[a-f0-9]{40}$/);
    assert.ok(Number.isSafeInteger(input.pr)&&input.pr>0);
    assert.ok(Number.isSafeInteger(input.issue)&&input.issue>0);
    assert.ok(['opened','testing','merged','verified','withdrawn','failed'].includes(input.action));
    if(['verified','merged'].includes(input.action))assert.equal(input.passed,true);
    if(['verified','withdrawn'].includes(input.action)){
        assert.equal(input.environment,'production');
        assert.ok(['Cloud','npm','Docker'].includes(input.distribution)&&input.version);
    }
    const time=String(Date.now()),body=JSON.stringify(input);
    const signature=createHmac('sha256',env.SUPPORT_RECEIPT_KEY).update(time+'.'+body).digest('hex');
    const res=await send(new URL('/api/public/support/receipt',url),{method:'POST',redirect:'error',
        signal:AbortSignal.timeout(12000),body,headers:{'content-type':'application/json','X-Support-Time':time,'X-Support-Signature':signature}});
    if(!res.ok)throw Error('Roadmap delivery rejected ('+res.status+'). Review the sequence and last verified receipt.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
    const data=JSON.parse(readFileSync(0,'utf8'));
    if(!Array.isArray(data)||data.length>200)throw Error('Expected an ordered list of up to 200 receipts');
    for(const entry of data)await deliver(entry,process.env,process.argv.includes('--send')?fetch:async()=>new Response());
    console.log(data.length,process.argv.includes('--send')?'receipts acknowledged':'receipts checked offline');
}
