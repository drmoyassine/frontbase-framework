/**
 * control-plane/adapters/store-rows — the rows the kernel's store returns
 * for one agent, as a definition and as what the kernel compiler needs.
 *
 * The kernel reads an agent through named reads on its `TurnStore` port
 * (`selectProfileRow`, `selectGlobalSkills`, `selectProfileSkills`,
 * `selectProfileSubagents`, `selectProfileExternalTools`). A host that has
 * those rows — the control-plane API, a test with a stub store — turns them
 * into a definition and a resolution with the two functions here, and gets
 * the same bundle the kernel's own hydration builds.
 *
 * Two reads return less than the junction tables hold, and the gap is bridged
 * the same way twice:
 *   - the skill read returns a skill's name, slug and description but not
 *     its id, so a definition built from store rows alone references
 *     attached skills by slug. A grant that names a skill by id alone (one
 *     read from a stored revision) cannot be found from such a row; the
 *     compiler then passes the skill as the store has it and says so in the
 *     report. A host that adds `skill_id` to each row closes the gap.
 *   - the tool read carried inside the profile row leaves out
 *     `approval_mode`.
 * A caller that has the junction rows passes `skillRows` / `toolRows` and
 * gets the full thing.
 */
import type {
  ActiveWhen,
  AgentDefinition,
  ExternalToolRecord,
  KernelLlmAccount,
  KernelResolution,
  SkillSummary,
} from "../types.ts";
import { definitionFromRowSnapshot, rowSnapshotFromDefinition, type RowAudience, type RowBinding, type RowSkill, type RowSnapshot, type RowTool } from "./row-snapshot.ts";
import { setKey } from "../validate.ts";

/** The rows of one agent, named by the store read that returns each. */
export interface StoreRows {
  /** `selectProfileRow`: the agent row with its three model-account embeds and its tool rows. */
  profile: Record<string, unknown> | null;
  /** `selectGlobalSkills`: `{name, slug, description}` of every active global skill. */
  globalSkills: Record<string, unknown>[];
  /**
   * `selectProfileSkills`: `{active_when, skill:{name, slug, description}}` of the attached, enabled, active skills.
   * A host that joins the junction may add `skill_id` to each row; the kernel's own read selects none.
   */
  skills: Record<string, unknown>[];
  /** `selectProfileSubagents`: the enabled attachments, each with its `subagent` profile summary. */
  subagents: Record<string, unknown>[];
  /** `selectProfileExternalTools`: `{tool}` of the enabled attachments. */
  externalTools: Record<string, unknown>[];
  /** Audience and binding rows. The kernel's hydration reads neither; the definition carries both. */
  audiences?: readonly RowAudience[];
  bindings?: readonly RowBinding[];
  /** The full tool junction rows, when the caller has them: they carry `approval_mode`. */
  toolRows?: readonly RowTool[];
  /** The full skill junction rows, when the caller has them: they carry the skill id. */
  skillRows?: readonly RowSkill[];
}

/** Keys of the profile row that are embeds or nested rows rather than columns. */
const NESTED_KEYS = ["llm_account", "vision_llm_account", "fallback_llm_account", "tools"];

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
function truthy(value: unknown): boolean {
  return value === true || value === 1;
}
function nullableText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}
function nullableCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : null;
}

/** The tool rows the profile row carries. They hold no `approval_mode`. */
function embeddedTools(profile: Record<string, unknown>): RowTool[] {
  const raw = profile.tools;
  if (!Array.isArray(raw)) return [];
  const out: RowTool[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    const scope = row.scope === "owned" || row.scope === "territory" || row.scope === "all" ? row.scope : "self";
    out.push({
      tool_name: text(row.tool_name),
      enabled: truthy(row.enabled),
      scope,
      active_when: (row.active_when as ActiveWhen | null | undefined) ?? null,
      approval_mode: null,
    });
  }
  return out;
}

/** The attached skills by slug, as the store's skill read returns them. */
function attachedBySlug(rows: StoreRows): { slug: string; activeWhen: ActiveWhen | null }[] {
  const out: { slug: string; activeWhen: ActiveWhen | null }[] = [];
  for (const r of rows.skills) {
    const slug = (r.skill as { slug?: unknown } | null | undefined)?.slug;
    if (typeof slug === "string") out.push({ slug, activeWhen: (r.active_when as ActiveWhen | null | undefined) ?? null });
  }
  return out;
}

/** The snapshot of the rows: what the revision trigger stores for this agent. */
export function storeRowSnapshot(rows: StoreRows): RowSnapshot {
  const profile: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rows.profile ?? {})) {
    if (!NESTED_KEYS.includes(key) && key !== "updated_at") profile[key] = value;
  }
  const external_tools: RowSnapshot["external_tools"] = [];
  for (const r of rows.externalTools) {
    const id = (r.tool as { id?: unknown } | null | undefined)?.id;
    if (typeof id === "string") external_tools.push({ tool_id: id, enabled: true });
  }
  return {
    profile,
    tools: rows.toolRows ? [...rows.toolRows] : embeddedTools(rows.profile ?? {}),
    skills: rows.skillRows ? [...rows.skillRows] : [],
    subagents: rows.subagents.map((r) => ({
      subagent_profile_id: text(r.subagent_profile_id),
      // The store's read returns enabled rows only and does not select the
      // column; an absent `enabled` therefore means enabled.
      enabled: r.enabled === undefined ? true : truthy(r.enabled),
      description_override: nullableText(r.description_override),
      deadline_ms: nullableCount(r.deadline_ms),
      max_steps: nullableCount(r.max_steps),
    })),
    external_tools,
    audiences: rows.audiences ? [...rows.audiences] : [],
    bindings: rows.bindings ? [...rows.bindings] : [],
  };
}

/**
 * The definition these rows make. The rows are assumed to be what the store
 * returned; this never throws.
 */
export function definitionFromStoreRows(
  rows: StoreRows,
  init: { consumer?: string | undefined; tenant?: string | null | undefined } = {},
): AgentDefinition {
  const def = definitionFromRowSnapshot(storeRowSnapshot(rows));
  if (!rows.skillRows) {
    def.spec.skills = attachedBySlug(rows).map((s) => ({ ref: { id: null, slug: s.slug }, enabled: true, activeWhen: s.activeWhen }));
  }
  if (init.consumer !== undefined && !def.metadata.consumer) def.metadata.consumer = init.consumer;
  if (init.tenant !== undefined && def.metadata.tenant === null) def.metadata.tenant = init.tenant;
  return def;
}

/**
 * The definition a kernel compile reads, with its tools and skills in the
 * order the kernel's own reads return them.
 *
 * `definition` is the stored one: it carries what the reads leave out —
 * audiences, bindings, and each tool's approval mode. Only the two lists the
 * kernel reads itself are taken from `rows`, and only their order and
 * membership: a turn is offered its tools in the order its read returns
 * them, and a skill is attached when that read returns it. Found on the
 * consumer's live rows on 2026-12-09: every agent's stored snapshot orders
 * its tools by name, so a compile from the snapshot alone would have offered
 * the same tools in a different order from the turn that runs on the tables.
 */
export function definitionInStoreOrder(definition: AgentDefinition, rows: StoreRows): AgentDefinition {
  const read = definitionFromStoreRows(rows);
  const stored = new Map(definition.spec.tools.map((grant) => [grant.ref, grant]));
  return {
    ...definition,
    spec: {
      ...definition.spec,
      tools: read.spec.tools.map((grant) => {
        const approvalMode = grant.approvalMode ?? stored.get(grant.ref)?.approvalMode ?? null;
        return approvalMode === null ? grant : { ...grant, approvalMode };
      }),
      skills: read.spec.skills,
    },
  };
}

function summary(value: unknown): SkillSummary | null {
  if (typeof value !== "object" || value === null) return null;
  const r = value as Record<string, unknown>;
  const slug = text(r.slug);
  if (!slug) return null;
  return { name: text(r.name), slug, description: nullableText(r.description) };
}

/**
 * What the kernel compiler needs to resolve the definition on one turn: the
 * model accounts, skills, sub-agents and external tools the rows embed, the
 * stored row itself, and the turn.
 */
export function resolutionFromStoreRows(
  rows: StoreRows,
  turn: { channel?: string | null; entityType?: string | null; route?: string | null },
  opts: { fallbackPersona: string },
): KernelResolution {
  const profile = rows.profile ?? {};
  const accounts: Record<string, KernelLlmAccount> = {};
  for (const key of ["llm_account", "vision_llm_account", "fallback_llm_account"]) {
    const acct = profile[key];
    if (typeof acct === "object" && acct !== null) {
      const account = acct as KernelLlmAccount;
      // The id comes from data: set without an ordinary assignment (see `setKey`).
      if (account.id) setKey(accounts, account.id, account);
    }
  }
  const attached: KernelResolution["skills"]["attached"] = [];
  for (const r of rows.skills) {
    const skill = summary(r.skill);
    if (!skill) continue;
    // The store's read selects no skill id. A host that joins the junction
    // adds `skill_id` to each row, and a grant that names the skill by id
    // can then be found and applied.
    const skillId = typeof r.skill_id === "string" && r.skill_id ? r.skill_id : null;
    attached.push({ skillId, skill, activeWhen: (r.active_when as ActiveWhen | null | undefined) ?? null });
  }
  return {
    turn: { channel: turn.channel ?? null, entityType: turn.entityType ?? null, route: turn.route ?? null },
    fallbackPersona: opts.fallbackPersona,
    accounts,
    skills: {
      global: rows.globalSkills.map(summary).filter((s): s is SkillSummary => s !== null),
      attached,
    },
    subagents: rows.subagents.map((r) => {
      const sub = r.subagent;
      const s = (typeof sub === "object" && sub !== null ? sub : null) as Record<string, unknown> | null;
      return {
        subagentProfileId: text(r.subagent_profile_id),
        descriptionOverride: nullableText(r.description_override),
        deadlineMs: nullableCount(r.deadline_ms),
        maxSteps: nullableCount(r.max_steps),
        subagent: s
          ? {
            slug: text(s.slug),
            toolLabel: nullableText(s.tool_label),
            toolDescription: nullableText(s.tool_description),
            exposeAsTool: truthy(s.expose_as_tool),
          }
          : null,
      };
    }),
    externalTools: rows.externalTools.map((r) => ({ tool: (r.tool as ExternalToolRecord | null | undefined) ?? null })),
    ...(rows.profile === null || rows.profile === undefined ? {} : { row: rows.profile }),
  };
}

/**
 * Store rows for a definition: what a host hands to a stub store. Model
 * accounts are not included — a definition references them, it does not
 * carry them — so the profile row carries the three ids and no embeds.
 *
 * Skills reach a store through two reads. The kernel's own skill read returns
 * each attached skill by slug, so every grant has to name a slug. The
 * junction rows carry the id, and are included when every grant names one;
 * where some do and some do not, the store would be given two reads that
 * disagree, so that is refused. A grant by slug alone reaches the store
 * attached and enabled, which is what the store's read returns.
 */
export function storeRowsFromDefinition(def: AgentDefinition, globalSkills: readonly SkillSummary[] = []): StoreRows {
  const skills = def.spec.skills;
  const byId = skills.filter((g) => g.ref.id).length;
  const idAlone = skills.filter((g) => !g.ref.slug).length;
  if (idAlone > 0) {
    throw new Error(
      `storeRowsFromDefinition: ${idAlone} skill grant(s) name a skill by id alone. The kernel's skill read returns a skill by slug, so a store needs the slug as well as the id.`,
    );
  }
  if (byId > 0 && byId < skills.length) {
    throw new Error(
      "storeRowsFromDefinition: the definition names some skills by id and others by slug alone. A store is given the junction rows or the kernel's skill read for a skill, not one of each: give every grant an id, or none.",
    );
  }
  const snapshot = byId === skills.length
    ? rowSnapshotFromDefinition(def)
    : rowSnapshotFromDefinition({ ...def, spec: { ...def.spec, skills: [] } });
  return {
    profile: snapshot.profile,
    globalSkills: globalSkills.map((s) => ({ name: s.name, slug: s.slug, description: s.description })),
    skills: skills.map((g) => ({
      active_when: g.activeWhen ?? null,
      skill: { name: g.ref.slug ?? "", slug: g.ref.slug ?? "", description: null },
    })),
    subagents: snapshot.subagents.map((row) => ({ ...row })),
    externalTools: snapshot.external_tools.map((row) => ({ tool: { id: row.tool_id } })),
    audiences: snapshot.audiences,
    bindings: snapshot.bindings,
    toolRows: snapshot.tools,
    ...(skills.length > 0 && byId === skills.length ? { skillRows: snapshot.skills } : {}),
  };
}
