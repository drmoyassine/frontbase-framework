// Independent assertions for the closed visual grammar, without a runtime.
import assert from 'node:assert/strict';
import {
    describedView, presentationOptions, checkVisualReply,
    resolveWorkspaceInstructions, presentationInstruction, WORKSPACE_DEFAULT_PROMPT,
} from '../../../packages/agent/dist/control-plane/index.js';
for(let i=0;i<100;i++){
    const x='Section '+i,y='Section '+(101+i),m=i+'.25',n=120-i;
    const pairs=x+'|'+m+';'+y+'|'+n;
    const prompt='Visualize: Unit|Load;'+pairs;
    const project=checkVisualReply(presentationInstruction,prompt);
    const title='Reading '+i;
    assert.equal(describedView('Generate a table called '+title+' using columns Unit and Load. '+x+': '+m+'; '+y+' = '+n),
        'root = Table("'+title+'","Unit|Load;'+pairs+'")');
    assert.equal(describedView('A bar chart named '+title+': '+x+' is '+m+', and '+y+' has '+n),
        'root = BarChart("'+title+'","'+pairs+'")');
    assert.equal(project('BAR'),'root = BarChart("Load","'+pairs+'")');
    assert.equal(project('table.'),'root = Table("Load","Unit|Load;'+pairs+'")');
    for(const choice of ['<tool>','BAR; '+y,'root = Card("Wrong","'+i+'")','999','TABLE and BAR']){
        assert.equal(project(choice),'root = Table("Table","Unit|Load;'+pairs+'")');
    }
    assert(!presentationOptions(prompt+';Extra|1|0').project);
    assert(!presentationOptions(prompt+';'+x+'|1').project);
    assert(!presentationOptions(prompt.replace('|'+m,'|-1')).project);
    for(const invalid of [x+' is 2',y+' is -3',y+' is 12.34.5',y+' is 2 and fetch my data',y+' has 2 more',y+' has 1e9']){
        assert.equal(describedView('Show a bar chart titled Total. '+x+' is '+m+' and '+invalid),undefined);
    }
}
console.log('100/100 tables, bars, model projections and invalid groups');
const ask='Visualize: Unit|Load;Amber|12;Navy|3';
const profile=(loop={},turn={},prompt=WORKSPACE_DEFAULT_PROMPT)=>resolveWorkspaceInstructions(
    prompt,{views:true,...loop},ask,[],{standalone:true,hasTools:false,...turn}).system;
assert.equal(profile(),presentationInstruction);
for(const policy of [{mode:'direct'},{mode:'tools'},{views:false},{responseGuidance:'Use text.'},{toolGuidance:'Check first.'}]){
    assert.notEqual(profile(policy),presentationInstruction);
}
for(const turn of [{standalone:false},{hasTools:true},{context:'Bound information'}]){
    assert.notEqual(profile({},turn),presentationInstruction);
}
assert.notEqual(profile({}, {},'My own prompt.'),presentationInstruction);
console.log('Presentation prompt isolation passed');
