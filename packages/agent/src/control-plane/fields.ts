/**
 * control-plane/fields — which definition fields each runtime surface can
 * honour, and the report built from that.
 *
 * This is the honesty half of the contract. A compiled bundle is what a
 * runtime receives; the report says, field by field, whether that is the
 * definition's intent. The rules are DATA: one table per surface, complete by
 * type (TypeScript refuses a surface that forgets a field), and each reason
 * names the mechanics that make it so.
 *
 * The four surfaces:
 *   kernel            the turn engine (server: Docker/Node, Supabase Edge)
 *   browser.workspace frontbase's workspace agent — the loop runs in the
 *                     browser; tools run through the site's own endpoint
 *   browser.visitor   a published frontbase visitor embed — anonymous, public
 *   prompt            a consumer that receives text only (an n8n node, a
 *                     pipeline task, a one-shot classifier)
 */
import type { CompileReport, FieldReport, Verdict } from "./types.ts";

/** Every definition field a compiler accounts for, in the order reports list them. */
export const DEFINITION_FIELDS = [
  "identity.persona",
  "identity.objectives",
  "identity.guardrails",
  "identity.businessContext",
  "prompt.contextConfig",
  "prompt.template",
  "model.account",
  "model.model",
  "model.fallbackAccount",
  "model.visionAccount",
  "model.generation",
  "model.limits.dailyTurns",
  "model.limits.dailyTokens",
  "behavior.passthroughMode",
  "behavior.showToolCalls",
  "behavior.exposeAsTool",
  "behavior.toolLabel",
  "behavior.toolDescription",
  "behavior.sortOrder",
  "channels",
  "audiences",
  "tools.enabled",
  "tools[].scope",
  "tools[].activeWhen",
  "tools[].approvalMode",
  "skills.enabled",
  "skills[].activeWhen",
  "subAgents",
  "externalTools",
  "bindings",
  "loop.toolCalling",
  "loop.maxToolSteps",
  "loop.turnBudgetMs",
] as const;

export type DefinitionField = typeof DEFINITION_FIELDS[number];

export const SURFACES = ["kernel", "browser.workspace", "browser.visitor", "prompt"] as const;

export type Surface = typeof SURFACES[number];

/** The runtime tier a surface belongs to. */
export function tierOf(surface: Surface): CompileReport["tier"] {
  if (surface === "kernel") return "kernel";
  if (surface === "prompt") return "prompt";
  return "browser";
}

export type FieldRule = { verdict: Verdict; reason: string };
/** Complete by type: a surface that forgets a field does not compile. */
export type SurfaceRules = Record<DefinitionField, FieldRule>;

const USED: FieldRule = { verdict: "honoured", reason: "Read from this bundle by the runtime, as written." };
/**
 * Honoured in another way: the bundle does not carry the grants and gates
 * themselves but what they admit for this turn, so the runtime has nothing
 * left to decide.
 */
const APPLIED: FieldRule = {
  verdict: "honoured",
  reason: "Applied to the bundle: it holds what the definition's grants and gates admit for this turn.",
};

function ignored(reason: string): FieldRule {
  return { verdict: "ignored", reason };
}
function approximated(reason: string): FieldRule {
  return { verdict: "approximated", reason };
}

/** A field this surface never reads. */
const dropped = (reason: string) => ignored(reason);

/**
 * A kernel deployment honours this field, but not through the bundle: when it
 * matters, it is read from the agent tables, not from the profile a turn runs
 * on. The report says so rather than "honoured", which would promise
 * something the bundle cannot keep. `readsWith` completes "… from the agent
 * tables".
 */
const FROM_THE_AGENT_TABLES = (readsWith: string) =>
  approximated(`Not read from this bundle: ${readsWith} from the agent tables, so it applies where the definition is stored.`);

const KERNEL: SurfaceRules = {
  "identity.persona": USED,
  "identity.objectives": USED,
  "identity.guardrails": USED,
  "identity.businessContext": USED,
  "prompt.contextConfig": USED,
  "prompt.template": USED,
  "model.account": USED,
  "model.model": USED,
  "model.fallbackAccount": USED,
  "model.visionAccount": USED,
  "model.generation": ignored(
    "The engine takes its output budget and reasoning effort from the model account; it has no generation parameters per agent.",
  ),
  "model.limits.dailyTurns": USED,
  "model.limits.dailyTokens": USED,
  "behavior.passthroughMode": USED,
  "behavior.showToolCalls": USED,
  "behavior.exposeAsTool": FROM_THE_AGENT_TABLES("an agent that lists this one as a sub-agent reads whether it may be called (expose_as_tool)"),
  "behavior.toolLabel": FROM_THE_AGENT_TABLES("an agent that lists this one as a sub-agent reads the tool's label (tool_label)"),
  "behavior.toolDescription": FROM_THE_AGENT_TABLES(
    "an agent that lists this one as a sub-agent reads the tool's description (tool_description)",
  ),
  "behavior.sortOrder": FROM_THE_AGENT_TABLES("routing reads the agent's order among candidates (sort_order, resolve_agent_profile)"),
  "channels": FROM_THE_AGENT_TABLES("routing reads the agent's channels (resolve_agent_profile)"),
  "audiences": FROM_THE_AGENT_TABLES("routing reads the agent's audiences (resolve_agent_profile)"),
  "tools.enabled": APPLIED,
  "tools[].scope": USED,
  "tools[].activeWhen": USED,
  "tools[].approvalMode": FROM_THE_AGENT_TABLES("the approval gate reads each tool's approval mode (agent_profile_tools.approval_mode)"),
  "skills.enabled": APPLIED,
  "skills[].activeWhen": APPLIED,
  "subAgents": APPLIED,
  "externalTools": APPLIED,
  "bindings": ignored("The turn engine does not read bindings; frontbase surfaces read them."),
  // Loop settings: the engine reads them from the bundle (`loop_config`),
  // and an agent can only tighten. `text` tool calling and a step cap above
  // the runtime's depend on the values, so compileKernel overrides them.
  "loop.toolCalling": USED,
  "loop.maxToolSteps": USED,
  "loop.turnBudgetMs": {
    verdict: "honoured",
    reason: "Read from this bundle by the runtime. A budget longer than the runtime's own, which is a deployment setting, is cut to that.",
  },
};

const SITE_DECIDES_MODEL = dropped(
  "The site's model selection decides which model answers; the definition does not.",
);

const BROWSER_WORKSPACE: SurfaceRules = {
  "identity.persona": USED,
  "identity.objectives": USED,
  "identity.guardrails": USED,
  "identity.businessContext": USED,
  "prompt.contextConfig": ignored(
    "The browser loop gathers no context: nothing about the caller, the page or the history enters its prompt.",
  ),
  "prompt.template": ignored("The browser loop has no template engine."),
  "model.account": SITE_DECIDES_MODEL,
  "model.model": SITE_DECIDES_MODEL,
  "model.fallbackAccount": SITE_DECIDES_MODEL,
  "model.visionAccount": SITE_DECIDES_MODEL,
  "model.generation": ignored("The site's model surface applies its own generation parameters."),
  "model.limits.dailyTurns": ignored("The browser loop enforces its own caps; daily limits are not applied."),
  "model.limits.dailyTokens": ignored("The browser loop enforces its own caps; daily limits are not applied."),
  "behavior.passthroughMode": ignored("The browser loop has no passthrough mode."),
  "behavior.showToolCalls": ignored("The browser interface decides what it shows; the agent does not."),
  "behavior.exposeAsTool": ignored("Nothing calls this agent as a tool from the browser loop."),
  "behavior.toolLabel": ignored("Nothing calls this agent as a tool from the browser loop."),
  "behavior.toolDescription": ignored("Nothing calls this agent as a tool from the browser loop."),
  "behavior.sortOrder": ignored("Order on the surface is the surface's to decide."),
  "channels": ignored("The binding places the agent on its surface; channels are not read."),
  "audiences": ignored("Everyone who reaches the surface gets the same agent; audiences are not evaluated."),
  "tools.enabled": APPLIED,
  "tools[].scope": ignored(
    "Every tool call runs as the signed-in administrator through the site's own endpoint; the grant's scope is not applied.",
  ),
  "tools[].activeWhen": ignored("Tools are not gated by page, entity or channel in the browser loop."),
  "tools[].approvalMode": ignored(
    "The browser loop has no approval step; a tool runs when the model calls it.",
  ),
  "skills.enabled": approximated(
    "Only each skill's name and description reach the model, appended to the system prompt; the body is never loaded.",
  ),
  "skills[].activeWhen": ignored("Skills are not gated by page, entity or channel in the browser loop."),
  "subAgents": ignored("The browser loop runs no sub-agents."),
  "externalTools": ignored("The browser loop calls no MCP server and makes no HTTP tool call of its own."),
  "bindings": USED,
  "loop.toolCalling": ignored(
    "frontbase's browser loop asks the model for tool calls in text and reads no setting; how the browser runtime should take this one is an open question for the frontbase team.",
  ),
  "loop.maxToolSteps": ignored(
    "frontbase's browser loop allows two tool calls per turn by a constant in its code and reads no setting; the default for the browser runtime is an open question for the frontbase team.",
  ),
  "loop.turnBudgetMs": ignored("The browser loop has no turn deadline — it stops when the user cancels — and reads no setting."),
};

const BROWSER_VISITOR: SurfaceRules = {
  "identity.persona": dropped(
    "The visitor embed reads only the binding's public instructions; nothing is derived from the private identity.",
  ),
  "identity.objectives": dropped(
    "The visitor embed reads only the binding's public instructions; nothing is derived from the private identity.",
  ),
  "identity.guardrails": dropped(
    "The visitor embed reads only the binding's public instructions; nothing is derived from the private identity.",
  ),
  "identity.businessContext": dropped(
    "The visitor embed reads only the binding's public instructions; nothing is derived from the private identity.",
  ),
  "prompt.contextConfig": dropped("The visitor embed gathers no context."),
  "prompt.template": dropped("The visitor embed has no template engine."),
  "model.account": dropped("The binding names the runtime; the definition's model is not read."),
  "model.model": dropped("The binding names the runtime; the definition's model is not read."),
  "model.fallbackAccount": dropped("The visitor embed has no fallback model."),
  "model.visionAccount": dropped("The visitor embed has no vision model."),
  "model.generation": ignored("The visitor surface fixes its own token budget; these are not applied."),
  "model.limits.dailyTurns": ignored("The surface rate-limits its visitors; daily limits per agent are not applied."),
  "model.limits.dailyTokens": ignored("The surface rate-limits its visitors; daily limits per agent are not applied."),
  "behavior.passthroughMode": ignored("The visitor embed has no passthrough mode."),
  "behavior.showToolCalls": ignored("The visitor embed has no tool display."),
  "behavior.exposeAsTool": ignored("Nothing calls this agent as a tool from a visitor embed."),
  "behavior.toolLabel": ignored("Nothing calls this agent as a tool from a visitor embed."),
  "behavior.toolDescription": ignored("Nothing calls this agent as a tool from a visitor embed."),
  "behavior.sortOrder": ignored("The embedding page places the embed; the agent has no order."),
  "channels": ignored("The binding places the embed; channels are not read."),
  "audiences": ignored("A visitor is anonymous; audiences are not evaluated."),
  "tools.enabled": ignored("The browser visitor embed calls no tools but the device clock."),
  "tools[].scope": ignored("The browser visitor embed calls no tools but the device clock."),
  "tools[].activeWhen": ignored("The browser visitor embed calls no tools but the device clock."),
  "tools[].approvalMode": ignored("The browser visitor embed calls no tools but the device clock."),
  "skills.enabled": ignored("The visitor embed loads no skills."),
  "skills[].activeWhen": ignored("The visitor embed loads no skills."),
  "subAgents": ignored("The visitor embed runs no sub-agents."),
  "externalTools": ignored("The visitor embed calls no external tool."),
  "bindings": USED,
  "loop.toolCalling": ignored("The visitor embed runs the browser loop as it is and reads no loop setting."),
  "loop.maxToolSteps": ignored("The visitor embed runs the browser loop as it is and reads no loop setting."),
  "loop.turnBudgetMs": ignored("The visitor embed runs the browser loop as it is and reads no loop setting."),
};

const PROMPT: SurfaceRules = {
  "identity.persona": USED,
  "identity.objectives": USED,
  "identity.guardrails": USED,
  "identity.businessContext": USED,
  "prompt.contextConfig": ignored("A prompt-only consumer has no context to fill blocks with."),
  "prompt.template": ignored("The text is rendered from the identity fields; the raw template is not used."),
  "model.account": dropped("The consumer picks its own model account; the definition does not."),
  "model.model": dropped("The consumer picks its own model; the definition does not."),
  "model.fallbackAccount": dropped("The consumer picks its own model; the definition does not."),
  "model.visionAccount": dropped("The consumer picks its own model; the definition does not."),
  "model.generation": ignored("The consumer applies its own generation parameters."),
  "model.limits.dailyTurns": ignored("The consumer enforces its own limits."),
  "model.limits.dailyTokens": ignored("The consumer enforces its own limits."),
  "behavior.passthroughMode": ignored("A prompt-only consumer has no runtime behaviour to switch."),
  "behavior.showToolCalls": ignored("A prompt-only consumer has no tool display."),
  "behavior.exposeAsTool": ignored("Nothing calls this agent as a tool."),
  "behavior.toolLabel": ignored("Nothing calls this agent as a tool."),
  "behavior.toolDescription": ignored("Nothing calls this agent as a tool."),
  "behavior.sortOrder": ignored("A prompt-only consumer has no agent list to order."),
  "channels": ignored("The consumer decides when the prompt is used."),
  "audiences": ignored("The consumer decides who the prompt is used for."),
  "tools.enabled": ignored("A prompt-only consumer has no tools."),
  "tools[].scope": ignored("A prompt-only consumer has no tools."),
  "tools[].activeWhen": ignored("A prompt-only consumer has no tools."),
  "tools[].approvalMode": ignored("A prompt-only consumer has no tools."),
  "skills.enabled": ignored(
    "Skill bodies are not rendered. Skill descriptions are included only when the caller passes them.",
  ),
  "skills[].activeWhen": ignored("Skill bodies are not rendered."),
  "subAgents": ignored("A prompt-only consumer runs no sub-agents."),
  "externalTools": ignored("A prompt-only consumer calls no external tool."),
  "bindings": ignored("The consumer decides where its prompt is used."),
  "loop.toolCalling": ignored("A prompt-only consumer has no loop."),
  "loop.maxToolSteps": ignored("A prompt-only consumer has no loop."),
  "loop.turnBudgetMs": ignored("A prompt-only consumer has no loop."),
};

const RULES: Record<Surface, SurfaceRules> = {
  "kernel": KERNEL,
  "browser.workspace": BROWSER_WORKSPACE,
  "browser.visitor": BROWSER_VISITOR,
  "prompt": PROMPT,
};

/**
 * Build the report for one compile. `overrides` replace the table where the
 * verdict depends on the values (a prompt too long for a surface, a list past
 * its cap). An override naming a field outside the table throws: a report
 * must account for exactly the fields every report accounts for.
 */
export function buildReport(
  surface: Surface,
  overrides: Partial<Record<DefinitionField, FieldRule>> = {},
  notes: string[] = [],
): CompileReport {
  const rules = RULES[surface];
  const fields: FieldReport[] = DEFINITION_FIELDS.map((field) => {
    const rule = overrides[field] ?? rules[field];
    return { field, verdict: rule.verdict, reason: rule.reason };
  });
  for (const field of Object.keys(overrides)) {
    if (!DEFINITION_FIELDS.includes(field as DefinitionField)) {
      throw new Error(`report override for an unknown field: ${field}`);
    }
  }
  const counts: Record<Verdict, number> = { honoured: 0, approximated: 0, ignored: 0 };
  for (const f of fields) counts[f.verdict]++;
  return { tier: tierOf(surface), surface, fields, notes: [...notes], counts };
}

/** True when nothing the definition says was dropped or degraded on this surface. */
export function isFaithful(report: CompileReport): boolean {
  return report.counts.approximated === 0 && report.counts.ignored === 0;
}
