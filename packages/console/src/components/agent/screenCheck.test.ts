import {connectScreenInspector} from '@frontbase/agent/control-plane';
import {it,expect,vi,afterEach} from 'vitest';
import {registerScreenCheck,type PageTools} from './screenCheck';

it('restricts a temporary WebMCP diagnostic to the approved section',async()=>{
    const registerTool=vi.fn<PageTools['registerTool']>();
    let screen='settings';
    expect(()=>registerScreenCheck({registerTool},'unknown',()=>screen)).toThrow();
    const control=registerScreenCheck({registerTool},screen,()=>screen);
    const [tool,options]=registerTool.mock.calls[0];
    expect(options.signal).toBe(control.signal);
    expect(Object.keys(JSON.parse(await tool.execute({}))).sort()).toEqual(['height','horizontalOverflow','screen','width']);
    screen='data-studio';
    await expect(tool.execute({})).rejects.toThrow();
    expect(control.signal.aborted).toBe(true);
    screen='settings';
    await expect(tool.execute({})).rejects.toThrow();
});

import {pageTools,screenLifetime} from './screenCheck';

afterEach(()=>{
    document.body.replaceChildren();
    vi.restoreAllMocks();vi.useRealTimers();vi.unstubAllGlobals();
    location.href='http://localhost:5173/';
});
function fixture(){
    const target=document.createElement('details');
    target.innerHTML='<summary>Tools</summary><div>Private record text</div>';
    document.body.append(target);
    const box=target.getBoundingClientRect();
    const boxes=Object.assign([box],{item:(index:number)=>index===0?box:null});
    vi.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue(boxes);
    const scroll=vi.fn();
    Object.assign(target.firstElementChild!,{scrollIntoView:scroll});
    let current=target, valid=true;
    const approve=vi.fn(async (_:AbortSignal)=>true);
    const registerTool=vi.fn<PageTools['registerTool']>();
    const session=registerScreenCheck({registerTool},'ai-agents',()=>'ai-agents',{
        valid:()=>valid,review:{target:()=>current,approve},
    });
    return {session,target,registerTool,approve,scroll,replace:()=>current=document.createElement('details'),revoke:()=>valid=false};
}

it('discloses only the four approved fields and checks the same target after confirmation',async()=>{
    const {session,target,registerTool,approve,scroll}=fixture();
    await session.ready;
    const [read,reveal]=registerTool.mock.calls.map(c=>c[0]);
    expect(read.annotations.readOnlyHint).toBe(true);
    expect(reveal.annotations.readOnlyHint).toBe(false);
    expect(JSON.parse(await read.execute({}))).toEqual({screen:'ai-agents',width:innerWidth,height:innerHeight,horizontalOverflow:false});
    for(const args of [{selector:'body'},{url:'https://example.org'},{tool:'pages_list'},[],null]){
        await expect(reveal.execute(args as Record<string,unknown>)).rejects.toThrow();
    }
    expect(approve).not.toHaveBeenCalled();
    approve.mockResolvedValueOnce(false);
    await expect(reveal.execute({})).rejects.toThrow();
    expect(target.open).toBe(false);
    expect(await reveal.execute({})).toBe('{"toolsOpen":true}');
    expect(target.open).toBe(true);
    expect(scroll).toHaveBeenCalledOnce();
    await expect(reveal.execute({})).rejects.toThrow();
    expect(approve).toHaveBeenCalledTimes(2);
    session.abort();
    await expect(read.execute({})).rejects.toThrow();
});

it.each(['popstate','hashchange','pagehide','same route','logout','replace','detach','child','changed twice','expiry','timeout','caller','stop','hidden'])(
    'invalidates approval before the effect on %s',async(reason)=>{
        vi.useFakeTimers();
        const {session,approve,target,replace,revoke,scroll}=fixture();
        const caller=new AbortController();
        approve.mockImplementationOnce(async()=>{
            // The shared auth setup replaces Location with a plain object.
            if(reason==='same route')location.href='http://localhost:5173/ai-agents?view=other';
            else if(reason==='logout')revoke();
            else if(reason==='replace')replace();
            else if(reason==='detach')target.remove();
            else if(reason==='child')target.firstElementChild!.replaceWith(document.createElement('summary'));
            else if(reason==='changed twice'){target.open=true;target.open=false;}
            else if(reason==='expiry')vi.advanceTimersByTime(screenLifetime);
            else if(reason==='timeout')vi.advanceTimersByTime(30_001);
            else if(reason==='caller')caller.abort();
            else if(reason==='stop')session.abort();
            else if(reason==='hidden')vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');
            else window.dispatchEvent(new Event(reason));
            return true;
        });
        await expect(session.reveal!({},{signal:caller.signal})).rejects.toThrow();
        expect(approve).toHaveBeenCalledOnce();
        expect(target.open).toBe(false);
        expect(scroll).not.toHaveBeenCalled();
        session.abort();
    });

it.each(['inert','aria-hidden','opacity','hidden','body-inert'] as const)('rejects a target made unavailable by %s during review',async mode=>{
    const {session,target,approve,scroll}=fixture();
    approve.mockImplementationOnce(async()=>{
        if(mode==='opacity')target.style.opacity='0';
        else if(mode==='hidden')target.hidden=true;
        // jsdom 28.1.0 does not reflect the inert property; set the attribute the shared check reads.
        else if(mode==='body-inert')document.body.setAttribute('inert','');
        else target.setAttribute(mode,'true');
        return true;
    });
    try{
        await expect(session.reveal!({})).rejects.toThrow();
        expect(target.open).toBe(false);
        expect(scroll).not.toHaveBeenCalled();
        expect(session.signal.aborted).toBe(true);
    }finally{document.body.removeAttribute('inert');}
});

// jsdom 28.1.0 has no checkVisibility, so the Chrome branch is selected only when this stub exists.
function provideCheckVisibility(implementation:(element:HTMLElement,options:object)=>boolean){
    const spy=vi.fn(function(this:HTMLElement,options:object){return implementation(this,options);});
    Object.defineProperty(HTMLElement.prototype,'checkVisibility',{configurable:true,writable:true,value:spy});
    return ()=>Reflect.deleteProperty(HTMLElement.prototype,'checkVisibility');
}

it('routes through checkVisibility with the production options when the browser provides it',async()=>{
    const calls:object[]=[];
    let visible=false;
    const restore=provideCheckVisibility((_,options)=>{calls.push(options);return visible;});
    try{
        const hidden=fixture();
        await expect(hidden.session.reveal!({})).rejects.toThrow();
        expect(hidden.target.open).toBe(false);
        expect(hidden.scroll).not.toHaveBeenCalled();
        expect(hidden.session.signal.aborted).toBe(true);
        visible=true;
        const shown=fixture();
        expect(await shown.session.reveal!({})).toBe('{"toolsOpen":true}');
        expect(shown.target.open).toBe(true);
        shown.session.abort();
        expect(calls.length).toBeGreaterThan(0);
        for(const options of calls)expect(options).toEqual({opacityProperty:true,visibilityProperty:true});
    }finally{restore();}
});

it('refuses an inert body before consulting checkVisibility',async()=>{
    let consulted=false;
    const restore=provideCheckVisibility(()=>{consulted=true;return true;});
    try{
        const {session,target}=fixture();
        document.body.setAttribute('inert','');
        await expect(session.reveal!({})).rejects.toThrow();
        expect(consulted).toBe(false);
        expect(target.open).toBe(false);
        expect(session.signal.aborted).toBe(true);
    }finally{restore();document.body.removeAttribute('inert');}
});

it('caps the trace at 64 entries and records only constant detail strings',async()=>{
    const {session,approve}=fixture();
    await session.ready;
    for(let i=0;i<70;i++)await session.read({});
    expect(session.trace()).toHaveLength(64);
    await expect(session.reveal!({selector:'#tools>summary'})).rejects.toThrow();
    approve.mockResolvedValueOnce(false);
    await expect(session.reveal!({})).rejects.toThrow();
    expect(await session.reveal!({})).toBe('{"toolsOpen":true}');
    await expect(session.reveal!({})).rejects.toThrow();
    session.abort();
    await expect(session.read({})).rejects.toThrow();
    const trace=session.trace();
    expect(trace).toHaveLength(64);
    const allowed=/^(ai-agents \d+×\d+|Tools opened and verified|Revoked or aborted|Context changed|Unexpected arguments rejected|Another approval is pending|Target unavailable or changed|Already open or missing body|Declined or invalidated during review|Post-action visibility verification failed)$/;
    for(const entry of trace){
        expect(Object.keys(entry).sort()).toEqual(['at','detail','outcome','tool']);
        expect(entry.detail).toMatch(allowed);
    }
    expect(trace.slice(-5).map(e=>[e.tool,e.outcome,e.detail])).toEqual([
        ['frontbase_show_tools','denied','Unexpected arguments rejected'],
        ['frontbase_show_tools','denied','Declined or invalidated during review'],
        ['frontbase_show_tools','ok','Tools opened and verified'],
        ['frontbase_show_tools','unavailable','Already open or missing body'],
        ['frontbase_screen_check','unavailable','Revoked or aborted'],
    ]);
    const text=JSON.stringify(trace);
    expect(text).not.toContain('Private record text');
    expect(text).not.toContain('>');
    expect(text).not.toContain('#');
});

it('restores the closed state if the target loses consent during verification',async()=>{
    const {session,target,scroll,revoke}=fixture();
    scroll.mockImplementationOnce(revoke);
    await expect(session.reveal!({})).rejects.toThrow();
    expect(target.open).toBe(false);
    expect(session.signal.aborted).toBe(true);
});

it('rejects overlapping approvals and never reports success on a missing result',async()=>{
    const {session,approve,target}=fixture();
    (target.lastElementChild as HTMLElement).style.visibility='hidden';
    const first=session.reveal!({});
    const second=session.reveal!({});
    await expect(first).rejects.toThrow();
    await expect(second).rejects.toThrow();
    expect(approve).toHaveBeenCalledOnce();
    expect(target.open).toBe(false);
    session.abort();
});

it('shuts down both tools on an asynchronous registration failure',async()=>{
    const registerTool=vi.fn().mockRejectedValueOnce(Error('declined'));
    const session=registerScreenCheck({registerTool},'settings',()=>'settings');
    await session.ready;
    expect(session.signal.aborted).toBe(true);
    await expect(registerTool.mock.calls[0][0].execute({})).rejects.toThrow();
});

it('provides structured results for the tool manager and honors cancellation',async()=>{
    const registerTool=vi.fn();
    vi.stubGlobal('toolManager',{registerTool});
    const session=registerScreenCheck(pageTools(),'settings',()=>'settings');
    await session.ready;
    const [tool,opts]=registerTool.mock.calls[0];
    expect(opts.signal).toBe(session.signal);
    expect(tool.naturalLanguageProperties.outputSchema.additionalProperties).toBe(false);
    expect((await tool.execute({})).screen).toBe('settings');
    await expect(tool.execute({},{signal:AbortSignal.abort()})).rejects.toThrow();
    session.abort();
});

it('pins only tools in the approved frame and rejects stale and overbroad results',async()=>{
    vi.stubGlobal('isSecureContext',true);
    Object.assign(location,{href:location.origin+'/ai-agents',pathname:'/ai-agents'});
    const data={screen:'ai-agents',width:innerWidth,height:innerHeight,horizontalOverflow:false};
    const read={name:'frontbase_screen_check',origin:location.origin,window,execute:vi.fn(async()=>data)};
    const open={name:'frontbase_show_tools',origin:location.origin,window,execute:vi.fn(async()=>({toolsOpen:true}))};
    let registry:unknown[]=[read,open];
    const getTools=vi.fn(async()=>registry);
    Object.defineProperty(document,'modelContext',{configurable:true,value:{getTools}});
    try{
        await expect(connectScreenInspector(location.href+'?other')).rejects.toThrow();
        expect(getTools).not.toHaveBeenCalled();
        for(const invalid of [[{...read,origin:'https://example.org'},open],[{...read,window:{}},open],[null,open]]){
            registry=invalid;
            await expect(connectScreenInspector(location.href)).rejects.toThrow(/Browser check unavailable/);
        }
        // A null entry beside the approved tools is ignored: never listed, never invoked.
        registry=[read,null,open];
        const tolerant=await connectScreenInspector(location.href);
        expect(tolerant.listCapabilities()).toEqual(['frontbase_screen_check','frontbase_show_tools']);
        tolerant.close();
        registry=[read,open];
        const inspector=await connectScreenInspector(location.href);
        expect(await inspector.check()).toEqual(data);
        expect(open.execute).not.toHaveBeenCalled();
        const alien=vi.fn();
        registry=[{...read,execute:alien},open];
        read.execute.mockResolvedValueOnce({...data,privateField:'secret'} as typeof data);
        await expect(inspector.check()).rejects.toThrow();
        expect(alien).not.toHaveBeenCalled();
        await expect(inspector.requestTools()).rejects.toThrow();
        expect(open.execute).not.toHaveBeenCalled();
    }finally{
        Reflect.deleteProperty(document,'modelContext');
        location.pathname='/';
    }
});

it('generalizes authorized capability descriptors across independent panels and records trace',async()=>{
    const inv=document.createElement('details');
    inv.innerHTML='<summary>Inventory</summary><div>Item Alpha</div>';
    const aud=document.createElement('details');
    aud.innerHTML='<summary>Audit</summary><div>Log Beta</div>';
    document.body.append(inv,aud);
    const box=inv.getBoundingClientRect();
    const boxes=Object.assign([box],{item:(index:number)=>index===0?box:null});
    vi.spyOn(HTMLElement.prototype,'getClientRects').mockReturnValue(boxes);
    Object.assign(inv.firstElementChild!,{scrollIntoView:vi.fn()});
    Object.assign(aud.firstElementChild!,{scrollIntoView:vi.fn()});
    const approve=vi.fn(async()=>true);
    const registerTool=vi.fn();
    vi.stubGlobal('toolManager',{registerTool});
    const baseActions=[
        {id:'inv',toolName:'frontbase_show_inventory',label:'Inventory',description:'Open inventory',resultKey:'inventoryOpen',target:()=>inv,approve},
        {id:'aud',toolName:'frontbase_show_audit',label:'Audit',description:'Open audit',resultKey:'auditOpen',target:()=>aud,approve},
    ];
    // Competing identical target DOM node is rejected immediately
    expect(()=>registerScreenCheck(pageTools(),'settings',()=>'settings',{
        actions:[baseActions[0]!,{...baseActions[1]!,target:()=>inv}],
    })).toThrow(/Competing/);
    // Duplicate toolName is rejected immediately
    expect(()=>registerScreenCheck(pageTools(),'settings',()=>'settings',{
        actions:[baseActions[0]!,{...baseActions[1]!,toolName:'frontbase_show_inventory'}],
    })).toThrow(/duplicate/i);
    // Duplicate id is rejected immediately
    expect(()=>registerScreenCheck(pageTools(),'settings',()=>'settings',{
        actions:[baseActions[0]!,{...baseActions[1]!,id:'inv'}],
    })).toThrow(/duplicate/i);
    // The result key is derived from the tool name: another action's key is refused up front
    expect(()=>registerScreenCheck(pageTools(),'settings',()=>'settings',{
        actions:[baseActions[0]!,{...baseActions[1]!,resultKey:'wrongKey'}],
    })).toThrow(/Invalid/);
    expect(registerTool).not.toHaveBeenCalled();
    // Missing target is skipped safely without crashing
    const missing=registerScreenCheck(undefined,'settings',()=>'settings',{
        actions:[{...baseActions[0]!,target:()=>null},baseActions[1]!],
    });
    await missing.ready;
    expect(missing.actions.map(a=>a.toolName)).toEqual(['frontbase_show_audit']);
    missing.abort();

    // Full multi-action session with trace + toolManager output schemas
    const session=registerScreenCheck(pageTools(),'settings',()=>'settings',{actions:baseActions});
    await session.ready;
    expect(registerTool).toHaveBeenCalledTimes(3);
    expect(registerTool.mock.calls[1]![0].naturalLanguageProperties.outputSchema.required).toEqual(['inventoryOpen']);
    expect(registerTool.mock.calls[2]![0].naturalLanguageProperties.outputSchema.required).toEqual(['auditOpen']);
    expect(session.reveal).toBeUndefined();
    approve.mockResolvedValueOnce(false);
    await expect(session.actions[0]!.execute({})).rejects.toThrow();
    expect(inv.open).toBe(false);
    expect(JSON.parse(await session.actions[0]!.execute({}))).toEqual({inventoryOpen:true});
    expect(inv.open).toBe(true);
    expect(aud.open).toBe(false);
    const trace=session.trace();
    expect(trace.map(t=>[t.tool,t.outcome])).toEqual([
        ['frontbase_show_inventory','denied'],
        ['frontbase_show_inventory','ok'],
    ]);
    expect(JSON.stringify(trace)).not.toContain('Item Alpha');
    expect(JSON.stringify(trace)).not.toContain('Log Beta');
    session.abort();
});

it('discovers and invokes pinned frontbase_show_* capabilities via connectScreenInspector',async()=>{
    vi.stubGlobal('isSecureContext',true);
    Object.assign(location,{href:location.origin+'/ai-agents',pathname:'/ai-agents'});
    const read={name:'frontbase_screen_check',origin:location.origin,window,execute:vi.fn(async()=>({screen:'ai-agents',width:innerWidth,height:innerHeight,horizontalOverflow:false}))};
    const tools={name:'frontbase_show_tools',origin:location.origin,window,execute:vi.fn(async()=>({toolsOpen:true}))};
    const skills={name:'frontbase_show_skills',origin:location.origin,window,execute:vi.fn(async()=>({skillsOpen:true}))};
    Object.defineProperty(document,'modelContext',{configurable:true,value:{getTools:async()=>[read,tools,skills]}});
    try{
        const inspector=await connectScreenInspector(location.href);
        expect(inspector.listCapabilities()).toEqual(['frontbase_screen_check','frontbase_show_skills','frontbase_show_tools']);
        expect(await inspector.invokeAction('frontbase_show_skills')).toEqual({skillsOpen:true});
        await expect(inspector.invokeAction('frontbase_show_unknown')).rejects.toThrow(/Browser check unavailable/);
    }finally{
        Reflect.deleteProperty(document,'modelContext');
        location.pathname='/';
    }
});

it('invokeAction rejects a result whose key is not the registered one',async()=>{
    vi.stubGlobal('isSecureContext',true);
    Object.assign(location,{href:location.origin+'/ai-agents',pathname:'/ai-agents'});
    const read={name:'frontbase_screen_check',origin:location.origin,window,execute:vi.fn(async()=>({screen:'ai-agents',width:innerWidth,height:innerHeight,horizontalOverflow:false}))};
    const tools={name:'frontbase_show_tools',origin:location.origin,window,execute:vi.fn(async():Promise<Record<string,boolean>>=>({toolsOpen:true}))};
    const skills={name:'frontbase_show_skills',origin:location.origin,window,execute:vi.fn(async():Promise<Record<string,boolean>>=>({skillsOpen:true}))};
    Object.defineProperty(document,'modelContext',{configurable:true,value:{getTools:async()=>[read,tools,skills]}});
    try{
        // The same-origin registrant names another action's outcome under its own pinned name.
        skills.execute.mockResolvedValueOnce({toolsOpen:true});
        const inspector=await connectScreenInspector(location.href);
        await expect(inspector.invokeAction('frontbase_show_skills')).rejects.toThrow(/Browser check unavailable/);
        // A denial closes the handle: nothing else can run on it.
        await expect(inspector.invokeAction('frontbase_show_skills')).rejects.toThrow(/Browser check unavailable/);
        expect(tools.execute).not.toHaveBeenCalled();
        // Two keys, a false value or a missing key are refused the same way.
        for(const result of [{skillsOpen:true,toolsOpen:true},{skillsOpen:false},{}]){
            skills.execute.mockResolvedValueOnce(result);
            const fresh=await connectScreenInspector(location.href);
            await expect(fresh.invokeAction('frontbase_show_skills')).rejects.toThrow(/Browser check unavailable/);
        }
    }finally{
        Reflect.deleteProperty(document,'modelContext');
        location.pathname='/';
    }
});
