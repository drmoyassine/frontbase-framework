import { expect, it, vi } from 'vitest';
import { workspaceInstructionPlan, workspaceRoutingEnabled, WORKSPACE_DEFAULT_PROMPT, workspaceContextSuffix, workspaceLimits, workspaceDispatcher, workspaceGrants, workspaceInstructions,
    parseFrontbaseWorkspaceDraft, type LoopSettings } from '@frontbase/agent/control-plane';

it('shares one instruction order without promoting arbitrary roles or granting tools', () => {
    const loop: LoopSettings = {promptOrder:['context','tools','instructions','skills','views'], toolGuidance:'Read once.'};
    const draft={name:'Ada',systemPrompt:'Help',skills:[],tools:[]};
    expect(parseFrontbaseWorkspaceDraft({...draft,loop}).ok).toBe(true);
    expect(workspaceInstructions('Help',loop,'',[],{context:'\n\nScreen',hasTools:true})).toBe('Screen\nRead once.\nHelp');
    expect(workspaceInstructions('Help',loop,'',[])).toBe('Help');
    for (const invalid of [{stopSequences:['']},{stopSequences:['1','2','3','4','5']},{stopSequences:['z'.repeat(65)]},
        {browserRepetitionPenalty:0.99},{browserRetentionMinutes:16},{browserRetentionMinutes:-1},{maxModelPasses:0},{maxModelPasses:51},{maxModelPasses:1.2},{parallelReads:1},
        {promptOrder:['instructions']},{promptOrder:['context','tools','instructions','user','views']},
        {promptOrder:['context','context','instructions','skills','views']},{toolGuidance:'x'.repeat(1201)}])
        expect(parseFrontbaseWorkspaceDraft({...draft,loop:invalid}).ok).toBe(false);
    expect(workspaceLimits({maxToolSteps:5,maxModelPasses:2})).toEqual({calls:5,passes:2});
    expect(workspaceGrants({maxModelPasses:1},['a'],[{name:'a',write:false}])).toEqual([]);
});

it('preserves legacy live labels and splits only trusted context in new revisions',()=>{
    const context=workspaceContextSuffix({role:true,screen:true},'owner','settings');
    const prompt='Base\nCurrent screen: example';
    const legacy:LoopSettings={promptOrder:['instructions','context','tools','views','skills']};
    expect(workspaceInstructions(prompt,legacy,'',[],{context})).toBe(prompt+context);
    for(const labels of [{screen:true},{role:true},{}]){
        const single=workspaceContextSuffix(labels,'owner','settings');
        expect(workspaceInstructions(prompt,undefined,'',[],{context:single})).toBe(prompt+single);
    }
    const loop:LoopSettings={mode:'direct',toolGuidance:'Tool only',responseGuidance:'One sentence.',
        promptOrder:['screen','tools','instructions','skills','views','response','context']};
    const draft={name:'Base',systemPrompt:WORKSPACE_DEFAULT_PROMPT,tools:['pages_list'],skills:[],loop};
    expect(parseFrontbaseWorkspaceDraft(draft).ok).toBe(true);
    expect(workspaceRoutingEnabled({...draft,loop:{mode:'smart',responseGuidance:'One sentence.'}})).toBe(false);
    expect(workspaceInstructionPlan(prompt,loop,'',[],{context,hasTools:true})).toEqual({
        system:'Current screen: settings\n'+prompt+'\nOne sentence.\n\nWorkspace role: owner',
        included:['screen','instructions','response','context']
    });
    expect(workspaceInstructionPlan(prompt,loop,'',[],{context:workspaceContextSuffix({screen:true},'owner','private-url')}).included)
        .toEqual(['instructions','response']);
    for(const invalid of [{responseGuidance:'x'.repeat(601)},{responseGuidance:1},
        {promptOrder:[...legacy.promptOrder!,'screen']},{promptOrder:[...legacy.promptOrder!,'response','response']}])
        expect(parseFrontbaseWorkspaceDraft({...draft,loop:invalid}).ok).toBe(false);
});

it('serializes by default, bounds read batches and isolates writes and unknown operations',async()=>{
    for (const parallelReads of [false,true]) {
        const dispatch = workspaceDispatcher({parallelReads});
        const signal = new AbortController().signal;
        let active = 0, peak = 0;
        const order: string[] = [];
        const jobs = [false,false,false,false,false,true,false,undefined,false].map((write,i)=>
            dispatch({name:String(i),...(write!==undefined && {write})},signal,async()=>{
                if (write !== false) expect(active).toBe(0);
                peak = Math.max(peak,++active);
                order.push('start'+i);
                await Promise.resolve();
                order.push('end'+i);
                --active;
            }));
        await Promise.all(jobs);
        expect(peak).toBe(parallelReads ? 4 : 1);
        expect(order.slice(-10)).toEqual([4,5,6,7,8].flatMap(i=>['start'+i,'end'+i]));
    }
});

it('cancels queued work even when the preceding read fails',async()=>{
    const dispatch=workspaceDispatcher();
    const controller=new AbortController();
    const run=vi.fn();
    const first=dispatch({name:'a',write:false},controller.signal,()=>{controller.abort();throw Error('failed');});
    const queued=dispatch({name:'b',write:true},controller.signal,run);
    await expect(first).rejects.toThrow('failed');
    await expect(queued).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
});
