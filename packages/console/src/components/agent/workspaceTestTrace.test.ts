import { inspectionRoute, readInspection, workspaceInspection } from '@frontbase/agent/control-plane';
import { describe, expect, it } from 'vitest';
import { observeTestTurn, type TestTrace } from './workspaceTestTrace';

describe('Workspace Test routing trace', () => {
    it('shows MiniLM outcomes and counts without exposing errors, model inputs or tool arguments', () => {
        const events: TestTrace[] = [];
        const trace = observeTestTurn('Test', 'Nano', 'Browser', {
            profile: null, defaultPrompt: 'Instructions', tools: [], skills: [],
        }, event => events.push(event));
        const outcomes = [
            'MiniLM off', 'MiniLM unavailable · exact reads only · 0 tools offered',
            'MiniLM unavailable · using granted tools · 1 tool offered',
            'MiniLM ready · 0 tools offered', 'MiniLM ready · 3 tools offered',
            'MiniLM skipped for direct read', 'MiniLM skipped for attachments', 'MiniLM skipped · no tools available',
        ];
        for (const outcome of outcomes) trace.status(outcome);
        trace.status('MiniLM unavailable · private message');
        trace.status('MiniLM ready · 2 tools offered · private arguments');
        expect(events.at(-1)?.steps.slice(1).map(step => step.title)).toEqual(outcomes);
        expect(JSON.stringify(events)).not.toContain('private');
    });
});

it('projects only allowed Studio fields and rejects invalid budgets or injected labels',()=>{
    const profile={name:'Private',systemPrompt:'Private',skills:[],tools:['secret'],
        loop:{mode:'smart' as const,turnBudgetMs:25000,maxToolSteps:2,maxModelPasses:3}};
    const route=inspectionRoute({kind:'read',reason:'untrusted name',text:'Private contents'});
    const clean=workspaceInspection(profile,route,0,false,'none');
    expect(clean).toMatchObject({route:'read',offered:0,passes:0,calls:0,deadline:25000});
    expect(readInspection(JSON.stringify({...clean,raw:'private',args:{secret:42}}))).toEqual(clean);
    const model=workspaceInspection(profile,'model',1,false,'native',25000,['screen','instructions','response']);
    expect(readInspection(JSON.stringify(model))).toEqual(model);
    for(const blocks of [['screen','screen'],['private'],{},false,['instructions',7]]){
        expect(readInspection(JSON.stringify({...model,blocks}))).toBeUndefined();
    }
    for(const change of [{blocks:['instructions']},{route:'private'},{branch:1},{protocol:'unexpected'},{passes:-1},{calls:999},
        {offered:null},{output:1.5},{deadline:1e20},{mode:'__proto__'}])
        expect(readInspection(JSON.stringify({...clean,...change}))).toBeUndefined();
    for(const wire of ['[]','null','{','x'.repeat(400)])expect(readInspection(wire)).toBeUndefined();
});

it('reports the actual branch and ignores malformed CPU messages',()=>{
    const events: TestTrace[]=[];
    const initial={defaultPrompt:'Old',profile:null,tools:[],skills:[]};
    const observer=observeTestTurn('Question','Nano','Browser',initial,event=>events.push(event));
    observer.profile({...initial,defaultPrompt:'New'});
    observer.status('Reading prompt on CPU · 6 threads');
    observer.status('Reading prompt on CPU · 13 threads');
    observer.status('Reading prompt on CPU · 2 threads private');
    const decision=workspaceInspection({name:'Test',systemPrompt:'New',tools:[],skills:[],loop:{mode:'direct'}},
        'model',0,true,'native');
    observer.inspection(decision);
    observer.finish('cancelled');
    expect(events.at(-1)).toMatchObject({threads:6,outcome:'cancelled',prompt:'New',
        decision:{passes:1,calls:0,branch:true,mode:'direct'}});
    expect(JSON.stringify(events)).not.toContain('private');
});
