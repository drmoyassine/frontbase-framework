import type { GenerationParams, LoopSettings } from "./types.ts";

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

export function loopPolicyError(loop: LoopSettings): string {
  if (loop.mode !== undefined && !["direct", "tools", "smart"].includes(loop.mode)) return "Choose Direct, Tool loop or Smart.";
  if (loop.writePolicy !== undefined && !["review", "deny"].includes(loop.writePolicy)) return "Choose review or read only.";
  if (loop.skillMode !== undefined && !["always", "relevant", "off"].includes(loop.skillMode)) return "Choose how to include skills.";
  if (loop.skillPosition !== undefined && !["before", "after"].includes(loop.skillPosition)) return "Choose where to include skills.";
  if (loop.readRetries !== undefined && (!Number.isSafeInteger(loop.readRetries) || loop.readRetries < 0 || loop.readRetries > 2))
    return "Choose zero, one or two extra attempts for reads.";
  return "";
}

type Grant = { name: string; write?: boolean };
export function workspaceGrants<T extends Grant>(loop: LoopSettings | undefined, names: readonly string[], tools: readonly T[]): T[] {
  if (loop?.mode === "direct") return [];
  return tools.filter(entry => names.includes(entry.name) && (loop?.writePolicy !== "deny" || entry.write === false));
}

type Skill = { id: string; name: string; description: string };
const terms = (value: string) => new Set(value.toLowerCase().match(/[a-z0-9]{3,}/g)?.filter(word =>
  !["the", "for", "and", "that", "how", "can", "are", "what", "this", "from", "with", "you"].includes(word)));

/** A local, deterministic fallback when a semantic index is unavailable. */
export function relevantEntries<T extends { name: string; description: string }>(query: string, entries: T[]): T[] {
  const words = terms(query);
  return entries.map(entry => {
    const tokens = terms(entry.name + " " + entry.description);
    let score = 0;
    for (const token of words) if (tokens.has(token)) score++;
    return { entry, score };
  }).filter(row => row.score > 0).sort((a,b) => b.score - a.score).slice(0,3).map(row => row.entry);
}

export function workspaceInstructions(
  system: string, loop: LoopSettings | undefined, query: string, skills: Skill[],
): string {
  const selected = loop?.skillMode === "off" ? [] : loop?.skillMode === "relevant" ? relevantEntries(query, skills) : skills;
  if (!selected.length) return system;
  const guidance = "Workspace skill instructions:\n" + selected.map(skill =>
    skill.name + ": " + skill.description).join("\n").slice(0, 6000);
  return loop?.skillPosition === "before" ? guidance + "\n" + system : system + "\n" + guidance;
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
    try { return await run(); }
    catch (error) {
      signal.throwIfAborted();
      const status = (error as {status?: number} | null)?.status;
      if (attempt >= retries || !status || ![502,503,504].includes(status)) throw error;
    }
  }
}
