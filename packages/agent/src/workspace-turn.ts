import {pairedRead,splitGuidance} from './control-plane/workspace-discovery.ts';
import {contextPermissions} from './control-plane/context-permissions.ts';
import {discoverKnowledge, type KnowledgeDiscovery, type KnowledgeUse} from './control-plane/knowledge-discovery.ts';
import { ContextBudgetError, type ContextLimits, type ContextFragment } from './control-plane/context-budget.ts';
import { workspaceDispatcher, workspaceLimits, workspaceGrants, workspaceSampling, type WorkspaceGeneration } from './control-plane/workspace-policy.ts';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { jsonSchema, tool, type ToolSet, type UIMessage } from 'ai';
import { turnBudgetMsFor, getFallbackProfile, type AgentProfile, type BuiltModel, type ModelGateway } from './agent-profile.ts';
import type { TurnStore } from './backends/turn-store.ts';
import { workspaceOutput } from './workspace-output.ts';
import { runAgentTurn } from './run-agent-turn.ts';
import { WORKSPACE_MAX_TURN_MS, type LoopSettings } from './control-plane/types.ts';

export function harnessTurnBudget(loop?:LoopSettings) {
    return turnBudgetMsFor({loop_config: {turnBudgetMs:loop?.turnBudgetMs ?? null}});
}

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

export type WorkspaceBudget = ContextLimits & {
    /** Trusted adapter limit, distinct from the profile's preferred budget. */
    window?: number;
    fragments?: readonly ContextFragment[];
};

export type WorkspaceMemory = {
    guidance?: {quoteAction?:boolean; receipt:KnowledgeUse; onUse?:KnowledgeDiscovery['onUse']; prepare?:(signal:AbortSignal)=>Promise<boolean>};
    recipient: import('./control-plane/memory.ts').MemoryRecipient;
    source: import('./control-plane/memory.ts').MemoryReference;
    destination: import('./control-plane/memory.ts').MemoryDestination;
};

export async function runWorkspaceHarnessTurn(options: {
    /** Dedicated host-bound lookup. Missing or ambiguous evidence must not fall through. */
    knowledge?:KnowledgeDiscovery;
    /** Host-bound, read-only evidence for this turn. Never copy a request body here. */
    memory?: WorkspaceMemory;
    context?: WorkspaceBudget;
    /** Only the wllama adapter measures at the native tokenization boundary. */
    nativeBudget?: boolean;
    name: string;
    systemPrompt: string;
    extraction?: import('./control-plane/workspace-extraction.ts').FieldExtraction;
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
    if (options.knowledge) {
        const last=options.messages.at(-1);
        const unavailable=()=>Response.json({detail:'No verified guidance for this request.'},{status:403});
        if (options.memory || last?.role!=='user' || last.images?.length ||
            (options.execution==='browser')!==(options.knowledge.destination==='browser')) return unavailable();
        const signal=AbortSignal.any([options.signal,AbortSignal.timeout(Math.min(
            options.loop?.turnBudgetMs ?? WORKSPACE_MAX_TURN_MS, WORKSPACE_MAX_TURN_MS))]);
        const memory=await discoverKnowledge(options.knowledge,last.content,options.loop?.skillMode==='off',signal)
            .catch(()=>null);
        if (!memory || signal.aborted) return unavailable();
        // A caller that supplied only a library cannot also attest to a
        // workspace result. No partial model text may reach the viewer.
        if(pairedRead(last.content)){
            const chunks=[{type:'start'},{type:'text-start',id:'ask'},
                {type:'text-delta',id:'ask',delta:splitGuidance},{type:'text-end',id:'ask'},
                {type:'finish',finishReason:'stop'}];
            return new Response(chunks.map(p=>'data: '+JSON.stringify(p)+'\n\n').join('')+'data: [DONE]\n\n',{
                headers:{'content-type':'text/event-stream','cache-control':'no-store','x-vercel-ai-ui-message-stream':'v1'}});
        }
        options={...options,memory,signal,messages:[last],tools:[]};
    }
    if(options.memory?.guidance){
        const request=options.messages.at(-1)?.content??'';
        const verbatim=!options.knowledge && /\baction\b/i.test(request) && /\b(?:verbatim|exact|word for word)\b/i.test(request);
        const format=verbatim?' For an exact action request, copy the text after Action: from the supplied evidence. Stop at the end of that line. Never invent details.':'';
        options={...options,memory:{...options.memory,guidance:{...options.memory.guidance,quoteAction:verbatim}},
            systemPrompt:options.systemPrompt+format+'\nUse only applicable guidance. Respect exceptions and never recommend prohibited steps.'};
    }
    if (options.memory) {
        const {recipient,destination,source}=options.memory;
        const access=contextPermissions(recipient,destination);
        const last=options.messages.at(-1);
        if (!access || last?.role!=='user' || last.images?.length ||
            (options.execution==='browser')!==(destination==='browser'))
            return Response.json({detail:'Memory turn unavailable.'},{status:403});
        // A dedicated reference never inherits another turn's context or actions.
        options={...options,messages:[last],tools:[],context:{...options.context,fragments:[]},
            memory:{...options.memory,source:access.guard(source)}};
    }
    const original=options.messages.length===1 ? options.messages[0] : undefined;
    if(options.extraction){
        if(!original || original.role!=='user' || original.images?.length || options.memory || options.knowledge ||
            options.tools.length || options.context?.fragments?.length)
            throw Error('Extraction requires one standalone text input.');
        options={...options,messages:[{...original,content:options.extraction.content}]};
    }
    const { calls: maxToolCalls, passes } = workspaceLimits(options.loop);
    const dispatch = workspaceDispatcher(options.loop);
    let allowTools = false;
    let oversizedResult = false;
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
    const available = options.memory ? [] : workspaceGrants(options.loop, options.tools.map(t => t.name), options.tools);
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
                    const text=typeof result === 'string' ? result : JSON.stringify(result) ?? 'null';
                    if (text.length > 12000) {
                        // Keep the oversized payload out of the UI stream. Stop
                        // before the next pass instead of answering from a stub.
                        oversizedResult = true;
                        return 'The tool result is too large. Narrow the request.';
                    }
                    return text;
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
            transform:workspaceOutput(options.systemPrompt,original?.content,options.extraction?.validate),
            ...(options.memory && { memory: options.memory }),
            ...(!(options.execution==='browser' && options.nativeBudget && !options.memory) && { budget: {
                ...options.context,
                modelId:options.model.modelId,
                window:options.context?.window ?? options.context?.budget ?? 4096,
                output:options.generation?.maxOutputTokens ?? 1024,
                tools:Object.entries(tools).map(([name,tool])=>({type:'function',function:{
                    name,description:tool.description,parameters:{type:'object',properties:{},additionalProperties:true},
                }})),
            }}),
            allowToolsForStep(finalPass) {
                if (oversizedResult) throw new ContextBudgetError();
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
