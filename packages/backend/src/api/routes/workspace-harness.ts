import { resolveWorkspaceBranch, workspaceGrants, workspaceInstructions, workspaceReadResult, workspaceHandoffAllowed, relevantEntries, workspaceContextSuffix, workspaceHistoryWindow, workingTurn, type FrontbaseWorkspaceDraft } from '@frontbase/agent/control-plane';
import { createAnthropic } from '@ai-sdk/anthropic';
import {
    runWorkspaceHarnessTurn, workspaceCompatibleModel, workspaceModel,
    type WorkspaceHarnessMessage, type WorkspaceHarnessTool,
} from '@frontbase/agent/workspace-turn';
import { defaultWorkspaceAgentPrompt } from './workspace-agent-profile.js';

const profilePath = '/api/edge-workspace-models/profile';
type WorkspaceProfile = {
    profile: FrontbaseWorkspaceDraft | null;
    tools: { name: string; description: string; write: boolean }[];
    skills: { id: string; name: string; description: string }[];
};

export function workspaceModelStream(response: Response): Response {
    if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
        void response.body?.cancel().catch(() => {});
        return Response.json({ error: { message: 'The model could not stream this request.' } }, { status: 502 });
    }
    return new Response(response.body, { headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-store',
    } });
}

/** Workers AI bindings and legacy Gradio deployments may emit text-only SSE. */
export function normalizeWorkspaceTextStream(response: Response): Response {
    if (!response.ok || !response.body) return response;
    let pending = '';
    const encoder = new TextEncoder();
    const stream = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream<string, Uint8Array>({
        transform(chunk, controller) {
            pending += chunk;
            const lines = pending.split('\n');
            pending = lines.pop() ?? '';
            for (const line of lines) {
                if (!line.startsWith('data:') || line.slice(5).trim() === '[DONE]') {
                    controller.enqueue(encoder.encode(line + '\n'));
                    continue;
                }
                const value = JSON.parse(line.slice(5));
                const choice = value.choices?.[0];
                const replacement = typeof value.response === 'string' || Array.isArray(value.tool_calls)
                    ? { delta: { content: value.response, tool_calls: value.tool_calls }, finish_reason: value.finish_reason }
                    : choice;
                const normalized = replacement ? { ...value, choices: [{ index: 0, ...replacement }] } : value;
                controller.enqueue(encoder.encode('data: ' + JSON.stringify(normalized) + '\n'));
            }
        },
        flush(controller) {
            if (pending) controller.enqueue(encoder.encode(pending + '\n\n'));
        },
    }));
    return new Response(stream, { headers: response.headers });
}

export async function runHostedWorkspaceHarness(options: {
    request: Request;
    dispatch: (request: Request) => Promise<Response> | Response;
    modelId: string;
    messages: WorkspaceHarnessMessage[];
    complete: typeof fetch;
    anthropic?: { base: string; key: string };
    toolCalling: boolean;
    preview?: FrontbaseWorkspaceDraft;
    handoff?: boolean;
    linked?: boolean;
    sourceId?: string;
    reviewer?: {name:string;instructions:string};
    /** Derived independently from the selected transport, never from the reference. */
    inferenceDestination?: 'docker' | 'remote';
    modelWindow?: number;
    /** Only an application-provided binding for a published agent may supply a note. */
    knowledge?: import('@frontbase/agent/control-plane').KnowledgeDiscovery;
    memory?: import('@frontbase/agent/workspace-turn').WorkspaceMemory;
    vision?: boolean;
    role?: string;
    screen?: string;
}): Promise<Response> {
    const { request, dispatch, messages, modelId, complete, anthropic } = options;
    const headers = new Headers(request.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    headers.set('content-type', 'application/json');
    const profileUrl = new URL(profilePath, request.url);
    const selected = await dispatch(new Request(profileUrl, { headers, signal: request.signal }));
    if (!selected.ok) {
        await selected.body?.cancel();
        return Response.json({ detail: 'The published workspace profile is unavailable.' }, { status: selected.status });
    }
    const settings = await selected.json() as WorkspaceProfile;
    // Never silently fall back to a different audience, or run a different
    // profile without its required evidence. Preview and handoff are separate turns.
    const binding=options.knowledge ?? options.memory;
    const preset=settings.profile?.context?.memory;
    if(preset&&preset.preset!=='personal'&&!options.linked&&!options.handoff&&!options.preview&&!binding)
        return Response.json({detail:'Linked memory changed. Reload the chat.'},{status:403});
    if(options.linked&&(!options.memory||!preset||preset.preset==='personal'||
        Object.entries(preset).some(([k,v])=>Reflect.get(options.memory!.recipient.scope,k)!==v)))
        return Response.json({detail:'Memory turn unavailable.'},{status:403});
    if (binding && (!settings.profile || (options.knowledge && options.memory) || options.handoff || options.preview || options.reviewer ||
        !options.inferenceDestination || binding.destination !== options.inferenceDestination))
        return Response.json({detail:'Memory turn unavailable.'},{status:403});
    if (options.handoff && !workspaceHandoffAllowed(settings.profile?.loop, options.sourceId ?? '', modelId))
        return Response.json({detail:'Handoff is disabled for this profile.'},{status:403});
    // Child runs use the public persona alone. No parent role, memory, tool grants
    // or nested handoff survive. The parent's generation and time limits still apply.
    if (options.reviewer) {
        if (!options.handoff || messages.length!==1 || messages[0]?.role!=='user' || messages[0]?.images?.length)
            return Response.json({detail:'Invalid reviewer message.'},{status:400});
        return runWorkspaceHarnessTurn({
            execution:'server', name:options.reviewer.name, systemPrompt:options.reviewer.instructions,
            messages, tools:[], model:workspaceCompatibleModel(modelId,complete),
            loop:{...settings.profile?.loop,mode:'direct',handoff:'off',writePolicy:'deny'},
            generation:settings.profile?.generation, signal:request.signal,
        });
    }
    if (options.preview) {
        // The client supplies draft settings only. Resolve tool implementations, grants
        // and skill text from this principal's current workspace on every test turn.
        const published = settings.profile;
        const allowed = workspaceGrants(published?.loop, published?.tools ?? [], settings.tools);
        settings.profile = {
            ...options.preview,
            tools: allowed.filter(t => options.preview!.tools.includes(t.name)).map(t => t.name),
        };
    }
    const allowedHistory = workspaceHistoryWindow(messages, settings.profile?.context);
    const {messages:history,fragments} = binding || options.handoff
        ? {messages:allowedHistory,fragments:[]}
        : workingTurn(allowedHistory,settings.profile?.context);
    const active = settings.profile && { ...settings.profile, loop: resolveWorkspaceBranch(settings.profile.loop, allowedHistory) };
    const skills = active ? settings.skills.filter(skill => active.skills.includes(skill.id)) : [];
    const query = messages.at(-1)?.content ?? '';
    const grants = workspaceGrants(active?.loop, active?.tools ?? [], settings.tools);
    const candidates = active?.loop?.mode === 'smart' ? relevantEntries(query, grants) : grants;
    const tools: WorkspaceHarnessTool[] = !binding && !options.handoff && options.toolCalling && active ? candidates
        .map(tool => ({
            ...tool,
            async run(args, signal) {
                if (tool.name === 'local_date') return { time: new Date().toISOString(), timezone: 'UTC' };
                return workspaceReadResult(tool, active.loop, signal, async () => {
                    const result = await dispatch(new Request(new URL(profilePath + '/tool', request.url), {
                        method: 'POST', headers, signal, body: JSON.stringify({ name: tool.name, args }),
                    }));
                    if (!result.ok) {
                        await result.body?.cancel();
                        throw Object.assign(new Error('Workspace tool request failed (' + result.status + ').'), {status:result.status});
                    }
                    return (await result.json() as { result: string }).result;
                });
            },
        })) : [];
    const systemPrompt = workspaceInstructions(active?.systemPrompt ?? defaultWorkspaceAgentPrompt, active?.loop, query, binding ? [] : skills, {
        context: binding?'':workspaceContextSuffix(active?.context, options.role, options.screen), hasTools: tools.length > 0,
    });
    const model = anthropic
        ? workspaceModel(modelId, createAnthropic({ baseURL: anthropic.base, apiKey: anthropic.key, fetch: complete })(modelId))
        : workspaceCompatibleModel(modelId, complete);
    return runWorkspaceHarnessTurn({
        ...(options.knowledge && {knowledge:{...options.knowledge,
            skills:skills.filter(s=>options.knowledge!.skills.includes(s.id)).map(s=>s.id)}}),
        ...(options.memory && {memory:options.memory}),
        execution: 'server', name: active?.name ?? 'Workspace Agent', systemPrompt,
        context: { ...active?.context, fragments, window: options.modelWindow ?? active?.context?.budget ?? 4096 },
        messages: history, tools, model, vision: options.vision, loop: active?.loop, generation: active?.generation, signal: request.signal,
    });
}
