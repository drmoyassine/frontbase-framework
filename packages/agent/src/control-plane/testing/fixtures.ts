/**
 * Fixtures for the control-plane tests: one agent's rows as the kernel's
 * store returns them, with every column the agent table has. Synthetic (no
 * real prompt text); shaped after a production agent with the most of
 * everything — tools, gated skills, sub-agents, external tools.
 *
 * Test support only: not part of the contract, not exported by index.ts.
 */
import type { TurnStore } from "../../backends/turn-store.ts";
import type { StoreRows } from "../adapters/store-rows.ts";

const T = "2026-10-01T00:00:00+00:00";

export const ACCOUNT_ID = "11111111-1111-4111-8111-111111111111";
export const VISION_ID = "33333333-3333-4333-8333-333333333333";
export const FALLBACK_ID = "44444444-4444-4444-8444-444444444444";
export const PROFILE_ID = "22222222-2222-4222-8222-222222222222";
export const RESEARCH_ID = "55555555-5555-4555-8555-555555555555";
export const HELPER_ID = "66666666-6666-4666-8666-666666666666";
export const MCP_ID = "77777777-7777-4777-8777-777777777777";
export const HTTP_ID = "88888888-8888-4888-8888-888888888888";
export const DEAD_ID = "99999999-9999-4999-8999-999999999999";

export const ACCOUNT = {
  id: ACCOUNT_ID,
  name: "zai",
  kind: "openai_compatible",
  endpoint_url: "https://api.example.test/v4",
  api_key_secret_name: "ZAI_API_KEY",
  extra_headers: { "X-Tenant": "demo" },
  default_model: "glm-4.6",
  is_active: true,
  created_at: T,
  updated_at: T,
  supports_vision: false,
  api_shape: "chat_completions",
  reasoning_effort: null,
  max_output_tokens: 8192,
};

export const VISION_ACCOUNT = { ...ACCOUNT, id: VISION_ID, name: "vision", supports_vision: true, default_model: "gemini-3.6-flash", max_output_tokens: null };
export const FALLBACK_ACCOUNT = { ...ACCOUNT, id: FALLBACK_ID, name: "fallback", default_model: "gpt-5.6" };

/** The agent row as PostgREST returns it from `selectProfileRow`: every column, three embeds, its tool rows. */
export const PROFILE_ROW: Record<string, unknown> = {
  id: PROFILE_ID,
  name: "Counselor",
  slug: "counselor",
  avatar: null,
  persona: "You are a counseling agent.",
  llm_account_id: ACCOUNT_ID,
  model: null,
  passthrough_mode: false,
  channels: ["whatsapp", "api"],
  org_id: 7,
  is_active: true,
  sort_order: 20,
  // The agent's own loop settings (bundle 0020): a step cap tighter than the runtime's.
  loop_config: { maxToolSteps: 12 },
  created_at: "2026-09-01T00:00:00+00:00",
  updated_at: "2026-12-01T00:00:00+00:00",
  show_tool_calls: true,
  system_prompt_template: null,
  context_config: {
    use_raw_template: false,
    blocks: [
      { id: "caller", type: "caller", enabled: true, fields: ["full_name", "contact_type"] },
      { id: "viewing", type: "viewing", enabled: true, detail_fields: ["contact.lead_status"] },
      { id: "policy", type: "custom", enabled: true, title: "Escalation Policy", content: "Escalate anything about visas." },
    ],
  },
  objectives: "1. QUALITY-CHECK the delegation payload first.",
  guardrails: "1. TIER 1 FIRST: the programs and institutions tables before ANY web tool.",
  static_context: "",
  expose_as_tool: true,
  tool_label: null,
  tool_description: "The counselor.",
  vision_llm_account_id: null,
  daily_turn_limit: null,
  daily_token_limit: null,
  fallback_llm_account_id: FALLBACK_ID,
  consumer: "crm",
  tenant: null,
  llm_account: ACCOUNT,
  vision_llm_account: null,
  fallback_llm_account: FALLBACK_ACCOUNT,
  tools: [
    { tool_name: "search_programs", enabled: true, scope: "all", active_when: null },
    { tool_name: "send_email", enabled: true, scope: "owned", active_when: { channels: ["whatsapp"] } },
    { tool_name: "create_contact", enabled: false, scope: "self", active_when: null },
  ],
};

/** A minimal agent: nothing attached, an empty persona (the kernel's fallback case). */
export const BARE_ROW: Record<string, unknown> = {
  id: HELPER_ID,
  name: "Helper",
  slug: "hidden-helper",
  avatar: null,
  persona: "",
  llm_account_id: null,
  model: "google/gemini-3.6-flash",
  passthrough_mode: false,
  channels: ["app_chat"],
  org_id: null,
  is_active: false,
  sort_order: 100,
  created_at: T,
  updated_at: T,
  show_tool_calls: true,
  system_prompt_template: "{{ profile.persona }} Be brief.",
  context_config: null,
  objectives: "",
  guardrails: "",
  static_context: "",
  expose_as_tool: false,
  tool_label: null,
  tool_description: null,
  vision_llm_account_id: VISION_ID,
  daily_turn_limit: 40,
  daily_token_limit: 100000,
  fallback_llm_account_id: null,
  consumer: "crm",
  tenant: null,
  llm_account: null,
  vision_llm_account: VISION_ACCOUNT,
  fallback_llm_account: null,
  tools: [],
};

/** Every store read for the full agent, by the method that returns each. */
export const FULL_ROWS: StoreRows = {
  profile: PROFILE_ROW,
  globalSkills: [
    { name: "Escalation Policy", slug: "escalation-policy", description: "When and how to escalate." },
  ],
  skills: [
    { active_when: null, skill: { name: "Counseling Playbook", slug: "counseling-playbook", description: "How to counsel." } },
    { active_when: { routes: ["/contacts"] }, skill: { name: "Contact Notes", slug: "contact-notes", description: "Notes on the viewed contact." } },
    { active_when: null, skill: { name: "Escalation Policy (copy)", slug: "escalation-policy", description: "A duplicate of the global skill." } },
  ],
  subagents: [
    {
      subagent_profile_id: RESEARCH_ID,
      description_override: null,
      deadline_ms: 120000,
      max_steps: 15,
      subagent: { slug: "counselor-research", tool_label: null, tool_description: "Research librarian.", expose_as_tool: true },
    },
    {
      subagent_profile_id: HELPER_ID,
      description_override: "Kept for later.",
      deadline_ms: null,
      max_steps: null,
      subagent: { slug: "hidden-helper", tool_label: null, tool_description: null, expose_as_tool: false },
    },
  ],
  externalTools: [
    {
      tool: {
        id: MCP_ID,
        slug: "memory-server",
        tool_type: "mcp_server",
        is_active: true,
        endpoint_url: "https://mcp.example.test/mcp",
        tool_allowlist: null,
        read_only: true,
        description: null,
        method: null,
        url_template: null,
        headers_template: null,
        body_template: null,
        auth_mode: "bearer_secret",
        auth_secret_name: "MEMORY_KEY",
        auth_header_name: null,
        timeout_ms: 20000,
      },
    },
    {
      tool: {
        id: HTTP_ID,
        slug: "post-lead",
        tool_type: "http_request",
        is_active: true,
        endpoint_url: null,
        tool_allowlist: [],
        read_only: false,
        description: "POST a lead onward.",
        method: "POST",
        url_template: "https://hooks.example.test/leads",
        headers_template: null,
        body_template: "{\"name\":\"{{name}}\"}",
        auth_mode: "none",
        auth_secret_name: null,
        auth_header_name: null,
        timeout_ms: null,
      },
    },
    {
      tool: {
        id: DEAD_ID,
        slug: "retired-server",
        tool_type: "mcp_server",
        is_active: false,
        endpoint_url: "https://old.example.test/mcp",
        tool_allowlist: ["one_tool"],
        read_only: false,
        description: null,
        method: null,
        url_template: null,
        headers_template: null,
        body_template: null,
        auth_mode: "none",
        auth_secret_name: null,
        auth_header_name: null,
        timeout_ms: 5000,
      },
    },
  ],
};

/** Every store read for the minimal agent. */
export const BARE_ROWS: StoreRows = { profile: BARE_ROW, globalSkills: [], skills: [], subagents: [], externalTools: [] };

/** A TurnStore that answers the profile reads from `rows` and nothing else. */
export function stubStore(rows: StoreRows): TurnStore {
  const store = {
    // The marker `toTurnStore` looks for to treat an object as a store.
    insertInteraction: () => {
      throw new Error("not used by profile resolution");
    },
    rpcResolveProfileId: () => ({ data: null, error: null }),
    selectProfileRow: () => (rows.profile ? { data: rows.profile, error: null } : { data: null, error: null }),
    selectGlobalSkills: () => ({ data: rows.globalSkills, error: null }),
    selectProfileSkills: () => ({ data: rows.skills, error: null }),
    selectProfileSubagents: () => ({ data: rows.subagents, error: null }),
    selectProfileExternalTools: () => ({ data: rows.externalTools, error: null }),
  };
  return store as unknown as TurnStore;
}

export const FALLBACK_PERSONA = "You are Aster, a helpful study-guidance assistant.";
