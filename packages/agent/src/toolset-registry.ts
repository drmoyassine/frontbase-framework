// Toolset extension registry.
//
// The agent's toolset is assembled in buildToolset() (agent-profile.ts) by
// iterating TOOLSET_CONTRIBUTORS. Each contributor returns a slice of AI SDK
// tools (and, optionally, a cleanup hook). This lets a feature add tools to
// every agent by registering a contributor from its own module — WITHOUT
// editing buildToolset()'s body, which is the file 6+ features would otherwise
// collide on.
//
// No runtime cycle: this module imports only TYPES from agent-profile.ts
// (erased at compile time). agent-profile.ts imports this module's runtime
// exports (the array + register function) one-directionally.

import type { ToolCtx } from "./kernel/tool-context.ts";
import type { AgentProfile, ToolFailureInfo } from "./agent-profile.ts";

/** Everything a contributor needs to decide which tools to contribute. */
export interface ToolsetContributorContext {
  ctx: ToolCtx;
  profile: AgentProfile;
  subjectContactId: number | null;
  onFailure?: (info: ToolFailureInfo) => void;
}

/** A contributor's result: a record of AI SDK tools + an optional cleanup. */
export interface ToolsetContribution {
  tools: Record<string, unknown>;
  /**
   * Invoked once after the agent run completes (success, abort, or error) so
   * the contributor can release resources (e.g. close MCP clients). Omit for
   * stateless contributors (the default CRM tools contributor omits it).
   */
  cleanup?: () => Promise<void> | void;
}

export interface ToolsetContributor {
  /** Stable id; used for debug/logging and to dedupe accidental re-registration. */
  id: string;
  contribute(
    context: ToolsetContributorContext,
  ): Promise<ToolsetContribution> | ToolsetContribution;
}

/**
 * Ordered list of toolset contributors. buildToolset() composes them in array
 * order, then appends the always-on escalate_to_tech tool last.
 *
 * Registration order matters only when two contributors emit the same tool key
 * (later wins). All keys are provider-safe (no colons — OpenAI/Gemini reject
 * them): crm tools keep bare names, external tools are ext_<slug>_<tool> /
 * ext_http_<slug>, sub-agents are sub_<slug>.
 */
export const TOOLSET_CONTRIBUTORS: ToolsetContributor[] = [];

const REGISTERED_IDS = new Set<string>();

/** Register a toolset contributor. Idempotent on `id` (safe to re-import). */
export function registerToolsetContributor(contributor: ToolsetContributor): void {
  if (REGISTERED_IDS.has(contributor.id)) return;
  REGISTERED_IDS.add(contributor.id);
  TOOLSET_CONTRIBUTORS.push(contributor);
}

/**
 * Defense-in-depth against hallucination on failed tool calls. The bare error
 * string the AI SDK hands the model (e.g. "search_programs: canceling statement
 * due to statement timeout") carries no instruction, so a weak model can be
 * tempted to invent the CRM specifics (fees, intakes, statuses…) the failed
 * call was meant to retrieve. This wraps the error so the instruction arrives
 * right at the tool-result the model generates from. The original error is
 * still logged verbatim via onFailure; only the model-facing value is wrapped.
 *
 * Lives here (not agent-profile.ts) so EVERY contributor — the default CRM
 * tools contributor, external MCP tools, anything future — wraps errors with
 * the identical hardcoded string without importing agent-profile.ts (which
 * would be a value cycle: agent-profile imports this registry's runtime).
 */
export function withErrorGuard(toolName: string, error: string): string {
  return `[The tool ${toolName} did not complete successfully (${error}). Do NOT fabricate its output. Tell the user the information could not be retrieved and offer to retry.]`;
}
