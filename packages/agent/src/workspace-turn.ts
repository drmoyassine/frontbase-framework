import { workspaceDispatcher, workspaceLimits, workspaceGrants, workspaceSampling, type WorkspaceGeneration } from './control-plane/workspace-policy.ts';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { jsonSchema, tool, type ToolSet, type UIMessage } from 'ai';
import { getFallbackProfile, type AgentProfile, type BuiltModel, type ModelGateway } from './agent-profile.ts';
import type { TurnStore } from './backends/turn-store.ts';
import { runAgentTurn } from './run-agent-turn.ts';
import { WORKSPACE_MAX_TURN_MS, type LoopSettings } from './control-plane/types.ts';

export interface WorkspaceHarnessTool {
    name: string;
    write?: boolean;
    description: string;
    run(args: Record<string, unknown>, signal: AbortSignal): unknown;
}
export type WorkspaceHarnessImage = { name: string; dataUrl: string };
export type WorkspaceHarnessMessage = { role: 'user' | 'assistant'; content: string; images?: WorkspaceHarnessImage[] };

const workspaceModelBase = 'https://device.frontbase.invalid/v1';
const workspaceBranding = {
    fallbackProfileName: 'Frontbase Agent', fallbackPersona: '', fallbackObjectives: '',
    orgName: 'Frontbase', personaFallbackSuffix: '', senderName: 'Frontbase',
    approvalReason: 'Review this operation before continuing.', agentName: 'Frontbase Agent',
    mcpClientName: 'frontbase-workspace',
};

function conversationStore(title: string): TurnStore {
    const none = async () => ({ data: null, error: null });
    const empty = async () => ({ data: [], error: null, count: 0 });
    let sequence = 0;
    const append = async () => ({ data: [{ id: ++sequence }], error: null, count: 1 });
    return {
        insertInteraction: append, updateInteractionRow: none, selectHistoryRows: empty,
        selectLastUserRow: none, deleteAssistantRowsAfter: none, selectRecentAssistantRows: empty,
        countUserTurns: empty, selectAssistantUsageRows: empty,
        touchThread: async id => ({ data: [{ id, title, contact_id: 1 }], error: null, count: 1 }),
        insertThread: none, patchThread: none, insertFailure: append, selectActiveMemories: empty,
        rpcResolveProfileId: none, selectProfileRow: none, selectGlobalSkills: empty, selectProfileSkills: empty,
        selectProfileSubagents: empty, selectProfileExternalTools: empty, selectAppSetting: none, selectLlmAccount: none,
    };
}

const inputSchema = jsonSchema<Record<string, unknown>>({ type: 'object', properties: {}, additionalProperties: true });

export function workspaceModel(modelId: string, model: BuiltModel['model']): BuiltModel {
    const gateway: ModelGateway = Object.assign(() => model, {
        getRunId: () => undefined, waitForRunId: async () => undefined,
    });
    return { gateway, model, modelId };
}

export function workspaceCompatibleModel(modelId: string, complete: typeof fetch): BuiltModel {
    const provider = createOpenAICompatible({
        name: 'frontbase-workspace',
        baseURL: workspaceModelBase,
        fetch(input, init) {
            const url = input instanceof Request ? input.url : String(input);
            if (url !== workspaceModelBase + '/chat/completions') throw new Error('Unexpected workspace model operation.');
            return complete(input, init);
        },
    });
    return workspaceModel(modelId, provider.chatModel(modelId));
}

export function runWorkspaceHarnessTurn(options: {
    name: string;
    systemPrompt: string;
    messages: WorkspaceHarnessMessage[];
    tools: WorkspaceHarnessTool[];
    model: BuiltModel;
    execution: 'browser' | 'server';
    vision?: boolean;
    loop?: LoopSettings;
    generation?: WorkspaceGeneration;
    signal: AbortSignal;
    onTool?: (name: string) => void;
}): Promise<Response> {
    const { calls: maxToolCalls, passes } = workspaceLimits(options.loop);
    const dispatch = workspaceDispatcher(options.loop);
    let allowTools = false;
    const budget = options.loop?.turnBudgetMs;
    const profile: AgentProfile = {
        ...getFallbackProfile(workspaceBranding),
        name: options.name,
        persona: options.systemPrompt,
        guardrails: '',
        loop_config: { toolCalling: "native", maxToolSteps: passes,
            ...(budget && { turnBudgetMs: Math.min(budget, WORKSPACE_MAX_TURN_MS) }) },
    };
    let calls = 0;
    const available = workspaceGrants(options.loop, options.tools.map(t => t.name), options.tools);
    const tools: ToolSet = Object.fromEntries(available.map((entry, index) => [
        /^[A-Za-z0-9_-]{1,64}$/.test(entry.name) && !entry.name.startsWith('frontbase_connected_')
            ? entry.name : 'frontbase_connected_' + index,
        tool({
            description: entry.description,
            inputSchema,
            execute: async (args, { abortSignal }) => {
                const signal = abortSignal ? AbortSignal.any([options.signal, abortSignal]) : options.signal;
                signal.throwIfAborted();
                if (!allowTools || calls >= maxToolCalls) return 'Tool call limit reached. Answer using the completed results.';
                calls++;
                return dispatch(entry, signal, async () => {
                    options.onTool?.(entry.name);
                    if (options.execution === "server" && entry.write !== false) {
                        return { reviewChange: { name: entry.name, args }, status: "Awaiting user review. No change has been made. Do not retry." };
                    }
                    const result = await entry.run(args, signal);
                    signal.throwIfAborted();
                    return (typeof result === 'string' ? result : JSON.stringify(result) ?? 'null').slice(0, 12000);
                });
            },
        }),
    ]));
    const messages: UIMessage[] = options.messages.map(({ role, content, images }) => ({
        id: crypto.randomUUID(), role, parts: [
            { type: 'text', text: content },
            ...(role === 'user' ? images ?? [] : []).map(image => ({
                type: 'file' as const, mediaType: 'image/jpeg', filename: image.name, url: image.dataUrl,
            })),
        ],
    }));
    const request = new Request(workspaceModelBase, { method: 'POST', signal: options.signal });
    return runAgentTurn({
        req: request, turnStore: conversationStore(options.name),
        workspaceInference: {
            allowToolsForStep(finalPass) {
                allowTools = !finalPass && calls < maxToolCalls;
                return allowTools;
            },
            sampling: {
                ...workspaceSampling(options.generation),
                ...(options.loop?.stopSequences?.length && {stopSequences: options.loop.stopSequences}),
            }, execution: options.execution, profile, systemPrompt: options.systemPrompt, tools, model: options.model, vision: options.vision,
        },
        token: '', authUserId: 'frontbase-workspace', contactId: 1, contactRow: {},
        callerAccess: {}, isInternalAdmin: false, agentContactId: null, channel: 'app_chat',
        threadId: crypto.randomUUID(), context: {}, messages, approvalResponses: [],
        isApprovalTurn: false, isRegenerateTurn: false, dryRun: false, lovableApiKey: '',
        skipUserPersist: true, corsHeaders: {}, jsonResp: (status, payload) => Response.json(payload, { status }),
    });
}
