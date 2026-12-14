import { clockTool, runAgentTurn, type AgentTool } from '../../../../frontagent/src/tools';
import { streamChatCompletion } from '../../../../frontagent/src/chat-stream';
import { modelRequest } from './workspaceModels';
import { profileApi, type WorkspaceAgentProfile } from './workspaceAgentProfile';
import { WORKSPACE_DEFAULT_PROMPT, WORKSPACE_DEFAULT_TOOL_CALLS, WORKSPACE_MAX_TOOL_CALLS, WORKSPACE_MAX_TURN_MS } from '@frontbase/agent/control-plane';
import type { DeviceTurn } from './deviceRuntimeSessions';

export function workspaceTurnConfig(settings: WorkspaceAgentProfile | undefined, fallbackTools: AgentTool[]) {
    const profile = settings?.profile;
    const skills = profile && settings?.skills.filter(skill => profile.skills.includes(skill.id));
    const system = (profile?.systemPrompt ?? settings?.defaultPrompt ?? WORKSPACE_DEFAULT_PROMPT)
        + (skills?.length ? '\nWorkspace skill instructions:\n' + skills.map(skill => skill.name + ': ' + skill.description).join('\n').slice(0, 6000) : '');
    const available: AgentTool[] = profile ? (settings?.tools ?? []).filter(tool => profile.tools.includes(tool.name)).map((tool): AgentTool => {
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
            if (tool.write !== false) {
                const details = JSON.stringify(args, null, 2);
                if (!details || details.length > 2000) return 'Write withheld. This change is too large to review in chat.';
                if (!window.confirm(['Allow this workspace change?', tool.label + ' (' + tool.name + ')', details].join('\n\n')))
                    return 'The user declined this change. Do not retry it.';
                signal.throwIfAborted();
            }
            return (await modelRequest<{ result: string }>(profileApi + '/tool', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: tool.name, args }), signal,
            })).result;
        }};
    }) : fallbackTools;
    return { system, available };
}

export function runWorkspaceTurn(
    messages: DeviceTurn[], settings: WorkspaceAgentProfile | undefined, fallbackTools: AgentTool[], signal: AbortSignal,
    generate: (turns: DeviceTurn[], render: (text: string) => void, signal: AbortSignal) => Promise<void>,
    render: (text: string) => void, status: (text: string) => void, thinking = false,
) {
    const { system, available } = workspaceTurnConfig(settings, fallbackTools);
    const loop = settings?.profile?.loop;
    const cap = Math.min(loop?.maxToolSteps || WORKSPACE_DEFAULT_TOOL_CALLS, WORKSPACE_MAX_TOOL_CALLS);
    const active = loop?.turnBudgetMs
        ? AbortSignal.any([signal, AbortSignal.timeout(Math.min(loop.turnBudgetMs, WORKSPACE_MAX_TURN_MS))]) : signal;
    return runAgentTurn([{ role: 'system', content: system, thinking }, ...messages], available, active,
        (turns, write) => generate(turns, write, active), render, status, cap);
}

export function generateHostedWorkspaceTurn(
    url: string, selection: Record<string, unknown>, messages: DeviceTurn[], settings: WorkspaceAgentProfile | undefined,
    signal: AbortSignal, status: (text: string) => void, render: (text: string) => void,
    onGenerate?: () => void,
) {
    return runWorkspaceTurn(messages, settings, [clockTool], signal, async ([system, ...turns], write, turnSignal) => {
        onGenerate?.();
        const response = await fetch(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: turnSignal,
            body: JSON.stringify({ ...selection, messages: turns, system: system?.content }),
        });
        await streamChatCompletion(response, turnSignal, write);
    }, render, status);
}
