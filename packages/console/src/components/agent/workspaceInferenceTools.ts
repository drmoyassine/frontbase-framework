import { reviewWorkspaceWrite } from './workspaceWriteReview';
import { clockTool, runAgentTurn, type AgentTool } from '../../../../frontagent/src/tools';
import { modelRequest } from './workspaceModels';
import { profileApi, type WorkspaceAgentProfile } from './workspaceAgentProfile';
import { browserTuning, workspaceGrants, workspaceInstructionPlan, workspaceReadResult, WORKSPACE_DEFAULT_PROMPT, workspaceLimits, WORKSPACE_MAX_TURN_MS } from '@frontbase/agent/control-plane';
import type { DeviceTurn } from './deviceRuntimeSessions';

export function workspaceTurnConfig(settings: WorkspaceAgentProfile | undefined, fallbackTools: AgentTool[], query = '') {
    const profile = settings?.profile;
    const skills = profile && settings?.skills.filter(skill => profile.skills.includes(skill.id));
    const available: AgentTool[] = profile ? workspaceGrants(profile.loop, profile.tools, settings?.tools ?? []).map((tool): AgentTool => {
        if (tool.name === clockTool.name) return clockTool;
        if(settings?.devicePages) return {...tool,run:async(args,signal)=>{
            if(tool.name!=='pages_list' || tool.write!==false || !args || Object.keys(args).length)
                throw Error('Only page names are available offline.');
            const {openWorkspaceOffline}=await import('../../../../frontagent/src/offline/client');
            const {preparedPages}=await import('@/lib/offline-builder/drafts');
            const db=await openWorkspaceOffline();
            if(!db)throw Error('Unlock your offline workspace first.');
            const pages=await preparedPages(db,false);
            signal.throwIfAborted();
            return JSON.stringify({success:true,total:pages.length,data:pages.slice(0,10).map(p=>({title:p.title||p.name}))});
        }};
        return { ...tool, run: async (args, signal) => {
            signal.throwIfAborted();
            // A published tool grant makes a write available. The user still reviews each proposed mutation.
            if (tool.write !== false) return reviewWorkspaceWrite(tool.name, args, signal, tool.label, settings?.onPageUpdated, settings?.routingTag);
            const tag = settings?.routingTag;
            const headers = { 'Content-Type': 'application/json', ...(tag && {'x-frontbase-routing-tag':tag}) };
            const result = await workspaceReadResult(tool, profile.loop, signal, async () => (await modelRequest<{ result: string }>(profileApi + '/tool', {
                method:'POST', headers, body:JSON.stringify({name:tool.name,args}), signal,
            })).result);
            if (tag) {
                const verified = await modelRequest<{current:boolean}>(profileApi + '/verify', {
                    method:'POST', headers, signal, cache:'no-store',
                });
                signal.throwIfAborted();
                if (verified?.current !== true || settings?.routingTag !== tag) throw Error('Workspace access changed.');
            }
            return result;
        }};
    }) : fallbackTools;
    const {system,included} = workspaceInstructionPlan(profile?.systemPrompt ?? settings?.defaultPrompt ?? WORKSPACE_DEFAULT_PROMPT,
        profile?.loop, query, skills ?? [], { context: settings?.liveSuffix, hasTools: available.length > 0 });
    return { system, available, included };
}

export function runWorkspaceTurn(
    messages: DeviceTurn[], settings: WorkspaceAgentProfile | undefined, fallbackTools: AgentTool[], signal: AbortSignal,
    generate: (turns: DeviceTurn[], render: (text: string) => void, signal: AbortSignal) => Promise<void>,
    render: (text: string) => void, status: (text: string) => void, thinking = false,
) {
    const { system, available } = workspaceTurnConfig(settings, fallbackTools, messages.at(-1)?.content);
    const loop = settings?.profile?.loop;
    // Text requests dispatch one tool at a time. Reserve the last pass for the answer.
    const { passes } = workspaceLimits(loop);
    const cap = passes - 1;
    const active = loop?.turnBudgetMs
        ? AbortSignal.any([signal, AbortSignal.timeout(Math.min(loop.turnBudgetMs, WORKSPACE_MAX_TURN_MS))]) : signal;
    return runAgentTurn([{ role: 'system', content: system, thinking, tuning: browserTuning(loop), generation: settings?.profile?.generation }, ...messages], available, active,
        (turns, write) => generate(turns, write, active), render, status, cap);
}
