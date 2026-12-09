import { clockTool, runAgentTurn, type AgentTool } from '../../../../frontagent/src/tools';
import { streamChatCompletion } from '../../../../frontagent/src/chat-stream';
import { modelRequest } from './workspaceModels';
import { profileApi, type WorkspaceAgentProfile } from './workspaceAgentProfile';
import type { ZigTurn } from './zigTokenizer';

const fallbackPrompt = 'You are the Frontbase Workspace Agent. Answer briefly.';

export function workspaceTurnConfig(settings: WorkspaceAgentProfile | undefined, fallbackTools: AgentTool[]) {
    const profile = settings?.profile;
    const skills = profile && settings?.skills.filter(skill => profile.skills.includes(skill.id));
    const system = (profile?.systemPrompt ?? settings?.defaultPrompt ?? fallbackPrompt)
        + (skills?.length ? '\nWorkspace skill instructions:\n' + skills.map(skill => skill.name + ': ' + skill.description).join('\n').slice(0, 6000) : '');
    const available: AgentTool[] = profile ? (settings?.tools ?? []).filter(tool => profile.tools.includes(tool.name)).map(tool =>
        tool.name === clockTool.name ? clockTool : { ...tool, run: async (args, signal) =>
            (await modelRequest<{ result: string }>(profileApi + '/tool', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: tool.name, args }), signal,
            })).result,
        }) : fallbackTools;
    return { system, available };
}

export function runWorkspaceTurn(
    messages: ZigTurn[], settings: WorkspaceAgentProfile | undefined, fallbackTools: AgentTool[], signal: AbortSignal,
    generate: (turns: ZigTurn[], render: (text: string) => void) => Promise<void>,
    render: (text: string) => void, status: (text: string) => void, thinking = false,
) {
    const { system, available } = workspaceTurnConfig(settings, fallbackTools);
    return runAgentTurn([{ role: 'system', content: system, thinking }, ...messages], available, signal, generate, render, status);
}

export function generateHostedWorkspaceTurn(
    url: string, selection: Record<string, unknown>, messages: ZigTurn[], settings: WorkspaceAgentProfile | undefined,
    signal: AbortSignal, status: (text: string) => void, render: (text: string) => void,
) {
    return runWorkspaceTurn(messages, settings, [clockTool], signal, async ([system, ...turns], write) => {
        const response = await fetch(url, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
            body: JSON.stringify({ ...selection, messages: turns, system: system?.content }),
        });
        await streamChatCompletion(response, signal, write);
    }, render, status);
}
