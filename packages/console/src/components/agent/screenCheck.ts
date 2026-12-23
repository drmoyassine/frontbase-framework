import { WORKSPACE_SCREENS } from '@frontbase/agent/control-plane';

const inputSchema={type:'object',properties:{},additionalProperties:false} as const;
type RequestOptions={signal?:AbortSignal};
type Diagnostic={screen:string;width:number;height:number;horizontalOverflow:boolean};
type Result=Diagnostic|Record<string,boolean>;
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

const toolOutputKeys=new Map<string,string>();

// Keep the two registration shapes at the transport boundary. Never expose
// selectors, content, credentials, screenshots or the workspace tool registry.
export function pageTools():PageTools|undefined{
    const manager=(window as Window & {toolManager?:Manager}).toolManager;
    if(manager?.registerTool)return {
        registerTool({name,execute,...properties},options){
            const resultKey=name==='frontbase_show_tools'?'toolsOpen':toolOutputKeys.get(name);
            const fields=name==='frontbase_screen_check'
                ? {screen:{type:'string'},width:{type:'integer'},height:{type:'integer'},horizontalOverflow:{type:'boolean'}}
                : resultKey
                    ? {[resultKey]:{type:'boolean'}}
                    : {open:{type:'boolean'}};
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
export type ScreenDisclosureAction={
    id:string;
    toolName:string;
    label:string;
    description:string;
    resultKey:string;
    target:()=>HTMLDetailsElement|null;
    approve:(signal:AbortSignal,action:{id:string;label:string})=>Promise<boolean>;
};
export type ScreenTraceEntry={
    at:number;
    tool:string;
    outcome:'ok'|'denied'|'unavailable';
    detail:string;
};
type Options={
    review?:ToolsReview;
    actions?:ScreenDisclosureAction[];
    onTrace?:(entry:ScreenTraceEntry)=>void;
    valid?:()=>boolean;
    registrationFailed?:()=>void;
};
export type ScreenActionHandle={
    id:string;
    toolName:string;
    label:string;
    resultKey:string;
    execute:Execute;
};
export type ScreenSession=AbortController & {
    read:Execute;
    reveal?:Execute;
    actions:ReadonlyArray<ScreenActionHandle>;
    trace:()=>readonly ScreenTraceEntry[];
    ready:Promise<void>;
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

const VALID_TOOL_NAME=/^frontbase_show_[a-z][a-z0-9_]{0,31}$/;
const VALID_KEY=/^[a-zA-Z][a-zA-Z0-9]{0,31}$/;

/** A single short-lived capability session, shared by the local test and WebMCP.
 * No site-wide listener for commands and no calls into the hosted harness. */
export function registerScreenCheck(api:PageTools|undefined,screen:string,readScreen:()=>string|undefined,
    options:Options={}):ScreenSession {
    if(screen!=='ai-agents' && !WORKSPACE_SCREENS.some(label=>label===screen))throw Error('Screen unavailable.');
    const descriptors:ScreenDisclosureAction[]=options.actions
        ? [...options.actions]
        : options.review
            ? [{
                id:'tools',
                toolName:'frontbase_show_tools',
                label:'Tools',
                description:'Ask the user before opening the Tools section in this editor. No settings change.',
                resultKey:'toolsOpen',
                target:options.review.target,
                approve:(sig)=>options.review!.approve(sig),
            }]
            : [];
    // Validate unique IDs, tool names, and result keys up front.
    const seenIds=new Set<string>(), seenTools=new Set<string>(), seenNodes=new Set<HTMLDetailsElement>();
    const resolvedDescriptors:{action:ScreenDisclosureAction;target:HTMLDetailsElement;summary:HTMLElement;body:Element|null}[]=[];
    for(const action of descriptors){
        if(!action.id || !VALID_TOOL_NAME.test(action.toolName) || !VALID_KEY.test(action.resultKey) ||
            !action.label.trim() || seenIds.has(action.id) || seenTools.has(action.toolName))
            throw Error('Invalid or duplicate screen capability.');
        seenIds.add(action.id);
        seenTools.add(action.toolName);
        const target=action.target();
        if(!target)continue;
        if(seenNodes.has(target))throw Error('Competing screen capability target.');
        seenNodes.add(target);
        const summary=target.querySelector(':scope > summary');
        if(!(summary instanceof HTMLElement))continue;
        resolvedDescriptors.push({action,target,summary,body:summary.nextElementSibling});
    }

    const controller=new AbortController();
    const {signal}=controller;
    const href=location.href;
    const expires=Date.now()+screenLifetime;
    const deadline=performance.now()+screenLifetime;
    const entries:ScreenTraceEntry[]=[];
    const record=(tool:string,outcome:ScreenTraceEntry['outcome'],detail:string)=>{
        const entry:ScreenTraceEntry={at:Date.now(),tool,outcome,detail};
        entries.push(entry);
        if(entries.length>64)entries.shift();
        options.onTrace?.(entry);
    };
    const revoke=()=>controller.abort();
    function deny(tool?:string,outcome:'denied'|'unavailable'='unavailable',detail='Unavailable'):never{
        if(tool)record(tool,outcome,detail);
        throw Error('Screen request unavailable.');
    }
    function check(request?:AbortSignal,tool?:string){
        if(signal.aborted || request?.aborted)deny(tool,'unavailable','Revoked or aborted');
        if(Date.now()>=expires || performance.now()>=deadline || document.visibilityState!=='visible' ||
            location.href!==href || readScreen()!==screen || options.valid?.()===false){
            revoke();
            deny(tool,'unavailable','Context changed');
        }
    }
    function allow(args:Record<string,unknown>,request?:AbortSignal,tool?:string){
        check(request,tool);
        if(!args || typeof args!=='object'||Array.isArray(args)||Object.keys(args).length)
            deny(tool,'denied','Unexpected arguments rejected');
    }
    check();
    const timer=window.setTimeout(revoke,screenLifetime);
    signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
    for(const name of ['pagehide','popstate','hashchange'])window.addEventListener(name,revoke,{signal});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')revoke();},{signal});
    (window as Window & {navigation?:EventTarget}).navigation?.addEventListener('navigate',revoke,{signal});

    const read:Execute=async(args,opts)=>{
        allow(args,opts?.signal,'frontbase_screen_check');
        const payload:Diagnostic={screen,width:window.innerWidth,height:window.innerHeight,
            horizontalOverflow:document.documentElement.scrollWidth>window.innerWidth};
        record('frontbase_screen_check','ok',screen+' '+payload.width+'×'+payload.height);
        return JSON.stringify(payload);
    };

    let pending=false;
    const handles:ScreenActionHandle[]=[];
    const registeredTools:Tool[]=[{name:'frontbase_screen_check',
        description:'Read only the approved Frontbase section, viewport dimensions and horizontal overflow.',
        inputSchema,annotations:{readOnlyHint:true},execute:read}];

    for(const {action,target,summary,body} of resolvedDescriptors){
        toolOutputKeys.set(action.toolName,action.resultKey);
        const execute:Execute=async(args,opts)=>{
            allow(args,opts?.signal,action.toolName);
            function current(){
                check(opts?.signal,action.toolName);
                const liveTarget=action.target();
                if(liveTarget!==target || target.querySelector(':scope > summary')!==summary ||
                    summary.nextElementSibling!==body || !availableScreenElement(summary)){
                    revoke();
                    deny(action.toolName,'unavailable','Target unavailable or changed');
                }
            }
            if(pending)deny(action.toolName,'denied','Another approval is pending');
            current();
            if(target.open || !(body instanceof HTMLElement))deny(action.toolName,'unavailable','Already open or missing body');
            pending=true;
            const request=new AbortController();
            const cancel=()=>request.abort();
            const changed=new MutationObserver(cancel);
            changed.observe(target,{attributes:true,attributeFilter:['open'],childList:true});
            const timeout=window.setTimeout(cancel,30_000);
            signal.addEventListener('abort',cancel,{once:true});
            opts?.signal?.addEventListener('abort',cancel,{once:true});
            try{
                const approved=await action.approve(request.signal,{id:action.id,label:action.label});
                current();
                if(!approved || request.signal.aborted || target.open || changed.takeRecords().length)
                    deny(action.toolName,'denied','Declined or invalidated during review');
                changed.disconnect();
                target.open=true;
                try{
                    summary.scrollIntoView({block:'nearest'});
                    current();
                    if(!target.open || !availableScreenElement(body))
                        deny(action.toolName,'unavailable','Post-action visibility verification failed');
                    record(action.toolName,'ok',action.label+' opened and verified');
                    return JSON.stringify({[action.resultKey]:true});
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
        };
        handles.push({id:action.id,toolName:action.toolName,label:action.label,resultKey:action.resultKey,execute});
        registeredTools.push({name:action.toolName,description:action.description,inputSchema,annotations:{readOnlyHint:false},execute});
    }

    const cleanupKeys=()=>{for(const h of handles)if(toolOutputKeys.get(h.toolName)===h.resultKey)toolOutputKeys.delete(h.toolName);};
    signal.addEventListener('abort',cleanupKeys,{once:true});
    const reveal=handles.find(h=>h.toolName==='frontbase_show_tools')?.execute;
    const failure=()=>{if(!signal.aborted){revoke();options.registrationFailed?.();}};
    try{
        const ready=Promise.all(registeredTools.map(tool=>api?.registerTool(tool,{signal}))).then(()=>{},failure);
        return Object.assign(controller,{read,reveal,actions:Object.freeze(handles),trace:()=>entries.slice(),ready});
    }catch(error){revoke();throw error;}
}
