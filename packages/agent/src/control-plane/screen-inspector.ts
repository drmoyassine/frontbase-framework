/**
 * Pass this standalone function to an already trusted DevTools host's
 * evaluateHandle on the explicitly approved editor tab. Keep the handle in
 * the host. Only the two zero-argument methods are agent capabilities.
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
    const path=location.pathname.replace(/^\/(?:frontbase-admin\/)?/,'').split('/');
    const section=path[0];
    function verify(){
        if(!window.isSecureContext || window!==window.top || document.visibilityState!=='visible' ||
            signal.aborted || performance.now()>=deadline || expectedUrl!==location.href ||
            path.length!==1 || !['ai-agents','settings'].includes(section))deny();
    }
    verify();
    if(!api?.getTools)deny();
    const tools=await api.getTools();
    verify();
    function find(name:string){
        const matches=tools.filter(t=>t.name===name && t.window===window && t.origin===location.origin);
        return matches.length===1?matches[0]:deny();
    }
    const read=find('frontbase_screen_check');
    const reveal=find('frontbase_show_tools');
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
            const data=await run(reveal,args);
            if(Object.keys(data).length!==1 || data.toolsOpen!==true)deny();
            return {toolsOpen:true};
        },
        close,
    };
}
