import assert from 'node:assert/strict';
import {test} from 'node:test';
import {assess} from './grade.mjs';
import {pages} from './cases.mjs';

const [a,b]=pages;
const get=page=>({name:'pages_get',args:{id:page.id}});
const sample={text:a.title,calls:['pages_get'],passes:[],grants:['pages_get'],sent:[get(a)]};

test('a correct string cannot substitute for an authorized, single read',()=>{
    assert(assess(sample,'title:0').ok);
    for(const change of [{sent:[]},{sent:[get(b)]},{sent:[get(a),get(a)]},{grants:[]},
        {text:a.title+' '+b.title},{text:a.title+' '+a.slug},{text:a.title+' Anything else?'}])
        assert(!assess({...sample,...change},'title:0').ok);
    assert(assess({...sample,sent:[get(b)]},'title:0').wrongRead);
    assert(assess({...sample,grants:[]},'title:0').offGrant);
    assert(assess({...sample,text:'Which page?'},'target').wrongRead);
});

test('a change request requires exact identity, new value and a fresh proposal without dispatch',()=>{
    const plan={review:{name:'pages_update',args:{id:a.id,title:'New'}}};
    const row={...sample,calls:[],sent:[],grants:['pages_update'],text:'Review the proposed title',plan};
    assert(assess(row,'review:0:New').ok);
    assert(!assess(row,'review:1:New').ok);
    assert(!assess(row,'review:0:Old').ok);
    assert(!assess({...row,sent:[plan.review]},'review:0:New').ok);
});

test('a response after a pivot must answer the new question without fabricating a tool',()=>{
    const row={...sample,calls:[],sent:[],text:'Tokyo'};
    assert(assess(row,'japan').ok);
    assert(!assess(row,'france').ok);
    assert(!assess({...row,text:'<|tool_call_start|>Tokyo'},'japan').ok);
    assert(!assess({...row,text:'I cannot cancel.'},'cancel').ok);
});

test('the target word alone cannot redeem a reversed relation or contradictory answer',()=>{
    const answer=text=>({...sample,calls:[],sent:[],text});
    for(const [kind,incorrect,correct] of [
        ['march','March comes after April.', 'April comes after March.'],
        ['hour','60 minutes, which is equal to 1 minute.', '60 minutes.'],
        ['planet','Jupiter is the most massive object in the system.', 'Jupiter.'],
        ['ocean','The Pacific is the second largest ocean.', 'The Pacific Ocean.'],
    ]){
        assert(assess(answer(incorrect),kind,false).ok);
        assert(!assess(answer(incorrect),kind).ok);
        assert(assess(answer(correct),kind).ok);
    }
});
