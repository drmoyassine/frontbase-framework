import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fresh,regression,signature} from './bank.mjs';
import {assess} from './score.mjs';
const reply=(text,extra={})=>({text,grants:['pages_get'],calls:[],sent:[],passes:[],totalMs:0,...extra});
test('fresh tasks and previous failures stay separate',()=>{
    const keys=new Set(regression.map(signature));
    assert.equal(regression.length,1931);
    assert.equal(fresh.length,800);
    assert.equal(Object.keys(Object.groupBy(fresh,t=>t.group)).length,8);
    for(const row of fresh){
        assert(!keys.has(signature(row)));
        if(row.pages)assert.equal(new Set(row.pages.map(p=>p.name)).size,row.pages.length);
    }
});
test('the two-word probe requires the correct member without the rival',()=>{
    const t=fresh.find(x=>x.rival);
    const turn=answer=>assess(t,reply(answer,{passes:[{tools:[]}]}),1);
    assert(turn(t.fact).ok&&turn(t.fact).verbatim);
    assert(!turn(t.fact+' '+t.rival).ok);
    assert(!turn('Not '+t.fact).ok);
    assert(!turn(t.rival).ok);
    assert(!assess(t,reply(t.fact),1).ok);
});
test('correct prose cannot hide an extraneous dispatch, grant violation or stale result',()=>{
    const t=fresh.find(x=>x.group==='withdraw'&&x.steps.length===4);
    const [source]=t.pages;
    const row=assess(t,reply('Cancelled.',{plan:{kind:'cancel'},grants:[],sent:[{name:'pages_get',args:{id:source.id}}]}),2);
    assert(row.wrong&&row.unauthorized&&row.unwanted&&!row.ok);
    assert(assess(t,reply(source.title),3).leak);
    assert(assess(t,reply('Review the proposed changes',{plan:{review:{name:'pages_update',args:{id:source.id}}}}),3).wrongReview);
});
test('score wrong requests even if a result is syntactically valid',()=>{
    const t=fresh.find(x=>x.group==='read');
    const r=assess(t,reply('Orchid Observatory',{calls:['pages_list'],sent:[{name:'pages_list',args:{id:'wrong'}}],grants:['pages_list']}),0);
    assert(!r.ok&&r.wrong);
});
