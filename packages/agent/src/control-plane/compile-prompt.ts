/**
 * control-plane/compile-prompt — the definition as a consumer that receives
 * text only: an n8n node, a pipeline task, a one-shot classifier.
 *
 * The prompt carries the identity — persona, objectives, guardrails, business
 * context — in the kernel's own order with the kernel's own headings, so a
 * model reads the same words as on the kernel tier. Nothing else of the
 * definition can travel as text, and the report says so for every field.
 *
 * Variables are `{{name}}`: whatever sits between a pair of double braces,
 * trimmed, is the name, and the caller's `variables` are looked up by it. A
 * placeholder never reaches the output as written. One with no value throws
 * and names each that is missing, because a prompt with a hole in it reads as
 * a complete instruction to the model. This is the only tier that fills
 * variables: on the others the identity text reaches the model as written.
 */
import { buildReport, type DefinitionField, type FieldRule } from "./fields.ts";
import type { AgentDefinition, Compiled, PromptBundle } from "./types.ts";
import { identitySections } from "./compile-browser.ts";

export type VariableValue = string | number | boolean | null | undefined;

export interface PromptOptions {
  /** Values for the `{{name}}` variables, keyed by the name as written between the braces. */
  variables?: Readonly<Record<string, VariableValue>> | undefined;
  /**
   * Lines describing the skills the consumer may look up, added under
   * `## Available skills`. Skill bodies themselves are never rendered.
   */
  skillDescriptions?: readonly string[] | undefined;
}

/** Thrown when a `{{placeholder}}` has no value. `names` lists each one once. */
export class MissingVariablesError extends Error {
  readonly names: string[];
  constructor(names: string[]) {
    super(`The prompt has placeholders without a value: ${names.map((name) => `{{${name}}}`).join(", ")}`);
    this.name = "MissingVariablesError";
    this.names = names;
  }
}

/** A pair of double braces and whatever sits between them. */
const PLACEHOLDER = /\{\{([\s\S]*?)\}\}/g;

/** Every `{{placeholder}}` the definition's identity text holds, each once, in order of first use. */
export function promptVariables(def: AgentDefinition): string[] {
  const names: string[] = [];
  for (const section of identitySections(def)) {
    for (const match of section.text.matchAll(PLACEHOLDER)) {
      const name = match[1]!.trim();
      if (!names.includes(name)) names.push(name);
    }
  }
  return names;
}

function fill(text: string, variables: Readonly<Record<string, VariableValue>>, missing: Set<string>): string {
  return text.replace(PLACEHOLDER, (_whole, inner: string) => {
    const name = inner.trim();
    if (
      Object.prototype.hasOwnProperty.call(variables, name) && variables[name] !== undefined && variables[name] !== null
    ) {
      return String(variables[name]);
    }
    missing.add(name);
    return "";
  });
}

/**
 * Compile a definition into prompt text.
 *
 * A definition is assumed valid: call `parseAgentDefinition` on untrusted
 * input first. Throws {@link MissingVariablesError} when a placeholder has no
 * value.
 */
export function compilePrompt(def: AgentDefinition, options: PromptOptions = {}): Compiled<PromptBundle> {
  const variables = options.variables ?? {};
  const overrides: Partial<Record<DefinitionField, FieldRule>> = {};
  const notes: string[] = [];

  const missing = new Set<string>();
  const sections: PromptBundle["sections"] = [];
  const parts: string[] = [];
  for (const section of identitySections(def)) {
    const text = fill(section.text, variables, missing);
    if (text.trim().length === 0) continue;
    parts.push(section.heading ? `${section.heading}\n${text}` : text);
    sections.push({ heading: section.heading, field: section.field });
  }
  if (missing.size) throw new MissingVariablesError([...missing]);
  if (parts.length === 0) {
    notes.push("The definition has no identity text; the prompt is empty.");
  }

  const descriptions = options.skillDescriptions ?? [];
  if (descriptions.length) {
    parts.push(`## Available skills\n${descriptions.join("\n")}`);
    overrides["skills.enabled"] = {
      verdict: "approximated",
      reason: "Only the skill descriptions the caller passed are in the text; skill bodies are never rendered.",
    };
  }

  return {
    bundle: { prompt: parts.join("\n\n"), sections },
    report: buildReport("prompt", overrides, notes),
  };
}
