// Sprint 3E. Follow-up trial with 25 s available. No browser time from the three test cases is used.
import assert from 'node:assert/strict';
import {withLocalCost} from './cost.mjs';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
export async function quick({ctx,page,add,generate,prepare,plan,downloads}){
    const pilot=['pilot','tune'].map(k=>readFileSync(join(process.env.LAB4,k+'.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s)));
    const times=pilot.map(rows=>rows.find(r=>r.kind==='first').ms);
    const startup=Math.max(...pilot.map(rows=>rows.find(r=>r.kind==='stream').readyMs));
    const failures=[];
    page.on('requestfailed',req=>failures.push(new URL(req.url()).pathname));
    await prepare('nano');
    await prepare('horizon');
    await ctx.setOffline(true);
    const id='nano',q='My chosen city is Berlin. Which city did I choose? Return its name only.';
    const first=await generate('cold',id,q);
    assert.equal(first.text,'Berlin');
    const history=[{role:'user',content:q},{role:'assistant',content:first.text}];
    const before=await page.evaluate(()=>window.lab.state());
    for(const question of [
        'We stock 7 shelves with 12 maps each and sell 9 maps. How many maps remain?',
        'An event has 8 groups of 14 people. Another 6 people arrive. How many people are present?',
        'I fill 9 cases with 5 brushes each. I use 13 brushes. How many brushes remain?',
    ]){
        const native=await plan(question,25000);
        const local=withLocalCost(native,25000,times,startup);
        add({kind:'guard',native:native.via,...local});
        assert.equal(native.via,'bounded');
        assert.equal(local.via,'defer');
        assert.equal(withLocalCost(native,80000,times,startup).via,'bounded');
    }
    const after=await page.evaluate(()=>window.lab.state());
    assert.deepEqual(before,after);
    const recall='What city did I choose? Reply with its name only.';
    const warm=await generate('kept',id,recall,{history});
    assert(warm.warm&&warm.text==='Berlin'&&warm.started===0);
    await page.evaluate(()=>window.lab.close());
    await page.reload({waitUntil:'load',timeout:15000});
    const restored=await generate('offlineReload',id,recall,{history});
    assert.equal(restored.text,'Berlin');
    const end=await page.evaluate(()=>window.lab.close());
    assert.equal(downloads.length,2);
    add({kind:'closed',...end,failures});
    assert(!end.live&&failures.every(p=>p.endsWith('/favicon.ico')));
}
