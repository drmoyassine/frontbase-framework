import { WORKSPACE_SCREENS } from '@frontbase/agent/control-plane';

type Registration = {
    name:string;
    description:string;
    inputSchema:{type:'object';properties:Record<string,never>;additionalProperties:false};
    annotations:{readOnlyHint:true};
    execute:(args:Record<string,unknown>)=>Promise<string>;
};
export type PageTools = {registerTool:(tool:Registration, options:{signal:AbortSignal})=>void};

/** Expose a single diagnostic, never the agent's authenticated tool catalog.
 * The registration dies on navigation or when the user closes the panel. */
export function registerScreenCheck(api:PageTools, screen:string, readScreen:()=>string|undefined) {
    if (!WORKSPACE_SCREENS.some(label=>label===screen)) throw Error('Screen unavailable.');
    const controller = new AbortController();
    const revoke=()=>controller.abort();
    api.registerTool({
        name:'frontbase_screen_check',
        description:'Read the approved Frontbase screen label and viewport size while the workspace user is reviewing it.',
        inputSchema:{type:'object',properties:{},additionalProperties:false},
        annotations:{readOnlyHint:true},
        async execute(args) {
            controller.signal.throwIfAborted();
            if(document.visibilityState!=='visible'||readScreen()!==screen||Object.keys(args).length){
                revoke();
                throw Error('Screen access ended.');
            }
            return JSON.stringify({screen,width:window.innerWidth,height:window.innerHeight,
                horizontalOverflow:document.documentElement.scrollWidth>window.innerWidth});
        },
    },{signal:controller.signal});
    window.addEventListener('pagehide',revoke,{once:true,signal:controller.signal});
    window.addEventListener('popstate',revoke,{once:true,signal:controller.signal});
    return controller;
}
