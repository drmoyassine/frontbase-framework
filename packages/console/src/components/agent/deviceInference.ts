import { clockTool } from '../../../../frontagent/src/tools';
import type { WorkspaceAgentProfile } from './workspaceAgentProfile';
import { workspaceTurnConfig } from './workspaceInferenceTools';
import { planQwenTurn, selectLfmTools, noWorkspaceMatch } from './system1Policy';
import { exactReadCandidate, tryWorkspaceRead } from './system1Read';
import { edgeInfrastructureApi } from '@/hooks/useEdgeInfrastructure';
import type { DeviceRuntime, DeviceSession } from './deviceRuntimeSessions';
import type { BrowserAgentMessage } from '@frontbase/agent/browser-turn';
import { catalogNames } from './catalogNames';
import { embeddingMode, canComposeRead, splitGuidance, type DiscoveryMode, selectedNames, composeWorkspaceRead, discoverSmartTurn, smartDiscoveryEnabled, workspacePageCountRequest, requestedWorkspaceSkill, resolveWorkspaceTurn, workspaceInstructionPlan, inspectionRoute, workspaceCalculation, workspaceInspection, type InspectionRoute, type WorkspaceInspection, workingTurn, resolveWorkspaceBranch, type ContextFragment, WORKSPACE_DEFAULT_PROMPT } from '@frontbase/agent/control-plane';
import { browserModel, qwenModel } from '@frontbase/agent/browser-models';

export type { DeviceRuntime, DeviceSession } from './deviceRuntimeSessions';

type Turn = BrowserAgentMessage;

export async function createWorkspaceDeviceSession(scope?: string): Promise<DeviceSession> {
    if (import.meta.env.VITE_DEPLOYMENT_MODE==='cloud') {
        // A Cloud tab owns a private decoder. Never share KV state across projects or accounts.
        return (await import('./deviceRuntimeSessions')).createDeviceSession();
    }
    if (globalThis.crossOriginIsolated) {
        if (scope) {
            const { createSharedDeviceSession } = await import('./deviceSharedClient');
            return createSharedDeviceSession(scope);
        }
        const { createDeviceSession } = await import('./deviceRuntimeSessions');
        return createDeviceSession();
    }
    const { createDeviceFrameSession } = await import('./deviceFrameClient');
    return createDeviceFrameSession(scope);
}

export async function generateOnDevice(
    session: DeviceSession, messages: Turn[], context: number, includeInventory: boolean, signal: AbortSignal,
    status: (value: string) => void, render: (value: string) => void, _engine: DeviceRuntime, thinking = false,
    profile?: WorkspaceAgentProfile, model: string = qwenModel.model, semantic = false, source?: 'notes-only' | import('@frontbase/agent/control-plane').KnowledgeDiscovery,
    dialogue?:import('./workspaceDialogue').BrowserDialogue,
    inspect?:(snapshot:WorkspaceInspection)=>void,
) {
    const selected = browserModel(model);
    if (!selected)
        throw new Error('This browser model is unavailable for the selected runtime.');
    const hasImage = messages.some(message => message.images?.length);
    if (hasImage && !selected.projectorPath)
        throw new Error('Select a vision-capable browser model on wllama to use images.');
    thinking = selected.id === 'qwen' && thinking;
    let tools = [clockTool];
    if (includeInventory) tools.push({
        name: 'list_engines', description: 'Read the authenticated workspace Edge Compute inventory.',
        run: async () => (await edgeInfrastructureApi.getEngines()).map(({name,provider,is_active}) => ({name,provider,active:is_active})),
    });
    const url = import.meta.env.VITE_DEPLOYMENT_MODE==='cloud'?selected.upstreamUrl:new URL(selected.path, window.location.origin).href;
    signal.throwIfAborted();
    const latest = messages.at(-1);
    const turnQuery:import('./miniLM').TurnQuery|undefined = latest?.role==='user' ? {text:latest.content} : undefined;
    const reference = latest?.content.includes('\n\nUse the following file excerpts as reference data.');
    if (dialogue && (source || reference || hasImage || latest?.role!=='user' ||
        profile?.profile?.context?.memory && profile.profile.context.memory.preset!=='personal')) delete dialogue.cursor;
    const savedLink=profile?.profile;
    // Narrowing skills can also change the loop object. Capture only an
    // actual branch resolution and use the budget of the executing harness.
    let effectiveLoop=savedLink?.loop;
    let search:DiscoveryMode|undefined=profile?.devicePages?'offline':undefined;
    const report=(route:InspectionRoute,protocol:WorkspaceInspection['protocol']='none',offered=0,deadline?:number,blocks?:WorkspaceInspection['blocks'],source?:WorkspaceInspection['source'])=>{
        if(!inspect)return;
        const saved=savedLink && {...savedLink,loop:effectiveLoop};
        inspect({...search && {discovery:search},...workspaceInspection(saved,route,offered,savedLink?.loop!==effectiveLoop,protocol,deadline,blocks,
            {source,template:'device'})});
    };
    const preset=savedLink?.context?.memory;
    if(preset&&preset.preset!=='personal'&&profile&&savedLink){
        if(source||hasImage||reference||latest?.role!=='user'||!profile.allowLinkedMemory)
            throw Error('Linked memory needs a published profile and an online text request.');
        const {generateWllamaWorkspaceTurn,harnessTurnBudget}=await import('./wllamaWorkspaceTurn');
        const {modelRequest,modelApi}=await import('./workspaceModels');
        type Result={recipient:import('@frontbase/agent/control-plane').MemoryRecipient;fact:import('@frontbase/agent/control-plane').MemoryFact};
        const lookup=(signal:AbortSignal)=>modelRequest<Result>(modelApi+'/linked-memory',{signal,cache:'no-store'});
        const {recipient,fact}=await lookup(signal);
        let firstRead=true;
        signal.throwIfAborted();
        if(!recipient||Object.entries(preset).some(([k,v])=>Reflect.get(recipient.scope,k)!==v))
            throw Error('The memory assignment changed. Reload this chat.');
        const loop=resolveWorkspaceBranch(savedLink.loop,[latest]);
        effectiveLoop=loop;
        const input=workspaceInstructionPlan(savedLink.systemPrompt,loop,latest.content,[]);
        if(inspect)report('linked','native',0,harnessTurnBudget(loop),input.included);
        status('Checking the linked answer before showing it…');
        return generateWllamaWorkspaceTurn({session,messages:[latest],context,url,signal,status,render,thinking,model,
            name:savedLink.name,system:input.system,tools:[],loop,generation:savedLink.generation,
            contextLimits:{budget:savedLink.context?.budget,compact:savedLink.context?.compact,allocation:savedLink.context?.allocation},
            memory:{recipient,destination:'browser',source:{async read(who,where,abort){
                abort.throwIfAborted();
                if(who!==recipient||where!=='browser')return null;
                if(firstRead){firstRead=false;return fact;}
                const current=await lookup(abort);
                return JSON.stringify(current.recipient)===JSON.stringify(recipient)?current.fact:null;
            }}}});
    }
    if(source && typeof source!=='string') {
        const saved=profile?.profile;
        if(!saved || !profile || hasImage || reference || latest?.role!=='user' || source.destination!=='browser')
            throw Error('Guidance lookup is unavailable.');
        const {generateWllamaWorkspaceTurn,harnessTurnBudget}=await import('./wllamaWorkspaceTurn');
        const loop=resolveWorkspaceBranch(saved.loop,messages);
        effectiveLoop=loop;
        const granted=profile.skills.filter(s=>saved.skills.includes(s.id) && source.skills.includes(s.id));
        const embeddings=source.embeddings ?? (!source.rank && semantic && import.meta.env.VITE_DEPLOYMENT_MODE!=='cloud'
            ? (await import('./miniLM')).knowledgeEmbeddings : undefined);
        const {system,included}=workspaceTurnConfig({...profile,liveSuffix:undefined,profile:{...saved,loop,tools:[],skills:[]}},[],latest.content);
        if(inspect)report('references','native',0,harnessTurnBudget(loop),included);
        return generateWllamaWorkspaceTurn({session,messages:[latest],context,url,signal,status,render,thinking,model,
            name:saved.name,system,tools:[],loop,generation:saved.generation,contextLimits:saved.context,
            knowledge:{...source,skills:granted.map(s=>s.id),embeddings}});
    }
    const notesOnly=source==='notes-only';
    if(notesOnly){
        // An explicit single-source read must never fall through to general
        // generation or a direct tool call. Use only the current question.
        const configured=profile?.profile;
        if(!profile || !semantic || !configured?.context?.notes || hasImage || reference || latest?.role!=='user'
            || import.meta.env.VITE_DEPLOYMENT_MODE==='cloud'){
            throw Error('Saved-note lookup is not available for this request.');
        }
        messages=[latest];
        tools=[];
        profile={...profile,tools:[],skills:[],profile:{...configured,tools:[],skills:[],
            context:{budget:configured.context.budget,allocation:configured.context.allocation,compact:configured.context.compact,
                notes:true,referenceLimit:1,referencePosition:'before'}}};
    }
    const useCutoff = selected.id !== 'qwen';
    const resolved=resolveWorkspaceTurn(profile,messages,!!source||includeInventory,profile?.liveSuffix);
    messages=resolved.messages;
    const {loop}=resolved;
    effectiveLoop=loop;
    if (profile?.profile && loop !== profile.profile.loop) {
        profile = {...profile,profile:{...profile.profile,loop}};
        status('Branch matched · direct reply');
    }
    if(!source && !profile?.devicePages && profile?.profile && profile.discovery && profile.routingTag &&
        profile.allowLinkedMemory && !dialogue?.cursor && !hasImage && !reference && latest?.role==='user' &&
        smartDiscoveryEnabled(loop) && import.meta.env.VITE_DEPLOYMENT_MODE!=='cloud'){
        const saved=profile.profile;
        signal=AbortSignal.any([signal,AbortSignal.timeout(resolved.deadline)]);
        const {workspaceGuidance}=await import('./workspaceGuidance');
        const index=semantic?(await import('./miniLM')).knowledgeEmbeddings:undefined;
        const guidance=await workspaceGuidance(profile.routingTag,signal).catch(error=>{index?.clear();throw error;});
        if(!guidance)index?.clear();
        else {
            search=semantic?'encoder':'disabled';
            const decision=await discoverSmartTurn({...guidance,embeddings:index,
                onEmbedding:r=>{search=embeddingMode(r.status);}},latest.content,loop,
                resolved.skills,resolved.grants,signal,(text,vector)=>{
                    if(turnQuery?.text===text)turnQuery.vector=vector;
                });
            signal.throwIfAborted();
            if(decision?.clarification){
                report('clarify');
                render(decision.clarification);
                return;
            }
            if(decision?.combined){
                if(!canComposeRead(saved.systemPrompt,loop)){
                    report('clarify');
                    render(splitGuidance);
                    return;
                }
                const {available}=workspaceTurnConfig({...profile,tools:resolved.grants},[],latest.content);
                const tool=available.find(t=>t.name==='pages_list');
                if(!tool)throw Error('Page read unavailable.');
                const text=await composeWorkspaceRead(decision.memory,decision.combined,s=>tool.run({},s),signal);
                signal.throwIfAborted();
                report('references','none',1);
                status('Verified guidance and workspace pages');
                render(text);
                return;
            }
            if(decision?.memory){
                const {generateWllamaWorkspaceTurn,harnessTurnBudget}=await import('./wllamaWorkspaceTurn');
                const {system,included}=workspaceTurnConfig({...profile,liveSuffix:undefined,
                    profile:{...saved,loop,tools:[],skills:[]}},[],latest.content);
                if(inspect)report('references','native',0,harnessTurnBudget(loop),included);
                return generateWllamaWorkspaceTurn({session,messages:[latest],context,url,signal,status,render,thinking,model,
                    name:saved.name,system,tools:[],loop,generation:saved.generation,contextLimits:saved.context,
                    memory:decision.memory});
            }
        }
    }
    if (profile?.devicePages && resolved.routing && latest && workspacePageCountRequest(latest.content)) {
        if(dialogue)delete dialogue.cursor;
        report('deny');
        render('The workspace total is unavailable offline. Reconnect to check the current page count.');
        return;
    }
    const factoryEligible = semantic && resolved.routing && !thinking && loop?.thinking !== 'adaptive';
    let factoryText=factoryEligible && messages.length===1;
    let direct=false;
    if(dialogue&&(!resolved.plain||!profile?.profile||
        loop?.mode==='direct'||loop?.mode==='tools'||loop?.maxModelPasses===1))delete dialogue.cursor;
    const adaptive = loop?.thinking === 'adaptive' && selected.id === 'qwen';
    if (adaptive || loop?.thinking === 'off') thinking = false;
    if (loop?.turnBudgetMs)
        signal = AbortSignal.any([signal, AbortSignal.timeout(resolved.deadline)]);
    if (profile?.profile) profile = { ...profile, tools: resolved.grants, skills: resolved.skills };
    else if (profile && loop?.writePolicy === 'deny') profile = { ...profile, tools: profile.tools.filter(tool => tool.write === false) };
    if (!dialogue && resolved.routing && profile?.profile && latest && loop?.calculation==='exact') {
        const answer=workspaceCalculation(profile.profile,latest.content);
        if(answer?.text) {
            report('calculation');
            render(answer.text);
            return;
        }
    }
    // The host owns this short-lived choice set. Neither messages nor completions
    // are deserialized as a pending operation.
    if (dialogue && profile?.profile && latest && resolved.plain) {
        const { browserRoute } = await import('./workspaceDialogue');
        const decision=await browserRoute(profile,dialogue,latest.content,signal,status,resolved.standaloneRecord);
        signal.throwIfAborted();
        if(decision?.text){
            report(inspectionRoute(decision));
            status('Workspace · '+decision.reason);
            render(decision.text);
            return;
        }
        if(decision?.fresh) {
            messages=[latest];
            factoryText=factoryEligible;
        }
        if(decision?.kind==='answer'||decision?.kind==='reason') {
            direct=true;
            if(decision.kind==='reason'&&adaptive)thinking=true;
        }
    }
    if (direct && !semantic && profile) profile={...profile,tools:[]};
    if (notesOnly) status('Checking saved notes');
    else if (loop?.mode === 'direct' || loop?.maxModelPasses === 1) status('Direct reply · tools off');
    else if (loop?.mode === 'tools') status('Tool loop · using granted tools');
    else if (!semantic) status('MiniLM off');
    else if (hasImage || reference) status('MiniLM skipped for attachments');
    else if (latest?.role === 'user') {
        const published = profile?.profile;
        // Classify only authorized metadata. Keep local implementations separate, including the clock identity.
        const candidates = profile && published ? profile.tools.filter(tool => published.tools.includes(tool.name))
            : tools.map(({ name, description }) => ({ name, label: name, description, write: false }));
        const catalog = candidates;
        const query = latest.content;
        const reply = !direct && profile && published ? await tryWorkspaceRead(query, profile, signal) : undefined;
        signal.throwIfAborted();
        if (reply !== undefined) {
            report('read');
            status('MiniLM skipped for direct read');
            render(reply);
            return;
        }
        if (catalog.length) {
            status('Finding relevant workspace tools on this device…');
            // Only the latest request and granted descriptions enter this local worker.
            const advice = await import('./miniLM').then(({ adviseWorkspaceTurn }) =>
                adviseWorkspaceTurn(query, catalog.map(({ name, description }) => ({ name, description })), signal, 'tool', status, turnQuery)
            ).catch(() => undefined);
            signal.throwIfAborted();
            search??=advice?'semantic':'encoder';
            let offered = candidates;
            let clarify = false;
            if (advice && useCutoff) {
                offered = selectLfmTools(advice, candidates);
            } else if (advice && factoryText && noWorkspaceMatch(advice, candidates)) {
                offered = [];
            } else if (advice) {
                const plan = planQwenTurn(advice, candidates, thinking, messages.length === 1);
                thinking = direct ? thinking : adaptive ? !advice.decision.blocked && !advice.decision.clarify && advice.decision.complexity === 2 : plan.thinking;
                if (adaptive) status(thinking ? 'Reasoning enabled for complex request' : 'Reasoning skipped');
                offered = plan.tools;
                clarify = !!plan.clarify;
            } else if (useCutoff) {
                // An unavailable encoder must not expose the entire catalog to a small model.
                offered = [];
            }

            // Exact requests with custom instructions still go through the model. Only a unique,
            // already allowed read can replace a missed match, even when the encoder failed.
            if (useCutoff) {
                const read = exactReadCandidate(query, candidates, published?.tools);
                if (read && !offered.includes(read)) offered = [read];
            }
            if (direct) { offered=[]; clarify=false; }
            const routing = advice ? 'ready' : useCutoff ? 'unavailable · exact reads only' : 'unavailable · using granted tools';
            status(`MiniLM ${routing} · ${offered.length} tool${offered.length === 1 ? '' : 's'} offered`);

            const clarification = '\nIf the request is missing a required detail, ask one short clarifying question.';
            if (profile && published) {
                profile = { ...profile, tools: offered };
                if (clarify) profile.profile = { ...published, systemPrompt: published.systemPrompt + clarification };
            } else {
                tools = tools.filter(tool => offered.some(candidate => candidate.name === tool.name));
                if (clarify) profile = {
                    profile: null, tools: [], skills: [],
                    defaultPrompt: (profile?.defaultPrompt ?? WORKSPACE_DEFAULT_PROMPT) + clarification,
                };
            }
        } else status('MiniLM skipped · no tools available');
    }
    if (semantic && !reference && !hasImage && latest?.role==='user' && profile?.profile?.loop?.skillMode==='relevant') {
        const saved = profile.profile;
        const granted = profile.skills.filter(s=>saved.skills.includes(s.id));
        const named = requestedWorkspaceSkill(latest.content,granted);
        if (named) {
            profile = {...profile,skills:named,profile:{...saved,loop:{...saved.loop,skillMode:'always'}}};
            status('Matching skills · '+named.length);
        } else if (granted.length) {
            const names = catalogNames(granted);
            const keys = granted.map((s,i)=>({name:names[i],description:s.description.slice(0,600)}));
            const advice = await import('./miniLM').then(({adviseWorkspaceTurn}) =>
                adviseWorkspaceTurn(latest.content,keys,AbortSignal.any([signal,AbortSignal.timeout(4000)]),'discovery',undefined,turnQuery)
            ).catch(()=>undefined);
            signal.throwIfAborted();
            // Only this turn receives the narrowed list. Fall back to shared keyword matching if unavailable.
            if (advice) {
                const selected = selectedNames(advice.ranking,keys.map(k=>k.name));
                const skills = granted.filter((_,i)=>selected.has(keys[i].name));
                profile = {...profile,skills,profile:{...saved,loop:{...saved.loop,skillMode:'always'}}};
                status('Matching skills · '+skills.length);
            }
        }
    }
    let route:InspectionRoute='model';
    const live = profile?.profile?.context;
    const fragments:ContextFragment[]=[];
    if (import.meta.env.VITE_DEPLOYMENT_MODE!=='cloud' && profile && !hasImage && !reference && (live?.notes || live?.pages || live?.savedViews || live?.components)) {
        const { localReferenceTurn } = await import('./localReferenceTurn');
        let conflictingDurations=false;
        const enriched = notesOnly
            ? await localReferenceTurn(messages,profile,signal,true,turnQuery,{index:'grounded',format:'extract',
                onConflict:()=>{conflictingDurations=true;}},fragments)
            : await localReferenceTurn(messages,profile,signal,semantic,turnQuery,undefined,fragments,()=>{search='storage';}).catch(()=>{search='storage';return messages;});
        signal.throwIfAborted();
        if(notesOnly && enriched===messages){
            report('missing');
            status('No supporting note');
            render(conflictingDurations?'The saved notes give conflicting durations. Which record or version should I use?'
                :'I could not verify that from the saved notes. Could you give me another detail to look up?');
            return;
        }
        if (enriched !== messages) {
            messages = enriched;
            profile = { ...profile, tools: [] };
            route='references';
            status('Using local references · tools off for this reply');
        }
    }
    if (!notesOnly && !hasImage && !reference && !fragments.some(f=>f.required)) {
        const task=workingTurn(messages,live);
        // A field-only answer and an excerpt must not silently replace one another.
        if(!fragments.length || !task.fragments.some(f=>f.fieldRead)){
            messages=task.messages;
            fragments.unshift(...task.fragments);
        }
    }
    const contextLimits={budget:live?.budget,compact:live?.compact,allocation:live?.allocation,fragments};
    const {generateWllamaWorkspaceTurn,harnessTurnBudget}=await import('./wllamaWorkspaceTurn');
    const standalone=resolved.standaloneRecord && messages.length===1 && !fragments.length;
    const {system,available,included,source:origin,extraction}=workspaceTurnConfig(profile,tools,latest?.content,standalone);
    if(standalone && !available.length && factoryText && savedLink){
        const result=workspaceCalculation(savedLink,latest!.content)?.text;
        if(result){ report('calculation'); status('Calculated locally · integers'); render(result); return; }
        status('Direct conversation · no tools');
    }
    const protocol=loop?.toolCalling==='text' && !hasImage?'text':'native';
    if(inspect)report(route,protocol,available.length,harnessTurnBudget(loop),included,origin);
    return generateWllamaWorkspaceTurn({session,messages,context,contextLimits,url,signal,status,render,thinking,model,
        name:profile?.profile?.name ?? 'Workspace Agent',system,extraction,tools:available,generation:profile?.profile?.generation,
        loop:profile?.profile?.loop,projectorUrl:selected.projectorPath && new URL(selected.projectorPath,url).href});
}
