import {routeWorkspaceTurn,workspaceRoutingEnabled,type WorkspaceCursor} from '@frontbase/agent/control-plane';
import type {WorkspaceAgentProfile} from './workspaceAgentProfile';
import {workspaceTurnConfig} from './workspaceInferenceTools';

export type BrowserDialogue = {cursor?:WorkspaceCursor;chat:string};
export async function browserRoute(
    settings:WorkspaceAgentProfile, dialogue:BrowserDialogue, query:string, signal:AbortSignal,
    status:(text:string)=>void, standaloneRecord=false
){
    const profile=settings.profile;
    const cursor=dialogue.cursor;
    delete dialogue.cursor;
    if(!profile||!workspaceRoutingEnabled(profile,settings.verifiedPageReads?query:undefined)||settings.liveSuffix||settings.devicePages){
        if(cursor)throw Error('Workspace changed. Please repeat your request.');
        return;
    }
    const scope=JSON.stringify([dialogue.chat,settings.routingTag]);
    const current=()=>settings.profile===profile&&scope===JSON.stringify([dialogue.chat,settings.routingTag]);
    const tools=workspaceTurnConfig(settings,[],query).available;
    const plan=await routeWorkspaceTurn({
        query,profile,verifiedPageReads:settings.verifiedPageReads,tools:settings.tools,signal,scope,cursor,current,standaloneRecord,
        async read(name,args,abort){
            const matched=tools.filter(t=>t.name===name);
            if(matched.length!==1)throw Error('This workspace tool is unavailable.');
            status('Using '+name+'…');
            return matched[0].run(args,abort);
        }
    });
    signal.throwIfAborted();
    if(!current())throw Error('Workspace request changed.');
    if(plan.review){
        const {name,args}=plan.review;
        const operation=tools.filter(t=>t.name===name&&t.write===true);
        if(operation.length!==1)throw Error('This change is unavailable.');
        const result=String(await operation[0].run(args,signal));
        signal.throwIfAborted();
        const declined=result.startsWith('The user declined');
        // A correction can propose another review. No approval survives this step.
        if(declined&&current())dialogue.cursor=plan.cursor;
        return {...plan,text:declined||result.startsWith('Write withheld')?result:'Change completed · '+name};
    }
    dialogue.cursor=plan.cursor;
    return plan;
}
