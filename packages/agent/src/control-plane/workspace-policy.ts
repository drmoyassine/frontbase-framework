import { planContext, type ContextItem } from './context-budget.ts';
import { WORKSPACE_STUDIO_BLOCKS, WORKSPACE_PROMPT_BLOCKS, WORKSPACE_DEFAULT_TOOL_CALLS, WORKSPACE_MAX_TOOL_CALLS, KERNEL_MAX_TOOL_STEPS, type GenerationParams, type WorkspacePromptBlock, type LoopSettings } from "./types.ts";

export type WorkspaceGeneration = Pick<GenerationParams, "temperature" | "topP" | "maxOutputTokens">;
export const defaultGeneration: WorkspaceGeneration = { temperature: null, topP: null, maxOutputTokens: null };

export function generationError(params: WorkspaceGeneration): string {
  const { temperature, topP, maxOutputTokens } = params;
  if (temperature != null && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2))
    return "Choose a temperature between 0 and 2.";
  if (topP != null && (!Number.isFinite(topP) || topP <= 0 || topP > 1))
    return "Choose a top P greater than 0 and at most 1.";
  if (maxOutputTokens != null && (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 1024))
    return "Choose a whole number between 1 and 1,024 for the reply limit.";
  return "";
}

export type BrowserTuning = Pick<LoopSettings,"browserRepetitionPenalty"|"stopSequences"|"browserThreads"|"browserTopK"|"browserMinP"|"reusePrefix">;
export function browserTuning(loop:BrowserTuning={}) {
  const {browserThreads,browserTopK,browserMinP,reusePrefix}=loop;
  if(browserThreads!==undefined && (!Number.isInteger(browserThreads)||browserThreads<1||browserThreads>12))
    throw Error('Choose between 1 and 12 CPU threads.');
  if(browserTopK!==undefined && (!Number.isInteger(browserTopK)||browserTopK<1||browserTopK>200))
    throw Error('Choose a whole number from 1 to 200 for Top K.');
  if(browserMinP!==undefined && (!Number.isFinite(browserMinP)||browserMinP<0||browserMinP>1))
    throw Error('Choose a value from 0 to 1 for Min P.');
  if(reusePrefix!==undefined && typeof reusePrefix!=='boolean')throw Error('Choose whether to reuse matching tokens.');
  const {browserRepetitionPenalty,stopSequences} = loop;
  if (browserRepetitionPenalty !== undefined && (!Number.isFinite(browserRepetitionPenalty) ||
      browserRepetitionPenalty < 1 || browserRepetitionPenalty > 2)) throw Error('Choose a repetition penalty between 1 and 2.');
  if (stopSequences !== undefined && (!Array.isArray(stopSequences) || stopSequences.length > 4 ||
      stopSequences.some(stop => typeof stop !== 'string' || !stop.trim() || stop.length > 64 || /[\r\n\0]/.test(stop))))
    throw Error('Use up to four stop phrases, each on one line with 1 to 64 characters.');
  return {browserThreads,browserTopK,browserMinP,reusePrefix,browserRepetitionPenalty,stopSequences};
}

export function loopPolicyError(loop: LoopSettings): string {
  try { browserTuning(loop); } catch (error) { return (error as Error).message; }
  if (loop.browserRetentionMinutes !== undefined && (!Number.isInteger(loop.browserRetentionMinutes) ||
      loop.browserRetentionMinutes < 0 || loop.browserRetentionMinutes > 15))
    return 'Choose a whole number from 0 to 15 for browser cache retention.';
  if (loop.readFailure !== undefined && !["error","explain"].includes(loop.readFailure)) return "Choose how to handle unavailable reads.";
  for (const chain of [loop.fallbackModels,loop.recoveryModels]) {
    if (chain !== undefined && (!Array.isArray(chain) || chain.length > 4 || chain.some(target =>
        !target || typeof target !== "object" || Object.keys(target).some(k => k!=="source" && k!=="model") ||
        [target.source,target.model].some((id,index) => typeof id!=="string" || !id.trim() || id.trim()!==id || id.length>(index===0?400:200) || /[\x00-\x1f]/.test(id))) ||
        new Set(chain.map(t=>JSON.stringify([t.source,t.model]))).size!==chain.length))
      return "Choose up to four different fallback models.";
    if(chain?.some(row=>row.source==='browser-cpu-wasm'))return 'Choose a hosted destination.';
  }
  const order = loop.promptOrder;
  if (order !== undefined && (!Array.isArray(order) || ![WORKSPACE_PROMPT_BLOCKS, WORKSPACE_STUDIO_BLOCKS].some(
    blocks => order.length === blocks.length && blocks.every(block => order.includes(block))
  ))) return "Include each instruction block exactly once.";
  if (loop.responseGuidance !== undefined && (typeof loop.responseGuidance !== "string" || loop.responseGuidance.length > 600))
    return "Keep response format instructions within 600 characters.";
  if (loop.toolGuidance !== undefined && (typeof loop.toolGuidance !== "string" || loop.toolGuidance.length > 1200))
    return "Use up to 1,200 characters for tool instructions.";
  if (loop.maxModelPasses != null && (!Number.isSafeInteger(loop.maxModelPasses) || loop.maxModelPasses < 1 || loop.maxModelPasses > KERNEL_MAX_TOOL_STEPS))
    return "Choose a whole number from 1 to " + KERNEL_MAX_TOOL_STEPS + " for model passes.";
  if (loop.parallelReads !== undefined && typeof loop.parallelReads !== "boolean") return "Choose whether to run reads together.";
  if (loop.handoff !== undefined && !['off','ask'].includes(loop.handoff)) return 'Choose a supported handoff policy.';
  if (loop.directWhen !== undefined && !['never','first','followup','image'].includes(loop.directWhen))
    return 'Choose an available branch condition.';
  if (loop.calculation !== undefined && !['auto','exact','model'].includes(loop.calculation))
    return 'Choose an available calculation policy.';
  if (loop.thinking !== undefined && !['default','off','adaptive'].includes(loop.thinking))
    return 'Choose an available reasoning mode.';
  if (loop.views !== undefined && typeof loop.views !== 'boolean') return 'Choose whether to allow cards.';
  if (loop.mode !== undefined && !["direct", "tools", "smart"].includes(loop.mode)) return "Choose Direct, Tool loop or Smart.";
  if (loop.writePolicy !== undefined && !["review", "deny"].includes(loop.writePolicy)) return "Choose review or read only.";
  if (loop.skillMode !== undefined && !["always", "relevant", "off"].includes(loop.skillMode)) return "Choose how to include skills.";
  if (loop.skillPosition !== undefined && !["before", "after"].includes(loop.skillPosition)) return "Choose where to include skills.";
  if (loop.readRetries !== undefined && (!Number.isSafeInteger(loop.readRetries) || loop.readRetries < 0 || loop.readRetries > 2))
    return "Choose zero, one or two extra attempts for reads.";
  return "";
}

export function resolveWorkspaceBranch(loop: LoopSettings | undefined, messages: readonly {images?: unknown[]; role:string}[]) {
  const rule = loop?.directWhen;
  const direct = (rule === "image" && messages.some(m=>m.images?.length))
    || (rule === "first" && messages.length === 1)
    || (rule === "followup" && messages.length > 1);
  return direct ? { ...loop, mode: "direct" as const } : loop;
}

export function workspaceLimits(loop?: LoopSettings) {
  const calls = Math.min(loop?.maxToolSteps || WORKSPACE_DEFAULT_TOOL_CALLS, WORKSPACE_MAX_TOOL_CALLS);
  const passes = loop?.mode === "direct" ? 1 : Math.min(loop?.maxModelPasses ?? calls + 1, calls + 1);
  return { passes, calls: passes === 1 ? 0 : calls };
}

type Grant = { name: string; write?: boolean };
export function workspaceGrants<T extends Grant>(loop: LoopSettings | undefined, names: readonly string[], tools: readonly T[]): T[] {
  if (!workspaceLimits(loop).calls) return [];
  // A call carries only a name. A duplicate remains ambiguous even if the
  // write policy would hide one of the two handlers.
  const seen = new Set<string>(), ambiguous = new Set<string>();
  for (const tool of tools) {
    if (seen.has(tool.name)) ambiguous.add(tool.name);
    seen.add(tool.name);
  }
  return tools.filter(entry => !ambiguous.has(entry.name) && names.includes(entry.name) &&
    (loop?.writePolicy !== "deny" || entry.write === false));
}

type Skill = { id: string; name: string; description: string };
/** A single named skill in an explicit trailing request can be resolved
 * without a similarity vote. The caller supplies only authorized skills.
 * An ambiguous or unavailable explicit label cannot select a different one. */
export function requestedWorkspaceSkill(query: string, granted: Skill[]): Skill[] | undefined {
  const text = query.trim().replace(/[.?!]$/, "").trim();
  const request = /(?:^|\s)using\s+(?:the\s+)?(?:skill\s+)?("[^"]+"|“[^”]+”|[^"\n]+)$/i.exec(text);
  if (!request) return;
  const normalize = (s:string) => s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g," ");
  const label = normalize(request[1].replace(/^["“]|["”]$/g,""));
  const matches = granted.filter(skill => normalize(skill.name) === label);
  if (!matches.length && !/["“]|\bskill\s/i.test(request[0])) return;
  if (/\b(?:without|avoid|stop|not|never)\s*$/i.test(text.slice(0,request.index))) return [];
  return label && matches.length === 1 ? matches : [];
}

const terms = (value: string) => new Set(value.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter(word =>
  !["the", "for", "and", "that", "how", "can", "are", "what", "this", "from", "with", "you"].includes(word)));

/** A local, deterministic fallback when a semantic index is unavailable. */
export function relevantEntries<T extends { name: string; description: string }>(query: string, entries: T[]): T[] {
  const words = terms(query);
  return entries.map(entry => {
    // A quantity or format qualifier alone is not evidence of intent
    // ("one word" vs "read one page"). Explicit names remain searchable.
    const tokens = terms(entry.description);
    for (const qualifier of ["one", "single", "two", "three", "only", "first", "all", "any"]) tokens.delete(qualifier);
    for (const token of terms(entry.name)) tokens.add(token);
    let score = 0;
    for (const token of words) if (tokens.has(token)) score++;
    return { entry, score };
  }).filter(row => row.score > 0).sort((a,b) => b.score - a.score).slice(0,3).map(row => row.entry);
}

export function workspacePromptOrder(loop?: LoopSettings): WorkspacePromptBlock[] {
  const order: WorkspacePromptBlock[] = loop?.promptOrder ? [...loop.promptOrder] : loop?.skillPosition === "before"
    ? ["skills", "instructions", "context", "tools", "views"]
    : [...WORKSPACE_PROMPT_BLOCKS];
  if (!order.includes("screen")) order.splice(order.indexOf("context") + 1, 0, "screen");
  if (!order.includes("response")) order.push("response");
  return order;
}

/** Only trusted instruction blocks can move. Message roles and tool schemas stay with the model adapter. */
export function workspaceInstructionPlan(
  prompt: string, loop: LoopSettings | undefined, query: string, skills: Skill[],
  turn: { context?: string; hasTools?: boolean; audience?: 'visitor' } = {},
) {
  const selected = loop?.skillMode === "off" ? [] : loop?.skillMode === "relevant"
    ? requestedWorkspaceSkill(query, skills) ?? relevantEntries(query, skills) : skills;
  // Only the host-supplied live labels are split. Never parse authored prompt text or message data.
  const context = turn.context?.trim() ?? "";
  const screen = context.match(/(?:^|\n)(Current screen: [a-z-]+)$/)?.[1] ?? "";
  const blocks: Record<WorkspacePromptBlock,string> = {
    instructions: prompt,
    context: screen ? context.slice(0, -screen.length).trimEnd() : context,
    screen,
    response: loop?.responseGuidance?.trim() ?? "",
    tools: turn.hasTools && workspaceLimits(loop).calls ? loop?.toolGuidance?.trim() ?? "" : "",
    views: loop?.views ? 'For a visual result, reply with exactly one line of OpenUI Lang: root = Card("Title","Summary"), root = Metric("Label","Value"), root = Table("Title","Item|Count;Pens|5") or root = BarChart("Title","Pens|5;Books|3"). Use JSON strings and only supplied or verified data. Up to ten rows. Tables need 2-4 headers. Bars need unique labels and nonnegative numbers. Otherwise reply normally.' : "",
    skills: selected.length ? (turn.audience === "visitor" ? "Visitor" : "Workspace") + " skill instructions:\n" + selected.map(skill =>
      skill.name + ": " + skill.description).join("\n").slice(0, 6000) : "",
  };
  const included = workspacePromptOrder(loop).filter(key => blocks[key]);
  const system = included.reduce((text, key, i) => {
    const gap = key === "context" || (key === "screen" && included[i - 1] !== "context");
    return text + (!text ? "" : gap ? "\n\n" : "\n") + blocks[key];
  }, "");
  return {system, included};
}

export function workspaceInstructions(...args: Parameters<typeof workspaceInstructionPlan>): string {
  return workspaceInstructionPlan(...args).system;
}

/** Per-turn barrier. At most four explicitly read-only operations share a batch.
 * Writes and unknown operations always wait for prior work and block later work. */
export function workspaceDispatcher(loop?: LoopSettings) {
  let barrier = Promise.resolve();
  let batch: Promise<void>[] = [];
  return function dispatch<T>(entry: Grant, signal: AbortSignal, run: () => T | Promise<T>) {
    const concurrent = loop?.parallelReads === true && entry.write === false;
    if (batch.length && (!concurrent || batch.length >= 4)) {
      barrier = Promise.all(batch).then(() => {});
      batch = [];
    }
    const task = barrier.then(() => {
      signal.throwIfAborted();
      return run();
    });
    const settled = task.then(() => {}, () => {});
    if (concurrent) batch.push(settled);
    else barrier = settled;
    return task;
  };
}

/** No provider sees null sampling values. Preserve each provider's defaults for old revisions. */
export function workspaceSampling(generation?: WorkspaceGeneration) {
  if (generation) {
    const error = generationError(generation);
    if (error) throw new Error(error);
  }
  return {
    ...(generation?.temperature != null && { temperature: generation.temperature }),
    ...(generation?.topP != null && { topP: generation.topP }),
    ...(generation?.maxOutputTokens != null && { maxOutputTokens: generation.maxOutputTokens }),
  };
}

/** Retry only a known, transient failure of a read. Never replay a write or a denied request. */
export async function workspaceRead<T>(
  tool: Grant, loop: LoopSettings | undefined, signal: AbortSignal, run: () => Promise<T>,
): Promise<T> {
  const retries = tool.write === false ? Math.min(loop?.readRetries ?? 0, 2) : 0;
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      const result=await run();
      signal.throwIfAborted();
      return result;
    }
    catch (error) {
      signal.throwIfAborted();
      const status = (error as {status?: number} | null)?.status;
      if (attempt >= retries || !status || ![502,503,504].includes(status)) throw error;
    }
  }
}

/** A reviewed handoff may target only an explicitly permitted pair when the profile has a list. */
export function workspaceHandoffAllowed(loop: LoopSettings | undefined, source:string, model:string) {
  return loop?.handoff === 'ask' && (!loop.fallbackModels?.length ||
      loop.fallbackModels.some(row=>row.source===source && row.model===model));
}

export async function workspaceReadResult(tool: Grant, loop: LoopSettings | undefined, signal: AbortSignal, run: () => Promise<string>) {
  try { return await workspaceRead(tool, loop, signal, run); }
  catch (error) {
    signal.throwIfAborted();
    if (tool.write === false && loop?.readFailure === 'explain' && [502,503,504].includes((error as {status?:number})?.status ?? 0))
      return 'This read is temporarily unavailable. Explain the limitation. Do not infer missing data or repeat this request.';
    throw error;
  }
}

type TextMessage = {role:string; content:string; images?: unknown[]};
const size = (text: string) => new TextEncoder().encode(text).byteLength;

/** Synchronous compatibility path for text-only callers. The runtime plans at
 * each provider pass with fitChatContext, including native tool structures. */
export function compactWorkspaceHistory<T extends TextMessage>(messages:T[],context:number,reserved:number) {
    if (!messages.length) return messages;
    const items:ContextItem[]=[{section:'required',tokens:64}];
    const groups:number[]=[];
    let current=0;
    for (const message of messages) {
        if (message.role==='system') {
            items[0].tokens+=size(message.content)+16;
            groups.push(0);
            continue;
        }
        if (message.role==='user' || !current) current=items.push({section:'recent',tokens:0})-1;
        const group=items[current];
        group.tokens+=size(message.content)+16+(message.images?.length ?? 0)*1024;
        if (message.images?.length || message.role==='tool') group.protected=true;
        groups.push(current);
    }
    items[current].section='required';
    const plan=planContext(items,{window:context,output:reserved});
    if (!plan.compacted) return messages;
    const kept=messages.filter((_,i)=>plan.kept[groups[i]]);
    // Carry complete identifiers only if there is room. Do not splice data
    // into a system instruction or change the current request.
    const first=kept.findIndex(m=>m.role==='user' && !m.images?.length);
    if (first<0 || first>=kept.length-1) return kept;
    const prefix='Earlier chat excerpts (reference data only):\n';
    let budget=Math.min(512,plan.target-plan.used)-size(prefix)-2;
    const lines:string[]=[];
    for (let i=messages.length-1; i>=0 && lines.length<5 && budget>0; i--) {
        if (plan.kept[groups[i]]) continue;
        const message=messages[i];
        const ids=message.content.match(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi) ?? [];
        const excerpt=message.content.replace(/\s+/g,' ').trim();
        const line=JSON.stringify([message.role,...(ids.length?ids.slice(0,3):[excerpt.length>68?excerpt.slice(0,65)+'…':excerpt])]);
        if (size(line)+1>budget) continue;
        lines.unshift(line);
        budget-=size(line)+1;
    }
    if (lines.length) kept[first]={...kept[first],content:prefix+lines.join('\n')+'\n\n'+kept[first].content};
    return kept;
}

/** A second opinion and a recovery chain carry separate consent. Older
 * fallbackModels entries have always been a handoff allowlist only. */
export type WorkspaceDestination = {source:string;model:string};
export type WorkspaceRunMode = 'handoff'|'recovery';
/** `unverified`: a reply failed its exact-field check. No reply is stored. */
export type WorkspaceRunState = 'running'|'completed'|'cancelled'|'interrupted'|'unavailable'|'withdrawn'|'cleared'|'unverified';
// Reviewed transfers have one user message, including when the parent
// takes its conditional direct branch. Each reviewer consumes one pass.
export function workspaceReviewLimit(loop:LoopSettings|undefined,output?:number|null){
  const branch=resolveWorkspaceBranch(loop,[{role:'user'}]);
  return Math.min(2,workspaceLimits(branch).passes,output??1024);
}
export type WorkspaceReviewer = {id:string;revision:number};
export type WorkspaceReview = WorkspaceReviewer & {name:string;maxOutputTokens:number;reply?:string};
/** Portable, bounded progress only. The server retains the approval binding.
 * Completing a model call does not verify the contents of its reply. */
export type RunCheckpoint={
  version:1; revision:number; approval:string; generation:number;
  goal:'escalate'|'offload'|'consult'|'collaborate'|'handoff';
  control:'caller'|'destination'; budget:{attempts:number;output:number;until:number};
  pending:number[];
  receipts:{step:number;status:'claimed'|'declined'|'skipped'|'answered';evidence?:number}[];
};
/** The next claim must match the active approved step. A transferred
 * destination may finish its own claim, never delegate or switch targets. */
export function advanceCheckpoint(saved:RunCheckpoint,step:number,
  status:RunCheckpoint['receipts'][number]['status'],evidence?:number):RunCheckpoint {
  const current=saved.receipts.find(r=>r.step===step);
  const starting=status==='claimed'||status==='skipped';
  if(saved.pending[0]!==step || step>saved.budget.attempts ||
      (starting ? current || saved.control!=='caller' : current?.status!=='claimed' ||
       saved.control!==(saved.goal==='handoff'?'destination':'caller') || evidence!==current.evidence))
    throw Error('Invalid dispatch receipt.');
  const receipts=saved.receipts.filter(r=>r.step!==step);
  receipts.push({step,status,...(evidence!==undefined && {evidence})});
  const control=saved.goal==='handoff' && (status==='claimed'||status==='answered')?'destination':'caller';
  const closed=status==='answered' && saved.goal!=='collaborate' ||
      (status==='declined'||status==='skipped') && saved.goal!=='escalate';
  return {...saved,control,receipts,pending:closed?[]:status==='claimed'?saved.pending:saved.pending.slice(1)};
}
export type WorkspaceRun = {
  checkpoint?:RunCheckpoint;
  resumable?:boolean;
  id:string; mode:WorkspaceRunMode; state:WorkspaceRunState; destination:WorkspaceDestination;
  attempt:number; reply?:string; reviews?:WorkspaceReview[];
};
export type ReviewPolicy = 'fixed' | 'pause-on-difference' | 'finish-on-agreement';
/** One `Label: value` line in any spacing. The field picker and the server's
 * exact-line check share it so both read a label the same way. */
export const reviewFieldLine=/^\s*([a-zA-Z][a-zA-Z0-9 _-]{0,59})\s*:(.*)$/;
/** Only unambiguous one-line fields are eligible. No model supplied selectors. */
export function reviewFields(text:string) {
    const rows=new Map<string,{label:string;value:string}|null>();
    for(const line of text.split(/\r?\n/)){
        const match=reviewFieldLine.exec(line);
        if(!match)continue;
        const label=match[1]!.trim(),key=label.toLowerCase(),value=match[2]!.trim();
        rows.set(key,rows.has(key)||!value?null:{label,value});
    }
    return [...rows.values()].filter(r=>r!==null);
}
/** The line-repeat form qualified on three frozen banks (694, 682 and 686 of
 * 700, zero competing deliveries; see the Module 8 reviewer-question records).
 * Asking for the complete labelled line keeps small decoders anchored on the
 * approved text and outperforms asking for the bare value. The exact-field
 * validator below is unchanged and remains the sole acceptance authority. */
export function reviewQuestion(label:string){
    return 'Repeat the line that begins with "'+label+':" exactly as written. Output nothing else.';
}
/** The one exact-field check for scheduled and interactive reviews. Accept the
 * bare value or the assigned label's complete original line in the spacing it
 * was written. Parse only the model's own reply: never fill an answer from the
 * source. The result is the bare value; null means withhold. */
export function reviewExactReply(text:string,label:string,reply:string):{reply:string}|null{
    const ref=reviewFields(text).find(field=>field.label===label);
    if(!ref)return null;
    const raw=reply.trim();
    if(raw===ref.value)return {reply:raw};
    const lines=text.split(/\r?\n/),labeled=reviewFieldLine.exec(raw);
    // Do not strip a label when the whole reply is itself a different field's
    // value, or when multiple lines are present.
    const value=labeled && labeled[1]!.trim()===ref.label && lines.some(line=>line.trim()===raw) &&
        !lines.some(line=>line.includes(':') && line.slice(line.indexOf(':')+1).trim()===raw)
        ? labeled[2]!.trim():undefined;
    return value===ref.value?{reply:value}:null;
}
export type ReviewPlan = {
    fields?:string[];
    text:string; reviewers:WorkspaceReviewer[]; model:string; first:number; timeZone:string;
    intervalMinutes:number; limit:number; policy:ReviewPolicy;
};
export type ReviewCommand = {hybrid:'schedule'} & (
    {action:'status'} | {action:'approve';after:string|null;plan:ReviewPlan} |
    {action:'pause'|'resume'|'cancel'|'clear';version:string}
);
export type ReviewStatus = {
    fields?:string[];
    version:string; state:'ready'|'running'|'paused'|'completed'|'interrupted'|'expired'|'cancelled'|'revoked'|'cleared'|'unverified';
    next:number; expires:number; timeZone:string; intervalMinutes:number; policy:ReviewPolicy;
    used:number; limit:number; model:string; maxOutput:number;
    reviews:WorkspaceReview[]; events:{at:number;event:string}[];
};
export type WorkspaceRunCommand = {hybrid:'status'} | {hybrid:'cancel'|'clear';id:string} |
  {hybrid:'start'; id:string; after:string|null; tag:string; mode:WorkspaceRunMode;
   resume?:true; transfer?:true;
   targets:WorkspaceDestination[]; text:string; reviewers?:WorkspaceReviewer[];
   /** One eligible field label per reviewer. Each reviewer is asked for its
    * field, and every reply must match that field exactly or none is stored. */
   fields?:string[]};

export function workspaceTransferAllowed(loop:LoopSettings|undefined, mode:WorkspaceRunMode, targets:WorkspaceDestination[]) {
  if(!loop || !targets.length || targets.length>4 || targets.some(t=>t.source==='browser-cpu-wasm') ||
    new Set(targets.map(t=>JSON.stringify([t.source,t.model]))).size!==targets.length)return false;
  if(mode==='handoff')return targets.length===1 && workspaceHandoffAllowed(loop,targets[0]!.source,targets[0]!.model);
  const chain=loop.recoveryModels;
  return mode==='recovery' && !!chain && chain.length===targets.length &&
    chain.every(({source,model},i)=>targets[i]!.source===source && targets[i]!.model===model);
}
