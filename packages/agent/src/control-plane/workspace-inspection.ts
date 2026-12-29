import {workspaceLimits} from './workspace-policy.ts';
import type {WorkspaceRoute} from './workspace-routing.ts';
import type {FrontbaseWorkspaceDraft} from './adapters/frontbase.ts';
import {WORKSPACE_STUDIO_BLOCKS, type WorkspacePromptBlock, WORKSPACE_MAX_TOOL_CALLS, KERNEL_MAX_TOOL_STEPS} from './types.ts';

// Diagnostics are a one-way projection from host decisions. Do not transport
// arbitrary reasons, identifiers, model output, source values or tool arguments.
const routes = ['model','calculation','inline','literal','answer','clarify','deny','cancel','review',
    'pages','page','page-count','styles','engines','clock','read','references','linked','missing'] as const;
export type InspectionRoute = typeof routes[number];
export const discoveryModes={
    semantic:'Semantic search',
    encoder:'Keyword search · encoder unavailable',
    invalid:'Keyword search · invalid embeddings',
    offline:'Device only · online sources unavailable',
    storage:'Local references unavailable · check storage',
    disabled:'Keyword search · semantic search off',
} as const;
export type DiscoveryMode=keyof typeof discoveryModes;
export function embeddingMode(status:'ready'|'unavailable'|'invalid'):DiscoveryMode{
    return status==='ready'?'semantic':status==='invalid'?'invalid':'encoder';
}
export type WorkspaceInspection = {
    discovery?: DiscoveryMode;
    route: InspectionRoute;
    mode: 'direct'|'smart'|'tools';
    protocol: 'native'|'text'|'none';
    passes: number;
    calls: number;
    offered: number;
    deadline: number;
    output: number;
    branch: boolean;
    /** Ordered labels only. No prompt text, memory, identifiers or user input. */
    blocks?: WorkspacePromptBlock[];
    source?:import('./workspace-resolution.ts').InstructionSource;
    template?:'device'|'hosted'|'provider';
    requested?:'auto'|'native'|'text';
};
export function inspectionRoute(plan: WorkspaceRoute): InspectionRoute {
    switch (plan.kind) {
        case 'read':
            switch (plan.reason) {
                case 'page-count': return 'page-count';
                case 'pages_list': return 'pages';
                case 'pages_get': return 'page';
                case 'styles_list': return 'styles';
                case 'list_engines': return 'engines';
                case 'local_date': return 'clock';
                default: return 'read';
            }
        case 'ask': return 'clarify';
        case 'cancel': case 'deny': case 'review': return plan.kind;
        case 'answer':
            if(!plan.text)return 'model';
            if(plan.reason==='calculation')return 'calculation';
            if(plan.reason==='exact-field')return 'inline';
            if(plan.reason==='absent-field')return 'missing';
            return plan.reason==='literal-word'?'literal':'answer';
        default: return 'model';
    }
}
export function workspaceInspection(
    profile: FrontbaseWorkspaceDraft | null | undefined,
    route: InspectionRoute, offered: number, branch: boolean, protocol: WorkspaceInspection['protocol'],
    deadline?: number, blocks?: WorkspacePromptBlock[],
    origin?:{source?:WorkspaceInspection['source']; template:NonNullable<WorkspaceInspection['template']>}
): WorkspaceInspection {
    const loop=profile?.loop;
    const limits=workspaceLimits(loop);
    const generated=protocol!=='none';
    const count=generated && limits.calls ? offered : 0;
    return {
        ...(generated && blocks && {blocks}),
        ...(generated && origin && {source:origin.source,template:origin.template,requested:loop?.toolCalling??'auto'}),
        mode:loop?.mode ?? 'smart', route, branch, protocol, offered:count,
        passes:generated ? limits.passes : 0,
        calls:count ? (protocol==='text' ? Math.min(limits.calls,limits.passes-1) : limits.calls) : 0,
        deadline:deadline ?? loop?.turnBudgetMs ?? 0,
        output:generated ? profile?.generation?.maxOutputTokens ?? 0 : 0,
    };
}
export const inspectionHeader='x-frontbase-inspection';
export function readInspection(header:string|null): WorkspaceInspection|undefined {
    if(!header || header.length>384)return;
    try{
        const {mode,route,protocol,branch,passes,calls,offered,deadline,output,blocks,source,template,requested,discovery}=JSON.parse(header);
        if(discovery!==undefined && (typeof discovery!=='string'||!Object.hasOwn(discoveryModes,discovery)))return;
        const count=(n:unknown,max:number)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0&&n<=max;
        if(!routes.includes(route)||!['smart','tools','direct'].includes(mode)||
            !['native','text','none'].includes(protocol)||typeof branch!=='boolean'||
            !count(passes,KERNEL_MAX_TOOL_STEPS)||!count(calls,WORKSPACE_MAX_TOOL_CALLS)||
            !count(offered,10000)||!count(deadline,2_147_483_647)||!count(output,1024))return;
        if(blocks!==undefined && (protocol==='none'||!Array.isArray(blocks)||blocks.length>WORKSPACE_STUDIO_BLOCKS.length||
            new Set(blocks).size!==blocks.length||!blocks.every(key=>WORKSPACE_STUDIO_BLOCKS.includes(key))))return;
        if(source!==undefined && (!['profile','factory','field-v1','field-v2'].includes(source)||protocol==='none'))return;
        if(template!==undefined && (!['device','hosted','provider'].includes(template)||protocol==='none'))return;
        if(requested!==undefined && (!['auto','native','text'].includes(requested)||protocol==='none'))return;
        return {mode,route,protocol,branch,passes,calls,offered,deadline,output,...(blocks && {blocks}),
            ...(source && {source}),...(template && {template}),...(requested && {requested}),...(discovery && {discovery})};
    }catch{return;}
}
