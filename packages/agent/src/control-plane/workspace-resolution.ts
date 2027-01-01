import {inlineVisualKind,visualInstructions,presentationInstruction,presentationOptions} from './workspace-views.ts';
import { workspaceHistoryWindow, WORKSPACE_DEFAULT_PROMPT, type FrontbaseWorkspaceDraft } from './adapters/frontbase.ts';
import { resolveWorkspaceBranch, workspaceGrants, workspaceInstructionPlan, workspaceLimits } from './workspace-policy.ts';
import { EXTRACTION_INSTRUCTIONS, prepareExtraction } from './workspace-extraction.ts';
import { hasFieldFallback, workspaceRoutingEnabled } from './workspace-routing.ts';
import { WORKSPACE_MAX_TURN_MS, type LoopSettings } from './types.ts';

type Skill = {id:string; name:string; description:string};
type Grant = {name:string; write?:boolean};
type Message = {role:string; content:string; images?:unknown[]};

/** Intersect host authority with one revision before routing, including zero-pass turns.
 * Discovery may narrow these grants. It can never add a tool or skill. */
export function resolveWorkspaceTurn<M extends Message,T extends Grant>(
    settings:{profile:FrontbaseWorkspaceDraft|null; tools:T[]; skills:Skill[]; verifiedPageReads?:boolean}|undefined,
    input:M[], isolated=false, liveContext?:string,
) {
    const saved=settings?.profile;
    const messages=workspaceHistoryWindow(input,saved?.context);
    const last=messages.at(-1);
    const query=last?.content ?? '';
    const loop=resolveWorkspaceBranch(saved?.loop,messages);
    const active=saved && (saved.loop===loop?saved:{...saved,loop});
    const grants=workspaceGrants(loop,active?.tools??[],settings?.tools??[]);
    const skills=settings?.skills.filter(s=>active?.skills.includes(s.id))??[];
    const plain=last?.role==='user' && !isolated && !liveContext && !messages.some(m=>m.images?.length) &&
        !query.includes('\n\nUse the following file excerpts as reference data.');
    const routing=plain && !!active && workspaceRoutingEnabled(active,settings?.verifiedPageReads?query:undefined);
    return {messages,active,loop,query,grants,skills,routing,plain,
        // A declaration is self-contained only before any history is trimmed.
        standaloneRecord: routing && input.length===1 && !active?.context?.memory,
        limits:workspaceLimits(loop),
        deadline:Math.min(loop?.turnBudgetMs??WORKSPACE_MAX_TURN_MS,WORKSPACE_MAX_TURN_MS)};
}

export type InstructionSource='profile'|'factory'|'field-v1'|'field-v2';
export const FIELD_INSTRUCTIONS='Only output the requested value or the specified fallback. No explanation, no formatting, no guesses.';
export function resolveWorkspaceInstructions(
    prompt:string, loop:LoopSettings|undefined, query:string, skills:Skill[],
    turn:{context?:string; hasTools:boolean; standalone?:boolean},
) {
    const factory=prompt===WORKSPACE_DEFAULT_PROMPT;
    // On factory Smart turns keep ordinary model inputs stable when cards are
    // enabled. Authored guidance, skills, block order and other modes keep
    // their configured instructions. A visual request never adds authority.
    const ordinary=loop?.views && factory && (loop.mode??'smart')==='smart' &&
        !loop.toolGuidance && !loop.responseGuidance && !skills.length && !turn.context &&
        !/\b(?:card|metric|chart|table|dashboard|visual(?:ize|ise|ization|isation)?|openui|widget|graph|view)s?\b/i.test(query);
    const plan=workspaceInstructionPlan(prompt,ordinary?{...loop,views:false}:loop,query,skills,turn);
    // A user-provided missing-value convention is an output format. Never
    // infer the value or copy user data into privileged instructions.
    const standalone=turn.standalone && factory && (loop?.mode??'smart')==='smart' &&
        !turn.hasTools && !skills.length && !loop?.toolGuidance && plan.system===prompt;
    if(turn.standalone && factory && loop?.views && (loop.mode??'smart')==='smart' &&
        !turn.hasTools && !turn.context && !skills.length && !loop.toolGuidance && !loop.responseGuidance &&
        !loop.promptOrder && plan.included.includes('views')){
        const kind=inlineVisualKind(query);
        if(presentationOptions(query)?.project)plan.system=presentationInstruction;
        else if(kind)plan.system=visualInstructions[kind];
    }
    const field=standalone && hasFieldFallback(query);
    const request=field ? prepareExtraction(query) : undefined;
    const extraction=request?.kind==='extract'?request:undefined;
    const source:InstructionSource=extraction?'field-v2':field?'field-v1':factory?'factory':'profile';
    // In a closed, no-tool factory turn the general workspace advice can
    // compete with the requested format on small models. Keep the task
    // instruction static. All record data stays in the user message.
    // Only quoted, resolved values are copy tasks. Without one, asking
    // for a verbatim copy can cause a model to echo an unrelated field.
    if(extraction)plan.system=extraction.copyLiteral?EXTRACTION_INSTRUCTIONS:FIELD_INSTRUCTIONS;
    else if(field)plan.system+='\n\n'+FIELD_INSTRUCTIONS;
    else if(standalone && /\b(?:in|with|just|only) (?:one|a single|1) word[.!?]*$/i.test(query.trim())){
        plan.system='Follow the user’s instructions precisely. Check the order of words and letters. Respond with just the answer, one word.';
    }
    return {...plan,source,extraction};
}
