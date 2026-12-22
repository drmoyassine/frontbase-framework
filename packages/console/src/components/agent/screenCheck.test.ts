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

it.each(['inert','aria-hidden','opacity'] as const)('rejects a target made unavailable by %s during review',async mode=>{
    const {session,target,approve,scroll}=fixture();
    approve.mockImplementationOnce(async()=>{
        if(mode==='opacity')target.style.opacity='0';
        else target.setAttribute(mode,'true');
        return true;
    });
    await expect(session.reveal!({})).rejects.toThrow();
    expect(target.open).toBe(false);
    expect(scroll).not.toHaveBeenCalled();
    expect(session.signal.aborted).toBe(true);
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
        for(const invalid of [{...read,origin:'https://example.org'},{...read,window:{}},null]){
            registry=invalid?[invalid,open]:[read,read,open];
            await expect(connectScreenInspector(location.href)).rejects.toThrow();
        }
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
