import { WORKSPACE_SCREENS } from '@frontbase/agent/control-plane';

const inputSchema={type:'object',properties:{},additionalProperties:false} as const;
type RequestOptions={signal?:AbortSignal};
type Diagnostic={screen:string;width:number;height:number;horizontalOverflow:boolean};
type Result=Diagnostic|{toolsOpen:true};
type Execute=(args:Record<string,unknown>,options?:RequestOptions)=>Promise<string>;
type Tool={
    name:string;description:string;inputSchema:typeof inputSchema;
    annotations:{readOnlyHint:boolean};execute:Execute;
};
export type PageTools={registerTool:(tool:Tool, options:{signal:AbortSignal})=>void|Promise<void>};
type Manager={registerTool:(tool:{
    name:string;naturalLanguageProperties:Omit<Tool,'name'|'execute'> & {outputSchema:object};
    execute:(args:Record<string,unknown>,options?:RequestOptions)=>Promise<Result>;
}, options:{signal:AbortSignal})=>Promise<void>};

// Keep the two registration shapes at the transport boundary. Never expose
// selectors, content, credentials, screenshots or the workspace tool registry.
export function pageTools():PageTools|undefined{
    const manager=(window as Window & {toolManager?:Manager}).toolManager;
    if(manager?.registerTool)return {
        registerTool({name,execute,...properties},options){
            const fields=name==='frontbase_screen_check'
                ? {screen:{type:'string'},width:{type:'integer'},height:{type:'integer'},horizontalOverflow:{type:'boolean'}}
                : {toolsOpen:{type:'boolean'}};
            const outputSchema={type:'object',properties:fields,required:Object.keys(fields),additionalProperties:false};
            return manager.registerTool({name,naturalLanguageProperties:{...properties,outputSchema},
                execute:async(args,opts)=>JSON.parse(await execute(args,opts))},options);
        }
    };
    const doc=(document as Document & {modelContext?:PageTools}).modelContext;
    if(doc?.registerTool)return doc;
    const api=(navigator as Navigator & {modelContext?:PageTools}).modelContext;
    return api?.registerTool?api:undefined;
}

export const screenLifetime=120_000;
export function sectionName(){
    return location.pathname.replace(/^\/(?:frontbase-admin\/)?/,'').split('/')[0];
}
export type ToolsReview={
    target:()=>HTMLDetailsElement|null;
    approve:(signal:AbortSignal)=>Promise<boolean>;
};
type Options={
    review?:ToolsReview;
    valid?:()=>boolean;
    registrationFailed?:()=>void;
};
export type ScreenSession=AbortController & {
    read:Execute; reveal?:Execute;ready:Promise<void>;
};

// A box can have dimensions while a parent makes it invisible or unavailable.
// Check both the consent surface and the exact target on each request.
export function availableScreenElement(element:HTMLElement){
    if(!element.isConnected || !element.getClientRects().length ||
        element.closest('[hidden],[inert],[aria-hidden="true" i]'))return false;
    if(element.checkVisibility)return element.checkVisibility({opacityProperty:true,visibilityProperty:true});
    if(getComputedStyle(element).visibility!=='visible')return false;
    for(let parent:HTMLElement|null=element;parent;parent=parent.parentElement){
        if(getComputedStyle(parent).opacity==='0')return false;
    }
    return true;
}

/** A single short-lived capability, shared by the local test and WebMCP.
 * No site-wide listener for commands and no calls into the hosted harness. */
export function registerScreenCheck(api:PageTools|undefined,screen:string,readScreen:()=>string|undefined,
    options:Options={}):ScreenSession {
    if(screen!=='ai-agents' && !WORKSPACE_SCREENS.some(label=>label===screen))throw Error('Screen unavailable.');
    const controller=new AbortController();
    const {signal}=controller;
    const href=location.href;
    const expires=Date.now()+screenLifetime;
    const deadline=performance.now()+screenLifetime;
    const revoke=()=>controller.abort();
    function deny():never{throw Error('Screen request unavailable.');}
    function check(request?:AbortSignal){
        if(signal.aborted || request?.aborted)deny();
        if(Date.now()>=expires || performance.now()>=deadline || document.visibilityState!=='visible' ||
            location.href!==href || readScreen()!==screen || options.valid?.()===false){
            revoke();
            deny();
        }
    }
    function allow(args:Record<string,unknown>,request?:AbortSignal){
        check(request);
        if(!args || typeof args!=='object'||Array.isArray(args)||Object.keys(args).length)deny();
    }
    check();
    const timer=window.setTimeout(revoke,screenLifetime);
    signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    for(const name of ['pagehide','popstate','hashchange'])window.addEventListener(name,revoke,{signal});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')revoke();},{signal});
    (window as Window & {navigation?:EventTarget}).navigation?.addEventListener('navigate',revoke,{signal});
    const read:Execute=async(args,opts)=>{
        allow(args,opts?.signal);
        return JSON.stringify({screen,width:window.innerWidth,height:window.innerHeight,
            horizontalOverflow:document.documentElement.scrollWidth>window.innerWidth} satisfies Diagnostic);
    };
    const review=options.review;
    const target=review?.target();
    const summary=target?.querySelector(':scope > summary');
    const body=summary?.nextElementSibling;
    let pending=false;
    const reveal:Execute|undefined=review && target && summary instanceof HTMLElement?async(args,opts)=>{
        allow(args,opts?.signal);
        function current(){
            check(opts?.signal);
            if(review!.target()!==target || target!.querySelector(':scope > summary')!==summary ||
                summary!.nextElementSibling!==body || !availableScreenElement(summary as HTMLElement)){revoke();deny();}
        }
        if(pending)deny();
        current();
        if(target.open || !(body instanceof HTMLElement))deny();
        pending=true;
        const request=new AbortController();
        const cancel=()=>request.abort();
        const changed=new MutationObserver(cancel);
        changed.observe(target,{attributes:true,attributeFilter:['open'],childList:true});
        const timeout=window.setTimeout(cancel,30_000);
        signal.addEventListener('abort',cancel,{once:true});
        opts?.signal?.addEventListener('abort',cancel,{once:true});
        try{
            const approved=await review.approve(request.signal);
            current();
            if(!approved || request.signal.aborted || target.open || changed.takeRecords().length)deny();
            changed.disconnect();
            target.open=true;
            try{
                summary.scrollIntoView({block:'nearest'});
                current();
                if(!target.open || !availableScreenElement(body))deny();
                return JSON.stringify({toolsOpen:true});
            }catch(error){
                target.open=false;
                throw error;
            }
        }finally{
            pending=false;
            clearTimeout(timeout);
            changed.disconnect();
            signal.removeEventListener('abort',cancel);
            opts?.signal?.removeEventListener('abort',cancel);
            cancel();
        }
    }:undefined;
    const tools:Tool[]=[{name:'frontbase_screen_check',
        description:'Read only the approved Frontbase section, viewport dimensions and horizontal overflow.',
        inputSchema,annotations:{readOnlyHint:true},execute:read}];
    if(reveal)tools.push({name:'frontbase_show_tools',
        description:'Ask the user before opening the Tools section in this editor. No settings change.',
        inputSchema,annotations:{readOnlyHint:false},execute:reveal});
    const failure=()=>{if(!signal.aborted){revoke();options.registrationFailed?.();}};
    try{
        const ready=Promise.all(tools.map(tool=>api?.registerTool(tool,{signal}))).then(()=>{},failure);
        return Object.assign(controller,{read,reveal,ready});
    }catch(error){revoke();throw error;}
}
