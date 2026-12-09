/**
 * control-plane/compile-kernel — the definition as the turn engine receives it.
 *
 * The bundle is the kernel's own hydrated profile, built by the same rules
 * `resolveAgentProfile` applies when it reads the tables itself:
 *
 *   - tools:          only enabled grants reach the model
 *   - skills:         the global active skills, then the attached ones whose
 *                     gate admits this turn, first occurrence of a slug wins
 *   - sub-agents:     attached agents that are exposed as tools
 *   - external tools: attached, active registry rows
 *   - persona:        empty falls back to the consumer's default
 *
 * `compile_kernel_test.ts` pins that equality against the kernel's own
 * function over the same rows, so the two cannot drift apart silently.
 *
 * The report describes the bundle. Seven fields a kernel deployment honours
 * are read from the agent tables — by routing, by the approval gate, by the
 * agent that lists this one as a sub-agent — and not from this bundle; the
 * table marks them approximated and says why (`fields.ts`).
 *
 * Nothing the engine will not receive leaves in silence. A tool the registry
 * holds incomplete, an attached agent that is not exposed as a tool, a skill
 * row that cannot be matched to its grant, a grant that no row in this
 * deployment holds, an empty persona: each is counted in the report, on the
 * field it belongs to.
 */
import { isActiveWhen } from "./active-when.ts";
import { buildReport, type DefinitionField, type FieldRule } from "./fields.ts";
import type {
  AgentDefinition,
  Compiled,
  KernelAgentProfile,
  KernelLlmAccount,
  KernelResolution,
  SkillGrant,
  SkillSummary,
  SubAgentGrant,
  ToolScope,
} from "./types.ts";
import { KERNEL_MAX_TOOL_STEPS } from "./types.ts";
import { cloneJson } from "./validate.ts";

/** What a grant without a scope means: the database default, the least a tool can hold. */
export const DEFAULT_TOOL_SCOPE: ToolScope = "self";

function approximated(reason: string): FieldRule {
  return { verdict: "approximated", reason };
}

function has(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** The grant that matches an attached-skill row: by id where the row has one, else by slug. */
export function findSkillGrant(def: AgentDefinition, row: { skillId: string | null; skill: SkillSummary }): SkillGrant | undefined {
  if (row.skillId) {
    const byId = def.spec.skills.find((g) => g.ref.id === row.skillId);
    if (byId) return byId;
  }
  return def.spec.skills.find((g) => g.ref.slug != null && g.ref.slug === row.skill.slug);
}

/**
 * Compile a definition into the kernel's hydrated profile for one turn.
 *
 * A definition is assumed valid: call `parseAgentDefinition` on untrusted
 * input first. This function never throws on a valid definition.
 */
export function compileKernel(def: AgentDefinition, res: KernelResolution): Compiled<KernelAgentProfile> {
  const meta = def.metadata;
  const spec = def.spec;
  const notes: string[] = [];
  const overrides: Partial<Record<DefinitionField, FieldRule>> = {};
  // Two things can degrade one field in a compile (an attached agent that is
  // not exposed, and a granted one that is not attached). Both are said.
  const approx = (field: DefinitionField, reason: string): void => {
    const earlier = overrides[field];
    overrides[field] = approximated(earlier ? `${earlier.reason} ${reason}` : reason);
  };

  // ── tools: enabled grants only ──
  const tools: KernelAgentProfile["tools"] = [];
  let disabledTools = 0;
  for (const grant of spec.tools) {
    if (!grant.enabled) {
      disabledTools++;
      continue;
    }
    const tool: KernelAgentProfile["tools"][number] = {
      tool_name: grant.ref,
      enabled: true,
      scope: grant.scope ?? DEFAULT_TOOL_SCOPE,
    };
    // A stored row always carries the gate column (null when there is no
    // gate); a hand-built profile may carry no key at all. The bundle says
    // what the definition says: null stays null, absent stays absent.
    if (grant.activeWhen !== undefined) tool.active_when = grant.activeWhen;
    tools.push(tool);
  }

  // ── skills: global first, then attached and admitted by their gate ──
  const candidates: SkillSummary[] = [...res.skills.global];
  let gatedSkills = 0;
  let disabledSkills = 0;
  let unmatchedSkills = 0;
  // A grant that names a skill by id alone cannot be found from a row that
  // carries no id (the kernel's skill read selects none).
  const grantsByIdOnly = spec.skills.some((g) => g.ref.id != null && g.ref.slug == null);
  for (const attached of res.skills.attached) {
    // The store returns enabled, active rows. A grant in the definition is
    // the source of truth for `enabled` and for the gate whenever it matches.
    const grant = findSkillGrant(def, attached);
    if (grant && !grant.enabled) {
      disabledSkills++;
      continue;
    }
    if (!grant && grantsByIdOnly && attached.skillId === null) unmatchedSkills++;
    if (!isActiveWhen(grant ? grant.activeWhen ?? null : attached.activeWhen, res.turn)) {
      gatedSkills++;
      continue;
    }
    candidates.push(attached.skill);
  }
  const seenSlugs = new Set<string>();
  const skills = candidates.filter((skill) =>
    seenSlugs.has(skill.slug) ? false : (seenSlugs.add(skill.slug), true)
  );

  // ── sub-agents: attached and exposed as tools ──
  const subagents: KernelAgentProfile["subagents"] = [];
  let withheldSubagents = 0;
  let unexposedSubagents = 0;
  for (const row of res.subagents) {
    const grant: SubAgentGrant | undefined = spec.subAgents.find((g) => g.ref === row.subagentProfileId);
    if (grant && !grant.enabled) {
      withheldSubagents++;
      continue;
    }
    if (row.subagent && row.subagent.exposeAsTool) {
      const sub: KernelAgentProfile["subagents"][number] = {
        subagentProfileId: row.subagentProfileId,
        slug: row.subagent.slug,
        toolLabel: row.subagent.toolLabel,
        toolDescription: row.subagent.toolDescription,
        descriptionOverride: row.descriptionOverride ?? null,
      };
      // The definition's grant decides the budget and the description where
      // it states one; the row's value stands otherwise. A budget key the
      // source did not carry is not added: null stays null, absent stays
      // absent. (The description override is the one key the kernel's type
      // requires, so a reference that omitted it comes back with null.)
      const override = grant?.descriptionOverride !== undefined ? grant.descriptionOverride : row.descriptionOverride;
      if (override !== undefined) sub.descriptionOverride = override;
      const deadlineMs = grant && grant.deadlineMs !== undefined ? grant.deadlineMs : row.deadlineMs;
      if (deadlineMs !== undefined) sub.deadlineMs = deadlineMs;
      const maxSteps = grant && grant.maxSteps !== undefined ? grant.maxSteps : row.maxSteps;
      if (maxSteps !== undefined) sub.maxSteps = maxSteps;
      subagents.push(sub);
    } else {
      unexposedSubagents++;
    }
  }

  // ── external tools: attached, active registry rows ──
  const mcp_servers: KernelAgentProfile["mcp_servers"] = [];
  const http_tools: KernelAgentProfile["http_tools"] = [];
  let inactiveTools = 0;
  let incompleteTools = 0;
  let disabledExternal = 0;
  for (const { tool } of res.externalTools) {
    if (!tool) continue;
    const grant = spec.externalTools.find((g) => g.ref === tool.id);
    if (grant && !grant.enabled) {
      disabledExternal++;
      continue;
    }
    if (!tool.is_active) {
      inactiveTools++;
      continue;
    }
    if (tool.tool_type === "mcp_server" && tool.endpoint_url) {
      mcp_servers.push({
        id: tool.id,
        slug: tool.slug,
        endpoint_url: tool.endpoint_url,
        auth_mode: tool.auth_mode,
        auth_secret_name: tool.auth_secret_name,
        auth_header_name: tool.auth_header_name,
        timeout_ms: tool.timeout_ms,
        tool_allowlist: tool.tool_allowlist,
        read_only: tool.read_only,
        is_active: tool.is_active,
      });
    } else if (tool.tool_type === "http_request" && tool.url_template && tool.method) {
      http_tools.push({
        id: tool.id,
        slug: tool.slug,
        description: tool.description,
        method: tool.method,
        url_template: tool.url_template,
        headers_template: tool.headers_template,
        body_template: tool.body_template,
        auth_mode: tool.auth_mode,
        auth_secret_name: tool.auth_secret_name,
        auth_header_name: tool.auth_header_name,
        timeout_ms: tool.timeout_ms,
        is_active: tool.is_active,
        read_only: tool.read_only === true,
      });
    } else {
      incompleteTools++;
    }
  }

  // ── what the definition grants and this deployment holds no row for ──
  // Such a grant is not passed, exactly as an account the deployment does not
  // have resolves to none; it is reported in the same way.
  let danglingSkills = 0;
  // A grant by id alone cannot be checked against rows that carry no id: the
  // kernel's skill read selects none. Whether that skill is attached cannot be
  // told from here when the rows could be the same skills under other names —
  // and it is still not passed, so it is still said.
  let untellableSkills = 0;
  for (const grant of spec.skills) {
    if (!grant.enabled) continue;
    const held =
      (grant.ref.id != null && res.skills.attached.some((row) => row.skillId === grant.ref.id)) ||
      (grant.ref.slug != null &&
        (res.skills.global.some((skill) => skill.slug === grant.ref.slug) ||
          res.skills.attached.some((row) => row.skill.slug === grant.ref.slug)));
    if (held) continue;
    danglingSkills++;
    if (grant.ref.slug == null) untellableSkills++;
  }
  const danglingSubagents = spec.subAgents.filter((g) => g.enabled && !res.subagents.some((row) => row.subagentProfileId === g.ref)).length;
  const danglingExternal = spec.externalTools.filter((g) => g.enabled && !res.externalTools.some(({ tool }) => tool !== null && tool.id === g.ref)).length;

  // ── persona: empty falls back to the consumer's default ──
  const personaEmpty = !spec.identity.persona;

  // ── model accounts: an id that names no account resolves to none ──
  const account = (id: string | null): KernelLlmAccount | null =>
    id && has(res.accounts, id) ? res.accounts[id]! : null;
  const missing = (id: string | null, field: DefinitionField, what: string): void => {
    if (id === null || has(res.accounts, id)) return;
    approx(field, `No model account ${id} is active in this deployment for the ${what}; the bundle carries none and the engine uses its default route.`);
  };
  missing(spec.model.account, "model.account", "model account");
  missing(spec.model.fallbackAccount, "model.fallbackAccount", "fallback account");
  missing(spec.model.visionAccount, "model.visionAccount", "vision account");

  // ── the bundle: the stored row first (columns this contract does not model
  // pass through), then everything the definition owns ──
  const row: Record<string, unknown> = res.row ?? {};
  const bundle: Record<string, unknown> = {
    ...row,
    ...meta.annotations,
    id: meta.id ?? (typeof row.id === "string" ? row.id : ""),
    name: meta.name,
    slug: meta.slug,
    persona: spec.identity.persona || res.fallbackPersona,
    objectives: spec.identity.objectives,
    guardrails: spec.identity.guardrails,
    static_context: spec.identity.businessContext,
    system_prompt_template: spec.prompt.template,
    context_config: cloneJson(spec.prompt.contextConfig),
    llm_account_id: spec.model.account,
    model: spec.model.model,
    passthrough_mode: spec.behavior.passthroughMode,
    show_tool_calls: spec.behavior.showToolCalls,
    channels: [...spec.channels],
    org_id: meta.orgId,
    expose_as_tool: spec.behavior.exposeAsTool,
    tool_label: spec.behavior.toolLabel,
    tool_description: spec.behavior.toolDescription,
    vision_llm_account_id: spec.model.visionAccount,
    daily_turn_limit: spec.model.limits.dailyTurns,
    daily_token_limit: spec.model.limits.dailyTokens,
    fallback_llm_account_id: spec.model.fallbackAccount,
    llm_account: account(spec.model.account),
    vision_llm_account: account(spec.model.visionAccount),
    fallback_llm_account: account(spec.model.fallbackAccount),
    tools,
    skills,
    subagents,
    mcp_servers,
    http_tools,
  };
  // Six agent-table columns the kernel's type does not name. They are in the
  // bundle where the stored row had them, or where the definition says
  // something other than the default; a definition that was never stored and
  // says nothing about them adds no key.
  const passThrough = (key: string, value: unknown, isDefault: boolean): void => {
    if (has(row, key) || !isDefault) bundle[key] = value;
  };
  passThrough("avatar", spec.behavior.avatar, spec.behavior.avatar === null);
  passThrough("is_active", meta.isActive, meta.isActive === true);
  passThrough("sort_order", spec.behavior.sortOrder, spec.behavior.sortOrder === 100);
  passThrough("created_at", meta.createdAt ?? row.created_at ?? null, meta.createdAt === null);
  passThrough("consumer", meta.consumer, meta.consumer === "crm");
  passThrough("tenant", meta.tenant, meta.tenant === null);
  // Loop settings (bundle 0020): the definition's `loop` is the column's own
  // shape, key for key, so a stored row compiles to itself.
  const loop = spec.loop;
  if (has(row, "loop_config") || Object.keys(loop).length > 0) bundle.loop_config = cloneJson(loop);
  if (loop.toolCalling === "text") {
    approx(
      "loop.toolCalling",
      "This runtime has one tool-calling mode, native function calling; the agent asks for the text protocol of frontbase's browser loop. The engine used native calling and logged the substitution.",
    );
  }
  if (typeof loop.maxToolSteps === "number" && loop.maxToolSteps > KERNEL_MAX_TOOL_STEPS) {
    approx(
      "loop.maxToolSteps",
      `asks for ${loop.maxToolSteps} tool steps; this runtime's limit is ${KERNEL_MAX_TOOL_STEPS}, and the engine uses ${KERNEL_MAX_TOOL_STEPS}. Lower it to ${KERNEL_MAX_TOOL_STEPS} or less.`,
    );
  }

  if (personaEmpty) {
    approx("identity.persona", "The definition's persona is empty, so the engine answers with the consumer's default persona.");
  }
  if (disabledTools) notes.push(`${disabledTools} disabled tool grant(s) were not passed.`);
  if (disabledSkills) notes.push(`${disabledSkills} attached skill(s) are disabled in the definition and were not passed.`);
  if (unmatchedSkills) {
    approx(
      "skills.enabled",
      `${unmatchedSkills} attached skill(s) could not be matched to a grant: the rows carry no skill id and the definition's grants name skills by id. The definition's enabled flags were not applied to them; give the rows their skill ids to apply them.`,
    );
    approx(
      "skills[].activeWhen",
      `${unmatchedSkills} attached skill(s) were gated by the row's own gate, not the definition's: the two could not be matched. Give the rows their skill ids to apply the definition's gates.`,
    );
  }
  if (danglingSkills) {
    approx(
      "skills.enabled",
      `${danglingSkills} granted skill(s) match no skill this deployment holds for the agent and were not passed. Attach the skill, or remove the grant.${
        untellableSkills > 0
          ? ` ${untellableSkills} of them ${untellableSkills === 1 ? "is" : "are"} named by id alone, and the rows carry no skill id, so whether ${
            untellableSkills === 1 ? "it is" : "they are"
          } attached could not be checked; give the rows their skill ids to check.`
          : ""
      }`,
    );
  }
  if (gatedSkills) notes.push(`${gatedSkills} attached skill(s) are gated out for this turn.`);
  if (withheldSubagents) notes.push(`${withheldSubagents} sub-agent attachment(s) are disabled in the definition and were not passed.`);
  if (unexposedSubagents) {
    approx(
      "subAgents",
      `${unexposedSubagents} attached agent(s) are not exposed as tools (or their profile could not be read), so the engine cannot call them. Turn on "expose as a tool" on that agent to make the attachment effective.`,
    );
  }
  if (danglingSubagents) {
    approx(
      "subAgents",
      `${danglingSubagents} granted agent(s) are not attached in this deployment — no row holds the attachment — and were not passed. Attach the agent, or remove the grant.`,
    );
  }
  if (disabledExternal) notes.push(`${disabledExternal} external tool attachment(s) are disabled in the definition and were not passed.`);
  if (inactiveTools) notes.push(`${inactiveTools} attached external tool(s) are inactive in the registry and were not passed.`);
  if (incompleteTools) {
    approx(
      "externalTools",
      `${incompleteTools} attached external tool(s) are incomplete in the registry — no endpoint, no URL template or method, or a type the engine does not know — and were not passed. Complete the tool's registry entry to attach it.`,
    );
  }
  if (danglingExternal) {
    approx(
      "externalTools",
      `${danglingExternal} granted external tool(s) are not attached in this deployment — no row holds the attachment — and were not passed. Attach the tool, or remove the grant.`,
    );
  }

  return { bundle: bundle as unknown as KernelAgentProfile, report: buildReport("kernel", overrides, notes) };
}
