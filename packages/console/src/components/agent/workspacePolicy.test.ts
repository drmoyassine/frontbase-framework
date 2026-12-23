import { expect, it, vi } from 'vitest';
import { resolveWorkspaceBranch, compactWorkspaceHistory, workspaceRead, workspaceReadResult, workspaceGrants, workspaceInstructions,
    parseFrontbaseWorkspaceDraft } from '@frontbase/agent/control-plane';

it('resolves conditional branches without mutating the saved policy',()=>{
    const turn={role:'user'};
    const loop={mode:'tools',directWhen:'first'} as const;
    expect(resolveWorkspaceBranch(loop,[turn])?.mode).toBe('direct');
    expect(resolveWorkspaceBranch(loop,[turn,turn])?.mode).toBe('tools');
    expect(resolveWorkspaceBranch({mode:'smart',directWhen:'image'},[{...turn,images:[{}]}])?.mode).toBe('direct');
    expect(resolveWorkspaceBranch({mode:'tools',directWhen:'followup'},[turn,turn])?.mode).toBe('direct');
    expect(loop.mode).toBe('tools');
});

it('keeps the newest complete exchange and identifiers without changing stored messages',()=>{
    const id='b85d208f-fef2-4208-a2cb-421fb6377905';
    const old = [{role:'user',content:'a'.repeat(6000)}, {role:'assistant',content:'Page '+id}];
    const current = {role:'user',content:'Which page?'};
    const input = [...old,{role:'user',content:'Hi'},{role:'assistant',content:'Hello'},current];
    const result=compactWorkspaceHistory(input,4096,1024);
    expect(result).toHaveLength(3);
    expect(result[0].content).toContain(id);
    expect(result.at(-1)).toEqual(current);
    expect(input[2].content).toBe('Hi');
    expect(compactWorkspaceHistory(input,32768,1024)).toBe(input);
    const image=[{role:'user',content:'Image',images:[{}]},...input];
    const fitted=compactWorkspaceHistory(image,4096,1024);
    expect(fitted[0]).toBe(image[0]);
    expect(fitted.at(-1)).toBe(current);
    expect(fitted.length).toBeLessThan(image.length);
    expect(()=>compactWorkspaceHistory([{role:'user',content:'x'.repeat(3100)}],4096,1024)).toThrow('context budget');
});

it('restricts automatic references to supported flags and window sizes',()=>{
    const draft={name:'Ada',systemPrompt:'Help',skills:[],tools:[]};
    expect(parseFrontbaseWorkspaceDraft({...draft,context:{notes:true,compact:true,budget:4096}}).ok).toBe(true);
    for (const context of [{notes:1},{token:true},{budget:999999}])
        expect(parseFrontbaseWorkspaceDraft({...draft,context}).ok).toBe(false);
});

it('keeps tool grants while narrowing a turn and places matching skills before the persona',()=>{
    const tools=[{name:'a',write:false},{name:'b',write:true},{name:'c'}];
    expect(workspaceGrants({mode:'direct'},['a','b'],tools)).toEqual([]);
    expect(workspaceGrants({writePolicy:'deny'},['a','b','c'],tools)).toEqual([tools[0]]);
    expect(workspaceGrants({mode:'tools'},['a','b'],tools)).toEqual(tools.slice(0,2));
    const prompt=workspaceInstructions('Help',{skillMode:'relevant',skillPosition:'before'},'themes',
        [{name:'themes',description:'Appearance',id:'1'},{name:'data',description:'Records',id:'2'}]);
    expect(prompt).toBe('Workspace skill instructions:\nthemes: Appearance\nHelp');
});

it('explains exhausted read failures without leaking details or swallowing cancellations',async()=>{
    const ctl=new AbortController();
    const loop={readRetries:1,readFailure:'explain'} as const;
    const run=vi.fn().mockRejectedValue({status:503,detail:'secret'});
    const tool={name:'read',write:false};
    const result=await workspaceReadResult(tool,loop,ctl.signal,run);
    expect(result).toContain('unavailable');
    expect(result).not.toContain('secret');
    expect(run).toHaveBeenCalledTimes(2);
    await expect(workspaceReadResult({...tool,write:true},loop,ctl.signal,run)).rejects.toMatchObject({status:503});
    run.mockRejectedValue({status:403});
    await expect(workspaceReadResult(tool,loop,ctl.signal,run)).rejects.toMatchObject({status:403});
    expect(run).toHaveBeenCalledTimes(4);
    await expect(workspaceReadResult(tool,loop,ctl.signal,async()=>{ctl.abort();return 'late'})).rejects.toThrow();
});

it('retries transient reads only, respecting cancellation and rejection',async()=>{
    const request=vi.fn().mockRejectedValueOnce({status:503}).mockResolvedValue('ready');
    const signal=new AbortController().signal;
    const loop={readRetries:2};
    expect(await workspaceRead({name:'read',write:false},loop,signal,request)).toBe('ready');
    expect(request).toHaveBeenCalledTimes(2);
    for(const [write,status] of [[true,503],[false,403],[undefined,502]] as const) {
        const run=vi.fn().mockRejectedValue({status});
        await expect(workspaceRead({name:'op',write},loop,signal,run)).rejects.toEqual({status});
        expect(run).toHaveBeenCalledOnce();
    }
    await expect(workspaceRead({name:'read',write:false},loop,AbortSignal.abort(),request)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(2);
});

it('resolves explicit granted skill names and rejects ambiguous or unavailable labels',()=>{
    const read={id:'a',name:'Return policy',description:'Use shipping instructions'};
    const other={id:'b',name:'Shipping',description:'Other return policy'};
    const prompt=(query:string,skills=[read,other])=>workspaceInstructions('Base',{skillMode:'relevant'},query,skills);
    const term='Find the address using Return policy.';
    expect(prompt(term)).toContain(read.description);
    expect(prompt(term)).not.toContain(other.description);
    expect(prompt('Find the address using the skill “Return policy”')).toContain(read.description);
    expect(prompt('Find the address without using Return policy')).toBe('Base');
    expect(prompt('Find the address using skill "Unavailable return policy"')).toBe('Base');
    expect(prompt(term,[read,{...other,name:'RETURN POLICY'}])).toBe('Base');
    expect(workspaceInstructions('Base',{skillMode:'off'},term,[read])).toBe('Base');
});
