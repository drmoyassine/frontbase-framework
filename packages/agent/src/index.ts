export {
  type CallerAuthInput,
  type CallerAuthVerdict,
  configureBranding,
  configureBuiltinTools,
  configureCallerAuth,
  configureEntityProviders,
  configureFieldLabels,
  type ConsumerBranding,
  type EntityContextProvider,
  getAlwaysOnToolNames,
  getBranding,
  getBuiltinToolMap,
  getCallerAuth,
  getEntityProvider,
  getFieldLabels,
  getToolMeta,
  getWriteClassifiedToolNames,
} from "./kernel/consumer-config.ts";

export {
  configureApprovalGate,
  configureAutoCrud,
  getApprovalGatePrepare,
  getAutoCrudRegistration,
  getAutoCrudWriteToolNames,
  invalidateAutoCrudConfig,
  registerAutoCrudWriteTools,
} from "./kernel/consumer-config.ts";

// ── Deployment settings ─────────────────────────────────────────────────────
// The kernel's one place for a host setting (DEC-012): the environment the
// host has — Deno's, then Node's — or a store the host hands over when it has
// none of its own.
export {
  configureEnv,
  type EnvStore,
  envGet,
  envSet,
} from "./kernel/env.ts";

export {
  type ApprovalGateCall,
  type ApprovalGateDecision,
  type ApprovalGateSignal,
  type ApprovalGateTurnCtx,
  decideApprovalGate,
  type NeedsCard,
  type PrepareNeedsCard,
} from "./approval-gate.ts";

export type {
  CrmTool,
  SessionContext,
  ToolCtx,
} from "./kernel/tool-context.ts";

// ── Typed lane identity (0.4.8) ─────────────────────────────────────────────
// ONE rule for "is this thread key interactive" (uuid agent_threads row) vs
// headless ('task-N' runner keys, channel pseudo keys). Consumed via
// ToolCtx.lane / PromptContext.lane; exported so app surfaces reuse the same
// predicate instead of re-deriving thread-key shapes.
export {
  isInteractiveThreadKey,
  laneFromThreadKey,
  type Lane,
  UUID_KEY_RE,
} from "./kernel/lane.ts";

export {
  type McpToolMeta,
  resolveToolScope,
  type ToolAction,
  type ToolScope,
} from "./kernel/tool-meta.ts";

// ── Profile + prompt assembly ───────────────────────────────────────────────
export {
  type ActiveContext,
  type ActiveWhen,
  type AgentProfile,
  getFallbackProfile,
  type PromptContext,
  resolveAgentProfile,
  resolveSystemPrompt,
} from "./agent-profile.ts";

// ── Turn pipeline ───────────────────────────────────────────────────────────
export {
  AGENT_TURN_CORS_HEADERS,
  type AgentTurnHttpOptions,
  handleAgentTurnRequest,
} from "./agent-turn-http.ts";
export {
  describeStreamError,
  runAgentTurn,
  type RunAgentTurnDeps,
} from "./run-agent-turn.ts";
export { registerToolsetContributor } from "./toolset-registry.ts";

// ── External tool transports ────────────────────────────────────────────────
export {
  createMcpClient,
  type McpCallResult,
  type McpToolDescriptor,
} from "./mcp-client.ts";
