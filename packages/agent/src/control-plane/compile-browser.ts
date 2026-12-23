/**
 * control-plane/compile-browser — the definition as frontbase's browser
 * loop receives it.
 *
 * The loop runs in the visitor's or the administrator's browser. It accepts
 * one system prompt, a flat list of tool names and a list of skill ids, and
 * nothing else: no context blocks, no scopes, no approval step. This compiler
 * does two things — build that small bundle, and say in the report which of
 * the definition's intents it could not carry.
 *
 * The caps are frontbase's own (its server validates each save against them):
 *   workspace name           100 characters
 *   workspace system prompt  4000 characters
 *   workspace tools            80 names
 *   workspace skills           30 ids
 *   visitor instructions    2000 characters (the embed slices to this)
 *
 * A visitor embed is anonymous, so it reads one thing only: the public
 * instructions its binding declares. They are never derived from the private
 * identity. A binding without instructions compiles to an empty string and
 * the surface's own default text is used.
 */
import { WORKSPACE_MAX_TOOL_CALLS, WORKSPACE_MAX_TURN_MS } from "./types.ts";
import { buildReport, type DefinitionField, type FieldRule } from "./fields.ts";
import type {
  AgentDefinition,
  Compiled,
  FrontbaseVisitorConfig,
  VisitorBundle,
  WorkspaceBundle,
} from "./types.ts";

export const WORKSPACE_PROMPT_MAX = 4000;
export const WORKSPACE_TOOLS_MAX = 80;
export const WORKSPACE_SKILLS_MAX = 30;
export const VISITOR_INSTRUCTIONS_MAX = 2000;

export const VISITOR_BINDING_KIND = "frontbase.visitor";

function approximated(reason: string): FieldRule {
  return { verdict: "approximated", reason };
}

/** Keep first occurrences, in order. */
function unique<T>(values: T[]): T[] {
  const seen = new Set<T>();
  return values.filter((v) => (seen.has(v) ? false : (seen.add(v), true)));
}

/**
 * `text.slice(0, max)` without cutting a character in half. The caps count
 * UTF-16 code units, as the surface's own `.slice` does; a cut that would
 * leave half of a surrogate pair drops that half instead. A bound of zero or
 * less fits nothing: a `slice` with a negative bound would return all but the
 * last characters, so that case is answered before any slice.
 */
export function cut(text: string, max: number): string {
  if (max <= 0) return "";
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const last = head.charCodeAt(head.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head;
}

/** One piece of the identity text, and the definition field it came from. */
export interface IdentitySection {
  field: DefinitionField;
  heading: string | null;
  text: string;
}

/**
 * The identity as one text, in the kernel's own order and with the kernel's
 * own headings, so a model reads the same words on every tier. Empty fields
 * are left out. The persona is taken as written; the other three are trimmed,
 * as the kernel's prompt builder trims them.
 */
export function identitySections(def: AgentDefinition): IdentitySection[] {
  const id = def.spec.identity;
  const sections: IdentitySection[] = [
    { field: "identity.persona", heading: null, text: id.persona },
    { field: "identity.objectives", heading: "## Objectives", text: id.objectives.trim() },
    { field: "identity.guardrails", heading: "## Guardrails", text: id.guardrails.trim() },
    { field: "identity.businessContext", heading: "## Business Context", text: id.businessContext.trim() },
  ];
  return sections.filter((s) => s.text.trim().length > 0);
}

/** frontbase's own limit on the workspace agent's name, as its server validates a save. */
export const WORKSPACE_NAME_MAX = 100;

/**
 * Join the identity sections under a character cap, in order. The first
 * section that does not fit is cut to the room left — to nothing when the
 * room is smaller than a character or the separator that precedes it; the
 * ones after it are left out. Each is reported. What comes out is never
 * longer than the cap.
 */
function joinCapped(
  sections: IdentitySection[],
  max: number,
  overrides: Partial<Record<DefinitionField, FieldRule>>,
  what: string,
): string {
  const kept: string[] = [];
  const used = () => kept.join("\n\n").length + (kept.length ? 2 : 0);
  let full = false;
  for (const section of sections) {
    const body = section.heading ? `${section.heading}\n${section.text}` : section.text;
    const room = max - used();
    if (full || room <= 0) {
      overrides[section.field] = approximated(`${what} is capped at ${max} characters; this text did not fit and was left out.`);
      full = true;
      continue;
    }
    if (body.length <= room) {
      kept.push(body);
      continue;
    }
    full = true;
    const part = cut(body, room);
    if (part.length > 0) {
      kept.push(part);
      overrides[section.field] = approximated(
        `${what} is capped at ${max} characters; this text was cut after ${part.length} of its ${body.length} characters.`,
      );
    } else {
      overrides[section.field] = approximated(`${what} is capped at ${max} characters; this text did not fit and was left out.`);
    }
  }
  return kept.join("\n\n");
}

/**
 * Compile a definition for frontbase's workspace agent: what its profile
 * endpoint hands to the browser loop.
 *
 * A definition is assumed valid: call `parseAgentDefinition` on untrusted
 * input first.
 */
export function compileWorkspace(def: AgentDefinition): Compiled<WorkspaceBundle> {
  const spec = def.spec;
  const notes: string[] = [];
  const overrides: Partial<Record<DefinitionField, FieldRule>> = {};

  const systemPrompt = joinCapped(identitySections(def), WORKSPACE_PROMPT_MAX, overrides, "The system prompt");
  if (systemPrompt.trim().length === 0) {
    overrides["identity.persona"] = approximated(
      "The definition has no identity text, so the workspace agent runs on the surface's own default prompt.",
    );
  }

  const wantedTools = unique(spec.tools.filter((g) => g.enabled).map((g) => g.ref));
  const tools = wantedTools.slice(0, WORKSPACE_TOOLS_MAX);
  if (wantedTools.length > tools.length) {
    overrides["tools.enabled"] = approximated(
      `The workspace agent accepts at most ${WORKSPACE_TOOLS_MAX} tools; ${wantedTools.length - tools.length} were left out.`,
    );
  }

  const wantedSkills = unique(
    spec.skills.filter((g) => g.enabled).map((g) => g.ref.id ?? g.ref.slug).filter((v): v is string => !!v),
  );
  const skills = wantedSkills.slice(0, WORKSPACE_SKILLS_MAX);
  if (wantedSkills.length > skills.length) {
    overrides["skills.enabled"] = approximated(
      `The workspace agent accepts at most ${WORKSPACE_SKILLS_MAX} skills; ${wantedSkills.length - skills.length} were left out.`,
    );
  }

  // frontbase refuses a draft whose name is past its limit; the bundle carries what it would take.
  const name = cut(def.metadata.name, WORKSPACE_NAME_MAX);
  if (name.length < def.metadata.name.length) {
    notes.push(`The workspace agent's name is capped at ${WORKSPACE_NAME_MAX} characters, frontbase's limit; it was cut.`);
  }

  const { temperature, topP, maxOutputTokens } = spec.model.generation;
  const generation = {
    temperature: temperature === null ? null : Math.max(0, Math.min(2, temperature)),
    topP: topP !== null && topP > 0 ? Math.min(topP, 1) : null,
    maxOutputTokens: maxOutputTokens === null ? null : Math.min(maxOutputTokens, 1024),
  };
  if (generation.temperature !== temperature || generation.topP !== topP || generation.maxOutputTokens !== maxOutputTokens)
    notes.push("Generation settings were limited to the workspace range.");
  const loop = { ...spec.loop };
  if (typeof loop.maxToolSteps === "number" && loop.maxToolSteps > WORKSPACE_MAX_TOOL_CALLS) {
    loop.maxToolSteps = WORKSPACE_MAX_TOOL_CALLS;
    overrides["loop.maxToolSteps"] = approximated("Workspace tool calls are capped at " + WORKSPACE_MAX_TOOL_CALLS + ".");
  }
  if (typeof loop.turnBudgetMs === "number" && loop.turnBudgetMs > WORKSPACE_MAX_TURN_MS) {
    loop.turnBudgetMs = WORKSPACE_MAX_TURN_MS;
    overrides["loop.turnBudgetMs"] = approximated("Workspace turns are capped at " + WORKSPACE_MAX_TURN_MS + " ms.");
  }
  return {
    bundle: { name, systemPrompt, tools, skills, ...(Object.keys(loop).length && { loop }),
      ...(Object.values(generation).some(v => v !== null) && { generation }) },
    report: buildReport("browser.workspace", overrides, notes),
  };
}

/** The visitor bindings of a definition, enabled first, in definition order. */
export function visitorBindings(def: AgentDefinition, key?: string): { binding: FrontbaseVisitorConfig; key: string; enabled: boolean }[] {
  const out: { binding: FrontbaseVisitorConfig; key: string; enabled: boolean }[] = [];
  for (const enabled of [true, false]) {
    for (const b of specBindings(def)) {
      if (b.kind !== VISITOR_BINDING_KIND) continue;
      if (key !== undefined && b.key !== key) continue;
      if (b.enabled !== enabled) continue;
      out.push({ binding: b.config as FrontbaseVisitorConfig, key: b.key, enabled });
    }
  }
  return out;
}

function specBindings(def: AgentDefinition): AgentDefinition["spec"]["bindings"] {
  return def.spec.bindings;
}

/**
 * Compile a definition for a published visitor embed: the public instructions
 * its binding declares, and nothing else.
 *
 * `key` selects the binding when an agent has more than one; otherwise the
 * first enabled visitor binding is used. Throws when there is none: the
 * definition is not published to visitors.
 */
export function compileVisitor(def: AgentDefinition, key?: string | undefined): Compiled<VisitorBundle> {
  const found = visitorBindings(def, key);
  const chosen = found[0];
  if (!chosen) {
    throw new Error(
      key === undefined
        ? "compileVisitor: the definition has no frontbase.visitor binding, so it is not published to visitors."
        : `compileVisitor: the definition has no frontbase.visitor binding with the key "${key}".`,
    );
  }
  const notes: string[] = [];
  const overrides: Partial<Record<DefinitionField, FieldRule>> = {};
  if (!chosen.enabled) notes.push("The visitor binding is disabled; the compile shows what it would publish.");
  if (found.length > 1) {
    notes.push(`The definition has ${found.length} visitor bindings; this compile used (${VISITOR_BINDING_KIND}, ${chosen.key}).`);
  }

  const declared = chosen.binding.instructions ?? "";
  let instructions = declared;
  if (declared.trim().length === 0) {
    // Whitespace is not an instruction: the embed gets none, as the note says.
    instructions = "";
    notes.push(
      "The binding declares no public instructions, so the embed was compiled with none. Nothing was taken from the private identity; the surface shows its own default text.",
    );
  } else {
    const kept = cut(declared, VISITOR_INSTRUCTIONS_MAX);
    if (kept.length < declared.length) {
      instructions = kept;
      overrides["bindings"] = approximated(
        `The visitor embed keeps at most ${VISITOR_INSTRUCTIONS_MAX} characters of its instructions; ${declared.length - kept.length} were cut.`,
      );
    }
  }
  // The name is public on this surface. It is the agent's own unless the
  // binding names another (a blank name names none), and the note says which it is.
  const declaredName = chosen.binding.name;
  const hasPublicName = typeof declaredName === "string" && declaredName.trim().length > 0;
  const publicName = hasPublicName ? declaredName : def.metadata.name;
  if (!hasPublicName) {
    notes.push(
      `The embed shows the agent's own name, ${JSON.stringify(def.metadata.name)}, to visitors. The binding's config can set another public name with "name".`,
    );
  }

  return {
    bundle: {
      name: publicName,
      instructions,
      clock: chosen.binding.clock === true,
      ...(chosen.enabled && chosen.binding.views === true && { views: true as const }),
      runtime: chosen.binding.runtime ?? "browser",
      ...(chosen.binding.runtime !== "docker" && chosen.binding.browserModel && { browserModel: chosen.binding.browserModel }),
    },
    report: buildReport("browser.visitor", overrides, notes),
  };
}
