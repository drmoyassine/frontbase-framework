/**
 * Pass this standalone function to an already trusted DevTools host's
 * evaluateHandle on the explicitly approved editor tab. Keep the handle in
 * the host. Only the approved methods are agent capabilities; invokeAction
 * accepts only a name pinned at connect time and only its own result key.
 * No target discovery, debugger connection, credentials or DOM access.
 */
export async function connectScreenInspector(expectedUrl:string){
    type Tool={
        name:string;window:Window;origin:string;
        execute?:(input:object,options:{signal:AbortSignal})=>Promise<unknown>;
    };
    type Consumer={
        getTools:()=>Promise<Tool[]>;
        executeTool?:(tool:Tool,input:object,options:{signal:AbortSignal})=>Promise<unknown>;
    };
    const api=(document as Document & {modelContext?:Consumer}).modelContext;
    const controller=new AbortController();
    const {signal}=controller;
    const deadline=performance.now()+120_000;
    function close(){controller.abort();}
    function deny():never{close();throw Error('Browser check unavailable.');}
    const path=location.pathname.replace(/^\/(?:(?:frontbase-admin|admin)\/)?/,'').split('/');
    const section=path[0];
    const editor=path.length===1&&['ai-agents','settings'].includes(section);
    const panel=(path.length===1&&section==='pages')||
        (section==='builder'&&path.length===2&&/^[a-zA-Z0-9_-]{1,128}$/.test(path[1]));
    function verify(){
        if(!window.isSecureContext || window!==window.top || document.visibilityState!=='visible' ||
            signal.aborted || performance.now()>=deadline || expectedUrl!==location.href ||
            (!editor&&!panel))deny();
    }
    verify();
    if(!api?.getTools)deny();
    const tools=await api.getTools();
    verify();
    function find(name:string){
        const matches=tools.filter(t=>t && t.name===name && t.window===window && t.origin===location.origin);
        return matches.length===1?matches[0]:deny();
    }
    const read=find('frontbase_screen_check');
    const actions=new Map<string,Tool>();
    // Copilot shares a read only. Disclosure tools are scoped to the editor.
    if(editor)for(const tool of tools){
        if(!tool || typeof tool.name!=='string' || !/^frontbase_show_[a-z][a-z0-9_]{0,31}$/.test(tool.name))continue;
        if(tool.window!==window || tool.origin!==location.origin)continue;
        if(actions.has(tool.name))deny();
        actions.set(tool.name,tool);
    }
    const reveal=actions.get('frontbase_show_tools');
    // Pin the original Tool objects. A new registration with the same name
    // cannot extend a stale handle, even after the user opts in again.
    window.addEventListener('pagehide',close,{once:true,signal});
    window.addEventListener('popstate',close,{once:true,signal});
    window.addEventListener('hashchange',close,{once:true,signal});
    document.addEventListener('visibilitychange',close,{once:true,signal});
    (window as Window & {navigation?:EventTarget}).navigation?.addEventListener('navigate',close,{signal});
    const timer=window.setTimeout(close,120_000);
    signal.addEventListener('abort',()=>window.clearTimeout(timer),{once:true});
    async function run(tool:Tool,args:unknown[]){
        verify();
        if(args.length)deny();
        let data:unknown;
        try{
            data=await (tool.execute?tool.execute({},{signal}):api!.executeTool!(tool,{},{signal}));
            if(typeof data==='string')data=JSON.parse(data);
        }catch{deny();}
        verify();
        if(!data||typeof data!=='object'||Array.isArray(data))deny();
        return data as Record<string,unknown>;
    }
    return {
        async check(...args:never[]){
            const data=await run(read,args);
            const {screen,width,height,horizontalOverflow}=data;
            if(Object.keys(data).length!==4 || screen!==section || width!==innerWidth || height!==innerHeight ||
                typeof horizontalOverflow!=='boolean')deny();
            return {screen,width,height,horizontalOverflow};
        },
        async requestTools(...args:never[]){
            if(!reveal)return deny();
            const data=await run(reveal,args);
            if(Object.keys(data).length!==1 || data.toolsOpen!==true)deny();
            return {toolsOpen:true};
        },
        listCapabilities(...args:never[]){
            verify();
            if(args.length)deny();
            return ['frontbase_screen_check',...[...actions.keys()].sort()];
        },
        async invokeAction(toolName:string,...args:never[]){
            verify();
            const tool=actions.get(toolName);
            if(!tool)deny();
            const data=await run(tool,args);
            const keys=Object.keys(data);
            // The reported outcome must name this action and no other.
            const expected=toolName.slice('frontbase_show_'.length)+'Open';
            if(keys.length!==1 || keys[0]!==expected || data[expected]!==true)deny();
            return {[expected]:true};
        },
        close,
    };
}
