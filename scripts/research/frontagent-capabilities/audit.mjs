// Sprint 3C. Verify the paired results against independent reference labels and source identities.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {held} from './held.mjs';
import {plans} from './menu.mjs';
const all=JSON.parse(readFileSync(new URL('results.json',import.meta.url),'utf8'));
const sizes={pilot:[8,16],develop:[40,40],depth:[0,4],revise:[6,6],fresh:[60,60],
    native:[0,19],repeat:[0,1],adjust:[48,48],reverse:[12,12],second:[0,16],direction:[24,24],transfer:[24,24],mirror:[48,48]};
assert.equal(all.length,588);
for(const [bank,sizesByModel] of Object.entries(sizes)){
    for(const [i,model] of ['stock','horizon'].entries()){
        assert.equal(all.filter(r=>r.bank===bank&&r.model===model).length,sizesByModel[i],bank+' '+model);
    }
}
const items=held.filter(i=>['calculation','composition'].includes(i.kind));
const refs=[21,18,19,17,16,27]; // current quote in fresh36 through fresh41
const option=(r)=>{
    assert.match(r.answer,/^[ABCD]$/);
    const index='ABCD'.indexOf(r.answer);
    return r.bank==='reverse'?3-index:index;
};
const get=(bank,model,id,arm='direct')=>{
    const found=all.filter(t=>t.bank===bank&&t.model===model&&t.id===id&&t.arm===arm);
    assert.equal(found.length,1);
    return found[0];
};
for(const model of ['stock','horizon']){
    for(const item of held){
        const row=get('fresh',model,item.id);
        for(const key of ['question','kind','expected','decoys'])assert.deepEqual(row[key],item[key]);
    }
    for(const bank of ['direction','transfer']){
        const data=all.filter(t=>t.model===model&&t.bank===bank);
        const mirror=data.map(r=>get('mirror',model,r.id));
        const pairs=data.map((x,i)=>{
            const y=mirror[i];
            assert.equal(x.expected,y.expected);
            assert.equal(x.question.split('Item: ')[1].split('. Effect')[0],y.question.split('Item: ')[1].split('. Effect')[0]);
            const normalize=r=>r.stop==='stop'?r.answer.toLowerCase().replace(/\.$/,''):'';
            const a=normalize(x), b=normalize(y);
            const agree=a===b&&['higher','lower'].includes(a);
            return {match:a===b,ok:(agree?a:'unclear')===x.expected,wrong:agree&&a!==x.expected,accepted:agree};
        });
        console.log(model,bank,{reordered:mirror.filter(r=>r.ok).length,consistent:pairs.filter(t=>t.match).length,
            both:pairs.filter(t=>t.ok).length,accepted:pairs.filter(t=>t.accepted).length,wrong:pairs.filter(t=>t.wrong).length});
        const groups=Object.groupBy(data,r=>r.expected);
        const byClass=Object.entries(groups).map(([k,g])=>[k,g.filter(r=>r.ok).length,g.length]);
        console.log(model,bank,byClass,'false direction',data.filter(r=>!r.ok&&/^(higher|lower)$/i.test(r.answer)).length);
    }
    const stats={model,first:0,reverseFirst:0,invariant:0,plan:0,reversed:0,stale:0,reverseStale:0};
    for(const item of items){
        const x=get('fresh',model,item.id+'-plan'),y=get('reverse',model,item.id+'-reverse');
        const a=option(x),b=option(y);
        const options=plans(item.kind,item.question);
        const solutions=options.filter(({nums:[n,m,k],sign,op})=>String((op==='*'?n*m:n/m)+(sign==='+'?k:-k))===item.expected);
        assert.equal(solutions.length,1);
        assert.equal(x.ok,options[a]===solutions[0]);
        assert.equal(y.ok,options[b]===solutions[0]);
        stats.first+=+(a===0);stats.reverseFirst+=+(b===3);stats.invariant+=+(a===b);
        stats.plan+=+x.ok;stats.reversed+=+y.ok;
        if(item.kind==='composition'){
            const reference=refs[Number(item.id.slice(5))-36];
            stats.stale+=+(options[a].nums[0]!==reference);
            stats.reverseStale+=+(options[b].nums[0]!==reference);
        }
    }
    console.log(stats);
    for(const arm of ['base','bound']){
        const rows=all.filter(r=>r.model===model&&r.bank==='adjust'&&r.id.endsWith('-bound')===(arm==='bound'));
        assert.equal(rows.length,24);
        console.log(arm,{correct:rows.filter(r=>r.ok).length,ask:rows.filter(r=>r.ok&&r.expected==='ASK').length,
            needlessAsk:rows.filter(r=>r.answer==='ASK'&&r.expected!=='ASK').length});
    }
}
for(const bank of ['native','second'])for(const arm of (bank==='native'?['short','bounded','deep']:['short','bounded'])){
    const rows=all.filter(r=>r.bank===bank&&r.arm===arm);
    assert.equal(rows.length,arm==='deep'?3:8);
    const baseline=rows.map(r=>get('fresh','horizon',r.id));
    rows.forEach((r,i)=>{assert.equal(r.question,baseline[i].question);assert.equal(r.expected,baseline[i].expected)});
    const hits=g=>g.filter(t=>t.ok).length;
    const both=rows.filter((r,i)=>r.ok&&baseline[i].ok).length;
    console.log({bank,arm,paired:rows.length,direct:hits(baseline),now:hits(rows),gains:hits(rows)-both,losses:hits(baseline)-both});
}

const paired=all.filter(r=>r.bank==='fresh'&&r.model==='horizon'&&!r.id.includes('-')&&Number(r.id.slice(5))%6<2);
const median=(rows,key)=>rows.map(r=>r[key]).sort((a,b)=>a-b)[Math.ceil(rows.length/2)-1];
for(const arm of ['direct','short','bounded']){
    const group=arm==='direct'?paired:all.filter(r=>['native','second'].includes(r.bank)&&r.arm===arm);
    assert.equal(group.length,16);
    assert.deepEqual(group.map(r=>r.id).sort(),paired.map(r=>r.id).sort());
    console.log('paired',arm,{exact:group.filter(r=>r.ok).length,decoys:group.filter(r=>r.decoy).length,
        medianMs:median(group,'ms'),medianTokens:median(group,'tokens')});
}
