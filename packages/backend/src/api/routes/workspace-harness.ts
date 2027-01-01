import { hostedConversation, routedResponse, type RouteIdentity } from './workspace-continuation.js';
import { type DiscoveryMode, embeddingMode, canComposeRead, splitGuidance, composeWorkspaceRead, discoverSmartTurn, discoverHostedEntries, smartDiscoveryEnabled, inspectionHeader, inspectionRoute, workspaceCalculation, workspaceInspection, type InspectionRoute, routeWorkspaceTurn,WORKSPACE_MAX_TURN_MS, resolveWorkspaceTurn, workspaceGrants, resolveWorkspaceInstructions, type InstructionSource, type WorkspacePromptBlock, workspaceReadResult, workspaceHandoffAllowed, relevantEntries, workspaceContextSuffix, workingTurn, type FrontbaseWorkspaceDraft } from '@frontbase/agent/control-plane';
import { createAnthropic } from '@ai-sdk/anthropic';
import {
    harnessTurnBudget, runWorkspaceHarnessTurn, workspaceCompatibleModel, workspaceModel,
    type WorkspaceHarnessMessage, type WorkspaceHarnessTool,
} from '@frontbase/agent/workspace-turn';
import { defaultWorkspaceAgentPrompt } from './workspace-agent-profile.js';

const defaultProfilePath = '/api/edge-workspace-models/profile';
type WorkspaceProfile = {
    verifiedPageReads?:boolean;
    routingTag?:string;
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
    identity?: RouteIdentity;
    profilePath?: '/api/workspace-agent/profile';
    requiredTag?: string;
    request: Request;
    dispatch: (request: Request) => Promise<Response> | Response;
    modelId: string;
    messages: WorkspaceHarnessMessage[];
    complete: typeof fetch;
    anthropic?: { base: string; key: string };
    toolCalling: boolean;
    /** A server preset that accepts only messages, e.g. the Gradio Space. */
    fixedReplyLimit?: number;
    preview?: FrontbaseWorkspaceDraft;
    handoff?: boolean;
    reviewed?:{tag:string;mode:'handoff'|'recovery';review?:{id:string;revision:number;maxOutputTokens:number}};
    linked?: boolean;
    sourceId?: string;
    reviewer?: {id:string;revision:number;name:string;instructions:string};
    /** Derived independently from the selected transport, never from the reference. */
    inferenceDestination?: 'docker' | 'remote';
    modelWindow?: number;
    /** Resolved by the workspace API from the current principal, never the request body. */
    canInspect?: boolean;
    /** Only an application-provided binding for a published agent may supply a note. */
    discovery?:(tag:string,signal:AbortSignal)=>Promise<import('@frontbase/agent/control-plane').KnowledgeDiscovery|null>;
    knowledge?: import('@frontbase/agent/control-plane').KnowledgeDiscovery;
    memory?: import('@frontbase/agent/workspace-turn').WorkspaceMemory;
    vision?: boolean;
    role?: string;
    screen?: string;
}): Promise<Response> {
    const { request, dispatch, messages, modelId, complete, anthropic } = options;
    const headers = new Headers(request.headers);
    headers.delete(inspectionHeader);
    headers.delete('x-frontbase-continuation');
    headers.delete('x-frontbase-routing-tag');
    headers.delete('content-length');
    headers.delete('content-encoding');
    headers.set('content-type', 'application/json');
    const profilePath=options.profilePath??defaultProfilePath;
    const profileUrl = new URL(profilePath, request.url);
    const selected = await dispatch(new Request(profileUrl, { headers, signal: request.signal }));
    if (!selected.ok) {
        await selected.body?.cancel();
        return Response.json({ detail: 'The published workspace profile is unavailable.' }, { status: selected.status });
    }
    const settings = await selected.json() as WorkspaceProfile;
    if(options.requiredTag!==undefined && (!settings.profile||settings.routingTag!==options.requiredTag))
        return Response.json({detail:'Workspace access changed.'},{status:409});
    // A fixed preset ignores custom samplers. Reserve its output without changing the saved revision.
    const presetGeneration = options.fixedReplyLimit
        ? {temperature:null, topP:null, maxOutputTokens:options.fixedReplyLimit} : undefined;
    // Pin every tool dispatch to the grant revision, including drafts and Tool loop.
    if(settings.routingTag) headers.set('x-frontbase-routing-tag',settings.routingTag);
    // Never silently fall back to a different audience, or run a different
    // profile without its required evidence. Preview and handoff are separate turns.
    let binding=options.knowledge ?? options.memory;
    let discovery:Awaited<ReturnType<typeof discoverSmartTurn>>;
    let search:DiscoveryMode|undefined;
    let selectedEntries:Awaited<ReturnType<typeof discoverHostedEntries>>;
    const preset=settings.profile?.context?.memory;
    if(preset&&preset.preset!=='personal'&&!options.linked&&!options.handoff&&!options.preview&&!binding)
        return Response.json({detail:'Linked memory changed. Reload the chat.'},{status:403});
    if(options.linked&&(!options.memory||!preset||preset.preset==='personal'||
        Object.entries(preset).some(([k,v])=>Reflect.get(options.memory!.recipient.scope,k)!==v)))
        return Response.json({detail:'Memory turn unavailable.'},{status:403});
    if (binding && (!settings.profile || (options.knowledge && options.memory) || options.handoff || options.preview || options.reviewer ||
        !options.inferenceDestination || binding.destination !== options.inferenceDestination))
        return Response.json({detail:'Memory turn unavailable.'},{status:403});
    if (options.reviewed && (!options.handoff || settings.routingTag!==options.reviewed.tag ||
        messages.length!==1 || messages[0]?.role!=='user' || messages[0]?.images?.length ||
        options.preview || options.screen ||
        options.reviewer?.id!==options.reviewed.review?.id ||
        options.reviewer?.revision!==options.reviewed.review?.revision ||
        (options.reviewer && (options.reviewed.mode!=='handoff'||options.inferenceDestination!=='docker')) ||
        (options.reviewed.mode==='recovery' && !settings.profile?.loop?.recoveryModels?.some(
            pair=>pair.source===options.sourceId && pair.model===modelId))))
        return Response.json({detail:'Review the current profile again.'},{status:403});
    if (options.handoff && options.reviewed?.mode!=='recovery' && !workspaceHandoffAllowed(settings.profile?.loop, options.sourceId ?? '', modelId))
        return Response.json({detail:'Handoff is disabled for this profile.'},{status:403});
    // Child runs use the public persona alone. No parent role, memory, tool grants
    // or nested handoff survive. The parent's generation and time limits still apply.
    if (options.reviewer) {
        if (!options.handoff || messages.length!==1 || messages[0]?.role!=='user' || messages[0]?.images?.length)
            return Response.json({detail:'Invalid reviewer message.'},{status:400});
        return runDockerReview(options.reviewer, messages, modelId, complete, request.signal,
            settings.profile, options.modelWindow, options.reviewed?.review?.maxOutputTokens, presetGeneration ?? settings.profile?.generation);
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
    if(options.discovery && settings.profile && settings.routingTag && !binding && !options.handoff &&
        !options.preview && !options.reviewer && !request.headers.has('x-frontbase-continuation')){
        const scope=resolveWorkspaceTurn(settings,messages);
        if(scope.plain && smartDiscoveryEnabled(scope.loop)){
            const signal=AbortSignal.any([request.signal,AbortSignal.timeout(scope.deadline)]);
            try{
                const granted=await options.discovery(settings.routingTag,signal);
                if(granted){
                    if(granted.destination!==options.inferenceDestination)throw Error('Destination changed');
                    search=granted.rank?'semantic':'encoder';
                    discovery=await discoverSmartTurn({...granted,onEmbedding:r=>{
                        search=embeddingMode(r.status);
                        granted.onEmbedding?.(r);
                    }},scope.query,scope.loop,scope.skills,scope.grants,signal);
                    if(discovery?.clarification)
                        return annotate(routedResponse({kind:'ask',reason:'guidance',text:discovery.clarification}));
                    if(discovery?.combined){
                        if(!canComposeRead(settings.profile.systemPrompt,scope.loop))
                            return annotate(routedResponse({kind:'ask',reason:'guidance',text:splitGuidance}));
                        if(!options.toolCalling || !options.identity?.owner)
                            return routedResponse({kind:'deny',reason:'pages_list',text:'The page read is unavailable.'});
                        const text=await composeWorkspaceRead(discovery.memory,discovery.combined,async abort=>{
                            const result=await dispatch(new Request(new URL(profilePath+'/tool',request.url),{
                                method:'POST',headers,signal:abort,body:JSON.stringify({name:'pages_list',args:{}}),
                            }));
                            if(!result.ok)throw Error('Page read failed.');
                            const value=(await result.json() as {result:string}).result;
                            await verifyRead(abort);
                            return value;
                        },signal);
                        signal.throwIfAborted();
                        return annotate(routedResponse({kind:'read',reason:'pages_list',text}));
                    }
                    if(discovery?.memory)binding=discovery.memory;
                    else selectedEntries=await discoverHostedEntries(discovery,scope.query,scope.grants,scope.skills,scope.loop);
                    signal.throwIfAborted();
                }
            }catch{return Response.json({detail:'Workspace guidance unavailable.'},{status:403});}
        }
    }
    const context=binding||options.handoff?'':workspaceContextSuffix(settings.profile?.context,options.role,options.screen);
    const resolved=resolveWorkspaceTurn(settings,messages,!!binding||!!options.handoff,context);
    const {messages:allowedHistory,active,grants,skills,query}=resolved;
    let {messages:history,fragments} = binding || options.handoff
        ? {messages:allowedHistory,fragments:[]}
        : workingTurn(allowedHistory,settings.profile?.context);
    const routed=!options.handoff && resolved.routing && !!active && !!options.identity?.owner && !!settings.routingTag &&
        !options.preview && options.toolCalling;
    const continuation=request.headers.has('x-frontbase-continuation');
    if(continuation&&!routed)return Response.json({detail:'The previous request is no longer available.'},{status:409});
    async function verifyRead(signal: AbortSignal) {
        if (!settings.routingTag) throw Error('Missing workspace grant.');
        const check = await dispatch(new Request(new URL(profilePath + '/verify', request.url), {
            method: 'POST', headers, signal,
        }));
        if (!check.ok || (await check.json() as {current?:boolean}).current !== true)
            throw Error('Workspace access changed.');
        signal.throwIfAborted();
    }
    const candidates = routed ? grants : selectedEntries ? grants.filter(t=>selectedEntries.tools.has(t.name))
        : active?.loop?.mode === 'smart' ? relevantEntries(query, grants) : grants;
    let tools: WorkspaceHarnessTool[] = !binding && !options.handoff && options.toolCalling && active ? candidates
        .map(tool => ({
            ...tool,
            async run(args, signal) {
                if (tool.name === 'local_date') return { time: new Date().toISOString(), timezone: 'UTC' };
                const value = await workspaceReadResult(tool, active.loop, signal, async () => {
                    const result = await dispatch(new Request(new URL(profilePath + '/tool', request.url), {
                        method: 'POST', headers, signal, body: JSON.stringify({ name: tool.name, args }),
                    }));
                    if (!result.ok) {
                        await result.body?.cancel();
                        throw Object.assign(new Error('Workspace tool request failed (' + result.status + ').'), {status:result.status});
                    }
                    return (await result.json() as { result: string }).result;
                });
                if (tool.write === false) await verifyRead(signal);
                return value;
            },
        })) : [];
    function annotate(response:Response){
        if(search && response.ok && !options.handoff && options.canInspect)
            response.headers.set('x-frontbase-discovery',search);
        return response;
    }
    function inspected(response:Response,route:InspectionRoute,generated:boolean,blocks?:WorkspacePromptBlock[],source?:InstructionSource) {
        annotate(response);
        if(!options.canInspect||request.headers.get(inspectionHeader)!=='1'||!response.ok||options.handoff)return response;
        const snapshot=workspaceInspection(active,route,tools.length,active?.loop!==settings.profile?.loop,
            generated?'native':'none',generated?harnessTurnBudget(active?.loop):active?.loop?.turnBudgetMs??WORKSPACE_MAX_TURN_MS,blocks,
            {source,template:options.inferenceDestination==='docker'?'hosted':'provider'});
        if(search)snapshot.discovery=search;
        if(generated && options.fixedReplyLimit)snapshot.output=options.fixedReplyLimit;
        response.headers.set(inspectionHeader,JSON.stringify(snapshot));
        return response;
    }
    // An explicit arithmetic preference may be previewed without starting a
    // continuation or executing a tool. Never reuse a live conversation here.
    if(options.preview && resolved.routing && active?.loop?.calculation==='exact'){
        const answer=workspaceCalculation(active,query);
        if(answer?.text)return inspected(routedResponse(answer),'calculation',false);
    }
    if(routed && active && options.identity && settings.routingTag){
        const session=await hostedConversation(options.identity,request,settings.routingTag);
        if(continuation&&!session.cursor)return Response.json({detail:'The pending request changed. Please start again.'},{status:409});
        const signal=AbortSignal.any([request.signal,AbortSignal.timeout(resolved.deadline)]);
        const plan=await routeWorkspaceTurn({query,profile:active,verifiedPageReads:settings.verifiedPageReads,tools:settings.tools,scope:session.scope,
            cursor:session.cursor,standaloneRecord:resolved.standaloneRecord,signal,current:()=>!signal.aborted,async read(name,args,abort){
                const matched=tools.filter(t=>t.name===name&&t.write===false);
                if(matched.length!==1)throw Error('This workspace read is unavailable.');
                return matched[0]!.run(args,abort);
            }});
        signal.throwIfAborted();
        if(plan.text||plan.review){
            const token=plan.cursor ? await session.save(plan.cursor):undefined;
            signal.throwIfAborted();
            const response=routedResponse(plan,token);
            // A trusted read receipt, never derived from a model's OpenUI text.
            if(plan.kind==='read' && plan.reason==='page-count' && active.loop?.views)
                response.headers.set('x-frontbase-workspace-view','pages.total');
            if(plan.review)response.headers.set('x-frontbase-routing-tag',settings.routingTag);
            return inspected(response,inspectionRoute(plan),false);
        }
        if(plan.fresh){history=messages.slice(-1);fragments=[];}
        if(plan.kind==='answer'||plan.kind==='reason')tools=[];
        else if(selectedEntries)tools=tools.filter(t=>selectedEntries.tools.has(t.name));
        else if(active.loop?.mode==='smart')tools=relevantEntries(query,tools);
    }
    const filtered=selectedEntries?.skills;
    const {system:systemPrompt,included,source,extraction} = resolveWorkspaceInstructions(active?.systemPrompt ?? defaultWorkspaceAgentPrompt,
        filtered?{...active?.loop,skillMode:'always'}:active?.loop,query,binding?[]:filtered?skills.filter(s=>filtered.has(s.id)):skills,{
        context, hasTools: tools.length > 0, standalone:resolved.standaloneRecord && history.length===1 && !fragments.length,
    });
    const model = anthropic
        ? workspaceModel(modelId, createAnthropic({ baseURL: anthropic.base, apiKey: anthropic.key, fetch: complete })(modelId))
        : workspaceCompatibleModel(modelId, complete);
    const response=await runWorkspaceHarnessTurn({
        ...(options.knowledge && {knowledge:{...options.knowledge,
            skills:skills.filter(s=>options.knowledge!.skills.includes(s.id)).map(s=>s.id)}}),
        ...(discovery?.memory && {memory:discovery.memory}),
        ...(options.memory && {memory:options.memory}),
        execution: 'server', name: active?.name ?? 'Workspace Agent', systemPrompt, extraction,
        context: { ...active?.context, fragments, window: options.modelWindow ?? active?.context?.budget ?? 4096 },
        messages: history, tools, model, vision: options.vision, loop: active?.loop, generation: presetGeneration ?? active?.generation, signal: request.signal,
    });
    if(response.ok && settings.routingTag && tools.some(t=>t.write!==false))
        response.headers.set('x-frontbase-routing-tag',settings.routingTag);
    return inspected(response,options.knowledge||discovery?.memory?'references':options.memory?'linked':'model',true,included,source);
}

/** One direct pass, shared by interactive and scheduled reviews. No tool or parent context. */
export function runDockerReview(reviewer:{name:string;instructions:string}, messages:WorkspaceHarnessMessage[],
    modelId:string, complete:typeof fetch, signal:AbortSignal, profile:WorkspaceProfile['profile'],
    modelWindow?:number, cap?:number, generation?:FrontbaseWorkspaceDraft['generation']){
    return runWorkspaceHarnessTurn({
        execution:'server', name:reviewer.name, systemPrompt:reviewer.instructions,
        messages, tools:[], model:workspaceCompatibleModel(modelId,complete),
        context:{window:Math.min(modelWindow??4096,profile?.context?.budget??4096),fragments:[]},
        loop:{mode:'direct',handoff:'off',writePolicy:'deny',maxModelPasses:1,
            turnBudgetMs:profile?.loop?.turnBudgetMs,stopSequences:profile?.loop?.stopSequences},
        generation:cap !== undefined ? {
            temperature:profile?.generation?.temperature??null,topP:profile?.generation?.topP??null,
            maxOutputTokens:Math.min(profile?.generation?.maxOutputTokens??1024,cap)
        } : generation, signal:signal,
    });
}
