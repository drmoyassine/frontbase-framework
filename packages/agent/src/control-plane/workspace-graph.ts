import type { LoopSettings } from './types.ts';
import { WORKSPACE_MAX_TOOL_CALLS, WORKSPACE_MAX_TURN_MS } from './types.ts';
import { loopPolicyError, workspaceLimits } from './workspace-policy.ts';

/** A constrained editor language. The executable artifact is the existing
 * versioned loop. Coordinates, React nodes and observations have no authority. */
export const stageFields = {
    trigger:['turnBudgetMs'],
    choice:['mode','directWhen','calculation'],
    retrieval:['skillMode'],
    context:['reusePrefix'],
    inference:['maxModelPasses','thinking','toolCalling'],
    action:['maxToolSteps','writePolicy','readRetries','readFailure','parallelReads'],
    reply:['views','handoff','fallbackModels','recoveryModels'],
} as const;
export type Stage = keyof typeof stageFields;
export type StageLink = {source:Stage;target:Stage;when:string};
export type WorkspaceGraph = {
    nodes:{id:Stage;config:LoopSettings}[];
    edges:StageLink[];
};
const stages=Object.keys(stageFields) as Stage[];

function paths(loop:LoopSettings){
    const links:StageLink[]=[];
    const add=(source:Stage,target:Stage,when:string)=>links.push({source,target,when});
    const tools=workspaceLimits(loop).calls>0;
    add('trigger','choice','message');
    add('choice',tools?'retrieval':'context','default');
    if(tools){
        if(loop.directWhen && loop.directWhen!=='never')add('choice','context',loop.directWhen);
        add('retrieval','context','selected');
        if((loop.mode??'smart')==='smart')add('retrieval','reply','verified');
        add('inference','action','requested');
        add('action','context','result');
    }
    add('context','inference','within budget');
    add('inference','reply','answer');
    return links;
}

export function workspaceGraph(loop:LoopSettings={}):WorkspaceGraph{
    const nodes=stages.map(id=>({id,config:Object.fromEntries(stageFields[id]
        .filter(field=>loop[field]!==undefined).map(field=>[field,loop[field]]))}));
    return {nodes,edges:paths(loop)};
}

export function graphPolicyError(loop:LoopSettings):string{
    const calls=loop.maxToolSteps;
    const ms=loop.turnBudgetMs;
    if(calls!=null && (!Number.isSafeInteger(calls)||calls<1||calls>WORKSPACE_MAX_TOOL_CALLS))
        return 'Tool calls per turn must be a whole number from 1 to '+WORKSPACE_MAX_TOOL_CALLS+'.';
    if(ms!=null && (!Number.isSafeInteger(ms)||ms<1||ms>WORKSPACE_MAX_TURN_MS))
        return 'Turn deadline must be a whole number from 1 to '+WORKSPACE_MAX_TURN_MS+' ms.';
    if(loop.toolCalling!==undefined && !['auto','native','text'].includes(loop.toolCalling as string))
        return 'Choose automatic, native or text tool calls.';
    return loopPolicyError(loop);
}

/** Rebuild the effective control flow and reject disconnected or additional
 * branches, unguarded action paths and arbitrary cycles. The only permitted
 * back edge consumes the same bounded tool and pass budgets as simple mode. */
export function compileWorkspaceGraph(graph:WorkspaceGraph, base:LoopSettings={}):LoopSettings{
    const loop={...base};
    if(!Array.isArray(graph.nodes) || graph.nodes.length!==stages.length)throw Error('Incomplete agent loop.');
    for(const id of stages){
        const nodes=graph.nodes.filter(node=>node.id===id);
        if(nodes.length!==1)throw Error('Each stage must occur exactly once.');
        const {config}=nodes[0];
        if(!config || typeof config!=='object' || Array.isArray(config) ||
            Object.keys(config).some(field=>!(stageFields[id] as readonly string[]).includes(field)))
            throw Error('Unsupported stage configuration.');
        for(const field of stageFields[id]){
            delete loop[field];
            if(Object.hasOwn(config,field))Object.assign(loop,{[field]:config[field]});
        }
    }
    const error=graphPolicyError(loop);
    if(error)throw Error(error);
    const expected=paths(loop);
    if(!Array.isArray(graph.edges)||graph.edges.length!==expected.length ||
        !expected.every(edge=>graph.edges.some(e=>e.source===edge.source && e.target===edge.target && e.when===edge.when)))
        throw Error('Invalid branch, missing connection or unsupported cycle.');
    return loop;
}

export function editWorkspaceStage(base:LoopSettings,id:Stage,change:LoopSettings){
    const graph=workspaceGraph(base);
    const node=graph.nodes.find(row=>row.id===id);
    if(!node)throw Error('Unknown stage.');
    node.config={...node.config,...change};
    graph.edges=paths({...base,...change});
    return compileWorkspaceGraph(graph,base);
}
