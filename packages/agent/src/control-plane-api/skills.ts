/**
 * control-plane-api/skills — a grant that names a skill by its slug alone.
 *
 * The junction table stores a skill's id. A definition may name a skill by
 * slug instead: a slug is a portable reference, and a consumer knows its own
 * skills by name, not by the id another database gave them. So before there
 * are rows to write, the slug has to become an id — and only the store knows
 * which id that is. This is that one step, shared by every store.
 *
 * A slug no skill has is refused before anything is written, by the grant it
 * is in.
 */
import type { AgentDefinition } from "../control-plane/types.ts";
import { cloneJson } from "../control-plane/validate.ts";

/**
 * A grant names a skill by a slug the store knows no skill for. The router
 * answers it as 422 `invalid`, with {@link message} as the sentence.
 */
export class UnknownSkillError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnknownSkillError";
  }
}

/** The slugs the definition names a skill by, when it names no id. Empty when every grant names an id. */
export function slugsToResolve(definition: AgentDefinition): string[] {
  const slugs = new Set<string>();
  for (const grant of definition.spec.skills) {
    if (!grant.ref.id && grant.ref.slug) slugs.add(grant.ref.slug);
  }
  return [...slugs];
}

/**
 * The same definition with every slug-only grant carrying the id `ids` gives
 * its slug. The definition passed in is not changed. Throws
 * {@link UnknownSkillError} for a slug `ids` does not have.
 */
export function withSkillIds(definition: AgentDefinition, ids: ReadonlyMap<string, string>): AgentDefinition {
  const bySlug = slugsToResolve(definition);
  if (bySlug.length === 0) return definition;
  const missing = bySlug.filter((slug) => !ids.has(slug));
  if (missing.length > 0) {
    const where = definition.spec.skills
      .map((grant, i) => (!grant.ref.id && missing.includes(grant.ref.slug ?? "") ? `spec.skills[${i}]` : null))
      .filter((at): at is string => at !== null);
    throw new UnknownSkillError(
      `${where.join(", ")} names ${missing.length === 1 ? "a skill" : `${missing.length} skills`} by ${missing.length === 1 ? "a slug" : "slugs"} no skill has (${missing.map((s) => `"${s}"`).join(", ")}). Attach ${missing.length === 1 ? "it" : "them"} by id, or create ${missing.length === 1 ? "the skill" : "the skills"} first.`,
    );
  }
  const skills = definition.spec.skills.map((grant) => {
    if (grant.ref.id) return grant;
    const id = ids.get(grant.ref.slug ?? "");
    return id ? { ...grant, ref: { id, slug: grant.ref.slug } } : grant;
  });
  return { ...definition, spec: { ...definition.spec, skills: cloneJson(skills) } };
}
