/**
 * TASK-200 / DEC-085 — the shared agent turn pipeline.
 *
 * Extracted VERBATIM from agent-runtime/index.ts (the request-plumbing head —
 * CORS, bearer auth, body schema, approval/regenerate detection — stayed
 * behind): profile resolve → access context → toolset → system prompt → model
 * call → persistence → UI-message-stream response. App chat and the headless
 * channel executor (agent-channel-inbound, DEC-085) call this same function,
 * so prompts, tools, guardrails and persistence cannot drift between surfaces.
 */
import { ContextBudgetError, fitChatContext } from './control-plane/context-budget.ts';
import type { SupabaseClient } from "@supabase/supabase-js";
// DEC-101 stage 1: every DB site on the turn path rides the TurnStore port.
// The verbatim Supabase default wraps deps.admin/userClient — byte-identical
// chains, identical authority split — while a host may instead inject its own
// store (e.g. the libsql twin).
import { supabaseTurnStore, type TouchedThreadRow, type TurnStore } from "./backends/supabase/turn-store.ts";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  type ToolSet,
  type UIMessage,
} from "ai";
import {
  getLovableAiGatewayRunId,
  getLovableAiGatewayResponseHeaders,
  withLovableAiGatewayRunIdHeader,
} from "./agent-model.ts";
import {
  buildModel,
  buildModelFromAccount,
  resolveVisionAccount,
  resolveFallbackAccount,
  buildToolset,
  resolveAgentProfile,
  resolveSystemPrompt,
  modelSupportsVision,
  asksForTextToolCalling,
  maxToolStepsFor,
  turnBudgetMsFor,
  type AgentProfile,
  type BuiltModel,
  type PromptContext,
} from "./agent-profile.ts";
import type { ToolCtx, SessionContext } from "./kernel/tool-context.ts";
import { isInteractiveThreadKey, laneFromThreadKey, UUID_KEY_RE, type Lane } from "./kernel/lane.ts";
import {
  demoteKeptChipsWithUnknownTools,
  getHistory,
  saveMessage,
  trimHistoryForReplay,
} from "./message-store.ts";
import { writeFailure, redact, resolveFailure, type WriteFailureInput } from "./failure-store.ts";
import { attachStreamWatchdog, enforceTurnBudget } from "./turn-budget.ts";
import { composeWithFallback, type UiStreamPart, withFallbackRepeatCaution } from "./fallback-stream.ts";
import {
  approvalMatchKey,
  approvalsFromSideChannel,
  mergeApprovalResponses,
  persistApprovalResponses,
  type ApprovalResponse,
} from "./approval-continuation.ts";
import {
  decideApprovalGate,
  type ApprovalGateTurnCtx,
  type NeedsCard,
} from "./approval-gate.ts";
import {
  getApprovalGatePrepare,
  getBuiltinToolMap,
  getEntityProvider,
  getWriteClassifiedToolNames,
} from "./kernel/consumer-config.ts";
import { generateThreadTitle, truncateByCodePoints } from "./thread-title.ts";
import { fireAndForget } from "./fire-and-forget.ts";
import { createSessionRenewer } from "./mint-user-token.ts";
import { getBranding } from "./kernel/consumer-config.ts";

/**
 * Opaque SDK errors (plain objects, not Error instances) must still land
 * READABLE in failure rows — the literal "stream error" placeholder hid the
 * actual reason for rows #150/#151 (2026-08-31). Never throws.
 *
 * AI_APICallError objects carry `requestBodyValues` (the FULL prompt, tens of
 * KB) ahead of `statusCode`/`responseBody` in property order, so a plain
 * stringify + 600-char cap recorded the prompt and amputated the status code —
 * every ZAI failure row from the 2026-10-19 outage (#748/#754/#755) was
 * undiagnosable. Verbose/credential-bearing keys are replaced by a marker
 * before serialization; prompts never belong in failure rows anyway.
 */
const VERBOSE_ERROR_KEYS = new Set(["requestBodyValues", "requestHeaders", "headers"]);

/**
 * agent_threads.id is uuid — a thread key is storable ONLY when it matches
 * (kernel/lane.ts exports the same shape as the lane rule's building block).
 * Headless keys ("task-<task id>", "shadow-wa-<conversation id>") and the
 * composite fallback ("<profile id>:<contact id>:active") never do, so their
 * turns skip the agent_threads block entirely (they could only ever produce a
 * 400 PATCH, a 400 POST and a doomed title call). 0.4.8: the inline regex died
 * in favor of isInteractiveThreadKey — ONE uuid-key rule for storability AND
 * the typed lane.
 */

function stripVerboseErrorFields(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripVerboseErrorFields(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = VERBOSE_ERROR_KEYS.has(key) ? "[omitted]" : stripVerboseErrorFields(val, depth + 1);
  }
  return out;
}

export function describeStreamError(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    const s = JSON.stringify(stripVerboseErrorFields(err));
    return s && s !== "{}" && s !== "[]" ? `stream error: ${s.slice(0, 600)}` : "stream error (empty payload)";
  } catch {
    return "stream error (unserializable payload)";
  }
}

/**
 * TASK-204 hardening (sticky approvals): the (toolName, input) identity an
 * approval decision matches on. The model re-issues an approved call with a
 * NEW toolCallId, so the match can never use the id — only this key.
 *
 * K1 (2026-11-09): the implementation moved to approval-continuation.ts so the
 * side-channel join and the gate share ONE definition, and it now canonicalizes
 * input key order (the re-issued call's JSON key order is free to differ from
 * the approved chip's). Re-exported here for back-compat with existing
 * imports.
 */
export { approvalMatchKey } from "./approval-continuation.ts";

/**
 * TASK-204 hardening (sticky approvals): approval decisions allowed to
 * auto-approve a re-issued call are ONLY the ones in THIS turn's input — the
 * messages after the last genuine user message. Persisted approval-responded
 * chips survive trimHistoryForReplay and convertToModelMessages re-emits them
 * as tool-approval-response parts on EVERY later turn, so scanning the full
 * replayed history made one approval re-executable inline forever (a later
 * turn proposing the same (tool, input) ran with no new card). On a normal
 * send the current user message IS the last message, so the scan is empty and
 * every write re-asks; on an approval continuation it is exactly the chips the
 * user just answered. Map value is the decision (true = approved). Pure.
 */
export function collectCurrentTurnApprovals(
  messages: Array<{ role: string; content: unknown }>,
): Map<string, boolean> {
  const approvals = new Map<string, boolean>();
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || m.role === "user") break;
    const parts = Array.isArray(m.content) ? m.content as Array<Record<string, unknown>> : [];
    for (const c of parts) {
      if (c && c.type === "tool-approval-response") {
        approvals.set(approvalMatchKey(String(c.toolName ?? ""), c.input), c.approved === true);
      }
    }
  }
  return approvals;
}

/** Loose UI-message shape (mirrors the request schema's parsed message type). */
interface TurnUiMessage {
  id?: string;
  role: string;
  content?: unknown;
  parts?: Array<Record<string, any>>;
  createdAt?: string | Date;
}

export interface RunAgentTurnDeps {
  req: Request;
  /**
   * DEC-101 stage 1: EITHER both Supabase clients (admin + userClient — the
   * pre-fold shape, byte-identical behavior) OR a pre-built turnStore. Both
   * missing is a misconfiguration (500, fail-loud at the fn top). When only
   * admin is present the consumer toolset is disabled — tools stay
   * Supabase-stack-bound in stage 1 (ToolCtx.admin is a SupabaseClient).
   */
  admin?: SupabaseClient;
  /**
   * Caller-scoped client. App chat: forwards the caller's JWT. DEC-085
   * headless: forwards a minted contact token (contact has auth_user_id) or
   * the bare anon key (no auth user — RLS evaluated as anon).
   */
  userClient?: SupabaseClient;
  /**
   * Pre-built turn-path data port. Overrides the Supabase default built from
   * admin/userClient (which then need not be provided at all).
   */
  turnStore?: TurnStore;
  /** Optional device-hosted inference. These dependencies are supplied by the host, never by the request body. */
  workspaceInference?: { transform?: import('ai').StreamTextTransform<ToolSet>; budget?: Parameters<typeof fitChatContext>[1]; memory?: import('./workspace-turn.ts').WorkspaceMemory; allowToolsForStep?: (finalPass: boolean) => boolean; sampling?: {stopSequences?:string[]; temperature?:number; topP?:number; maxOutputTokens?:number}; execution: 'browser' | 'server'; vision?: boolean; profile: AgentProfile; model: BuiltModel; tools: ToolSet; systemPrompt: string };
  /**
   * Client for history replay reads. App chat: userClient (RLS as caller).
   * DEC-085 headless no-auth case: admin — a thread-scoped infrastructure
   * read of the contact's OWN channel thread (same rows app chat reads).
   */
  historyReadClient?: SupabaseClient;
  /**
   * The caller's Supabase JWT — app chat: the request Bearer. DEC-085
   * headless: minted contact token, or the anon key for the no-auth case
   * (tools then query at anon authority; RLS stays the gate).
   */
  token: string;
  authUserId: string;
  contactId: number;
  contactRow: {
    auth_user_id?: string | null;
    full_name?: string | null;
    email?: string | null;
    contact_type?: string | null;
    [key: string]: unknown;
  };
  callerAccess: Record<string, unknown>;
  isInternalAdmin: boolean;
  agentContactId: number | null;
  channel: string;
  threadId?: string;
  profileId?: string | null;
  /** Parsed ContextSchema payload (index.ts owns the zod parsing). */
  context: any;
  messages: TurnUiMessage[];
  approvalResponses: ApprovalResponse[];
  isApprovalTurn: boolean;
  isRegenerateTurn: boolean;
  dryRun: boolean;
  lovableApiKey: string;
  corsHeaders: Record<string, string>;
  jsonResp: (status: number, payload: unknown) => Response;
  /**
   * DEC-085 headless: the ingestion fn already persisted the user row as the
   * webhook idempotency anchor (metadata.external_message_id) — skip this
   * function's own user-row persist so the turn doesn't duplicate it.
   */
  skipUserPersist?: boolean;
  /**
   * Pairs with skipUserPersist: history-replay row ids to exclude (the
   * executor's pre-persisted idempotency anchor). App chat omits it — its user
   * row is persisted after the history read, so replay can't see it.
   */
  excludeHistoryIds?: number[];
  /**
   * Client-supplied message id (the AI SDK transport's messageId — parsed by
   * agent-turn-http but historically not forwarded). When present it is the
   * exact retry key for the user-row double-submit guard below; when absent
   * the content heuristic still applies.
   */
  clientMessageId?: string | null;
  /**
   * 0.4.1 refresh-token session renewal (agent-turn-http forwards all three).
   * The project URL + anon key arm the PRIMARY renewal lane — the anon-key
   * `grant_type=refresh_token` grant, which works on projects where the
   * GoTrue admin mint lane (turnStore.mintUserToken, now the fallback) 401s
   * because legacy API keys are disabled. Both absent = mint-fallback-only,
   * the pre-0.4.1 behavior.
   */
  supabaseUrl?: string;
  anonKey?: string;
  /**
   * The caller's current session refresh token (the app-chat request body's
   * refresh_token). GoTrue rotates refresh tokens on use — the renewer tracks
   * the latest internally. Absent on headless channels, which have no caller
   * session to renew from.
   */
  refreshToken?: string;
}

export async function runAgentTurn(deps: RunAgentTurnDeps): Promise<Response> {
  const {
    req,
    token,
    authUserId,
    callerAccess,
    isInternalAdmin,
    agentContactId,
    channel,
    context,
    messages: uiMessages,
    approvalResponses,
    isApprovalTurn,
    isRegenerateTurn,
    dryRun,
    clientMessageId,
    lovableApiKey: LOVABLE_API_KEY,
    corsHeaders,
    jsonResp,
  } = deps;
  const isBrowserInference = deps.workspaceInference?.execution === 'browser';
  const contact_id = deps.contactId;
  const contactRow = deps.contactRow;
  const thread_id = deps.threadId;
  const profile_id = deps.profileId;

  // ---- DEC-101 stage 1: the turn-path data port ----
  // Either the host's store or the verbatim Supabase default; both missing is
  // a misconfiguration, answered before ANY work.
  if (!deps.turnStore && (!deps.admin || !deps.userClient)) {
    return jsonResp(500, {
      error: "runAgentTurn misconfigured: provide deps.turnStore or both deps.admin and deps.userClient",
    });
  }
  const turnStore = deps.turnStore ??
    supabaseTurnStore({
      admin: deps.admin!,
      userClient: deps.userClient,
      historyReadClient: deps.historyReadClient,
    });
  const supabaseAdmin = deps.admin; // narrowed below; tools stay Supabase-bound (stage 1)

  // ---- Resolve the agent profile for this audience/channel ----
  // viewing (TASK-002): what the caller is looking at — entity type + page path
  // from the request context. Gates agent_profile_tools/skills.active_when.
  // TASK-003: entityId/entityOrgId ride along so link_document resolves the
  // viewed entity's scope (the activeWhen gate itself still reads type + route).
  const viewing = {
    entityType: context?.entity_type ?? null,
    route: context?.path ?? null,
    entityId: context?.entity_id ?? null,
    entityOrgId: context?.entity_org_id ?? null,
  };
  const profile = deps.workspaceInference?.profile ?? await resolveAgentProfile(turnStore, {
    authUserId,
    contactId: contact_id,
    channel,
    profileId: profile_id ?? null,
    viewing,
  });

  // ---- TASK-202 (AC-01): per-contact turn budget, before ANY model work ----
  // Null limits (the default) short-circuit here with zero DB cost, so internal
  // profiles are unaffected. Blocked turns answer 429 with a friendly message
  // the chat error banner renders; nothing is persisted for a blocked turn.
  const budgetBlock = await enforceTurnBudget(turnStore, profile, contact_id);
  if (budgetBlock) {
    return jsonResp(budgetBlock.status, { error: budgetBlock.error });
  }

  // ---- Tool scope resolution (internal mechanic, not prompt-visible) ----
  const isViewingContact =
    context?.entity_type === "contact" &&
    typeof context.entity_id === "number" &&
    context.entity_id !== contact_id;
  const subjectContactId = isViewingContact ? context!.entity_id as number : contact_id;

  // ---- Fetch viewing entity fields based on block config ----
  // S4: WHICH table backs an entity type is consumer config (registered via
  // configureEntityProviders at pack load); the prefix-filter + select-by-id
  // mechanics here are kernel.
  let viewingFields: Record<string, unknown> = {};
  const viewingBlock = profile.context_config?.blocks?.find(
    (b: { type: string; enabled: boolean; detail_fields?: string[] }) => b.type === "viewing" && b.enabled && (b.detail_fields?.length ?? 0) > 0,
  );
  if (viewingBlock && context?.entity_type && context.entity_id !== undefined && context.entity_type !== "page") {
    const eId = context.entity_id;
    const allFields = (viewingBlock as { detail_fields: string[] }).detail_fields;
    // Filter to fields matching the current entity type, strip the entity prefix
    const entityFields = allFields
      .filter((f: string) => f.startsWith(`${context.entity_type}.`) || !f.includes("."))
      .map((f: string) => f.includes(".") ? f.split(".").slice(1).join(".") : f);
    const table = getEntityProvider(context.entity_type)?.table;
    if (table && typeof eId === "number" && entityFields.length > 0) {
      try {
        const cols = entityFields.map((f: string) => (f === "Status" ? '"Status"' : f)).join(", ");
        if (turnStore.selectEntityFields) {
          const { data: entityRow } = await turnStore.selectEntityFields(table, cols, eId);
          if (entityRow) viewingFields = entityRow as unknown as Record<string, unknown>;
        }
      } catch (err) {
        console.error("viewing entity fields fetch error", err);
      }
    }
  }

  // ---- Build entity summary (fallback when no detail_fields configured) ----
  // S4: per-entity summary BODIES are pack providers (prompt-affecting strings,
  // snapshot-gated via the kernel+pack composition); "page" and the generic
  // entity_label fallbacks are domain-free and stay kernel. Unregistered types
  // take the generic fallback exactly as before.
  let entitySummary: string | undefined;
  if (context?.entity_type && context.entity_id !== undefined) {
    const eId = context.entity_id;
    try {
      if (context.entity_type === "page") {
        entitySummary = `Currently browsing: ${context.entity_label || "Dashboard"}.`;
      } else {
        const provider = getEntityProvider(context.entity_type);
        if (provider?.summarize && supabaseAdmin) {
          const summarized = await provider.summarize(
            supabaseAdmin,
            eId as number | string,
            { entity_label: context.entity_label },
          );
          if (summarized !== undefined) entitySummary = summarized;
        } else if (context.entity_label) {
          entitySummary = `Viewing ${context.entity_type}: ${context.entity_label} (ID: ${eId}).`;
        }
      }
    } catch (err) {
      console.error("entity context load error", err);
    }
  } else if (context?.entity_label) {
    entitySummary = `Currently browsing: ${context.entity_label}.`;
  }

  // ---- Extract the latest user message from the frontend-provided history ----
  const lastUserMessage = [...uiMessages].reverse().find((m) => m.role === "user");
  if (!lastUserMessage) {
    return jsonResp(400, { error: "No user message found in the request" });
  }

  const lastText =
    (lastUserMessage.parts?.find((p) => p.type === "text") as { text?: string } | undefined)
      ?.text ||
    (typeof lastUserMessage.content === "string" ? lastUserMessage.content : "");

  const fileAttachments =
    lastUserMessage.parts
      ?.filter((p) => p.type === "file")
      .map((p) => ({
        name: (p as { filename?: string }).filename || "attachment",
        url: (p as { url?: string }).url || "",
        type: (p as { mediaType?: string }).mediaType || "application/octet-stream",
        // Staging front-door (bug-1 fix): parts marked staged carry the
        // private-bucket path + chat_attachments id; the turn persists them to
        // interactions.attachments and strips non-image staged parts from the
        // model input below (the openai converter rejects document URL parts).
        ...((p as { staged?: boolean }).staged ? { staged: true } : {}),
        ...((p as { storage_path?: string }).storage_path
          ? { storage_path: (p as { storage_path?: string }).storage_path }
          : {}),
        ...((p as { attachment_id?: string }).attachment_id
          ? { attachment_id: (p as { attachment_id?: string }).attachment_id }
          : {}),
      })) ?? [];

  const userMessageThreadId = thread_id ?? `${profile.id}:${contact_id}:active`;

  const historyBlock = profile.context_config?.blocks?.find(
    (b: { type: string; enabled: boolean; max_messages?: number; token_budget?: number }) =>
      b.type === "history",
  );

  const historyEnabled = historyBlock ? historyBlock.enabled : true;
  let serverHistory: Record<string, unknown>[] = [];

  // TASK-211: on regenerate, the assistant rows after the last user row (the
  // answer being replaced) are deleted by the FIRST checkpoint persist below —
  // NOT up front. Deleting before the replacement existed meant a regenerate
  // whose model failed pre-content (no fallback armed, nothing persisted — see
  // persistAssistantTurn's empty-unfinished skip) lost the prior reply for
  // good; deferring keeps it until the new answer is actually being written.
  let regenerateCleanupAfterId: number | null = null;
  if (isRegenerateTurn) {
    try {
      const { data: lastUserRow } = await turnStore.selectLastUserRow(userMessageThreadId);
      if (lastUserRow) regenerateCleanupAfterId = (lastUserRow as { id: number }).id;
    } catch (err) {
      console.error("regenerate cleanup error", err);
    }
  }

  if (deps.workspaceInference) {
    // The browser owns its in-memory transcript. Keep its prefix for KV reuse.
    serverHistory = uiMessages.slice(0, -1) as unknown as Record<string, unknown>[];
  } else if (historyEnabled) {
    serverHistory = await getHistory(turnStore, userMessageThreadId, {
      maxMessages: historyBlock?.max_messages ?? 20,
      tokenBudget: historyBlock?.token_budget ?? 0,
      excludeIds: deps.excludeHistoryIds,
    });
  }

  // TASK-211: also drop the trailing [.., user, assistant] exchange from the
  // in-memory history — the resent user message is re-appended below with its
  // original file parts (stored history persists text-only parts, so relying
  // on the stored row would silently drop attachments from a vision turn).
  if (isRegenerateTurn) {
    while (
      serverHistory.length > 0 &&
      (serverHistory[serverHistory.length - 1] as { role?: string }).role === "assistant"
    ) {
      serverHistory.pop();
    }
    if (
      serverHistory.length > 0 &&
      (serverHistory[serverHistory.length - 1] as { role?: string }).role === "user"
    ) {
      serverHistory.pop();
    }
  }

  // ---- TASK-204 (AC-03): fold approval decisions into the pending chips ----
  // Persist first (future reloads), then merge in-memory (this turn): the
  // history above was fetched BEFORE the persist, so both are needed.
  //
  // K3: snapshot the PRE-merge history — the DB-truth chip states. The
  // in-memory merge below rewrites pending chips to approval-responded for THIS
  // process, so loop detection must count against the pre-merge view or a
  // dead-approval loop (approvals that never reach the gate) would read as
  // zero pending chips and never surface.
  const preApprovalMergeHistory = serverHistory;
  if (approvalResponses.length > 0) {
    // K2: the persist is AWAITED before the continuation executes any tool, so
    // the DB chip flips to approval-responded first (ordering unchanged); its
    // outcome is no longer swallowed — a failed persist leaves the chip
    // approval-requested in the DB (reload re-renders the stale card and the
    // app-side hasApprovedSendChip invariant stays unreachable) and
    // persistApprovalResponses has already written the product_failures row.
    const persistResult = await persistApprovalResponses(turnStore, userMessageThreadId, approvalResponses);
    if (persistResult.error) {
      console.warn(
        "[approval-gate] approval persist did NOT land",
        JSON.stringify({
          thread: userMessageThreadId,
          rows_updated: persistResult.updatedRows,
          error: persistResult.error,
        }),
      );
    }
    serverHistory = mergeApprovalResponses(serverHistory, approvalResponses);
  }

  // ---- TASK-207 (AC-05b): replay-safe history ----
  // Normalize dangling tool parts (aborted turns, unanswered approvals) to
  // output-denied and cap replayed tool payloads so old traffic can't crowd out
  // the current turn.
  //
  // 2026-11-10 (the e3f02327 poison): only the chips THIS continuation is
  // answering may stay approval-responded-no-output (ai@7 executes them
  // straight from the converted feed, so their input must also stay FULL).
  // Every other approved-no-output chip in history is stale — a leftover one
  // either re-executed a send-class tool on an unrelated later turn or threw
  // AI_MissingToolResultsError and bricked the thread (product_failures
  // #934/#935). Normal sends pass an empty set: all stale approvals close.
  let replayHistory = trimHistoryForReplay(serverHistory, {
    keepApprovedIds: isApprovalTurn
      ? new Set(approvalResponses.map((r) => r.approvalId))
      : new Set<string>(),
  });

  const userContent = {
    role: "user",
    content: lastText,
    parts: [{ type: "text", text: lastText }],
    createdAt: new Date().toISOString(),
  };

  // An approval continuation or a regenerate is NOT a new user turn —
  // persisting one would duplicate the user's message and re-run the
  // original prompt.
  let userInteractionId: number | undefined;
  if (!isApprovalTurn && !isRegenerateTurn && !deps.skipUserPersist) {
    // App-chat double-submit guard: a client retry/double-submit re-POSTs the
    // same body and nothing else dedupes it, so the retry inserted a duplicate
    // user row and ran the turn twice. Two tiers:
    // - exact: agent-turn-http forwards the transport's messageId; a stored
    //   user row in this thread already carrying that id IS the same logical
    //   message — skip the insert. A genuine verbatim repeat carries a NEW
    //   messageId, so it inserts normally (the heuristic's false-negative).
    // - heuristic (no messageId plumbed): skip when the fetched history
    //   already carries the same user text. Known limits: a genuine verbatim
    //   repeat also loses its row (the turn itself still runs), attachments
    //   aren't compared (stored history is text-only), and a retry racing the
    //   first request's insert lands before the row exists to see.
    const lastStoredUser = [...serverHistory].reverse().find(
      (m) => (m as { role?: string }).role === "user",
    ) as
      | {
        content?: unknown;
        parts?: Array<Record<string, unknown>>;
        metadata?: { client_message_id?: unknown };
      }
      | undefined;
    const lastStoredUserText =
      (lastStoredUser?.parts?.find((p) => p.type === "text") as { text?: string } | undefined)
        ?.text ||
      (typeof lastStoredUser?.content === "string" ? lastStoredUser.content : "");
    const isDuplicateUserRow = clientMessageId
      ? lastStoredUser?.metadata?.client_message_id === clientMessageId
      : Boolean(lastText && lastStoredUserText === lastText);
    if (isDuplicateUserRow) {
      console.warn("[agent-turn] duplicate user message — skipping user-row insert");
    } else {
      try {
        const saved = await saveMessage(turnStore, {
          entity_type: "contact",
          entity_id: contact_id,
          interaction_type: "agent_chat",
          channel,
          thread_id: userMessageThreadId,
          sender_type: "user",
          sender_id: contactRow.auth_user_id ?? null,
          sender_fullname: contactRow.full_name?.trim() || "User",
          content: userContent,
          metadata: {
            source: "agent-runtime",
            channel,
            profile_id: profile.id,
            page: context?.path,
            ...(clientMessageId ? { client_message_id: clientMessageId } : {}),
          },
          attachments: fileAttachments.length > 0 ? fileAttachments : undefined,
        });
        userInteractionId = saved.id;
      } catch (err) {
        console.error("user message save error", err);
      }
    }
  }

  // ---- Touch agent_threads: update timestamp, bind profile, first title ----
  // threadWasCreated / threadNeedsTitle feed the LLM title gate in
  // persistAssistantTurn (TASK-214): a thread gets ONE LLM title — on the turn
  // that created it, or when the touched row still has none. Later turns and
  // user renames are left alone (the patch guards title IS NULL / profile_id
  // IS NULL, so an existing title or binding is never overwritten).
  //
  // agent_threads.id is uuid: non-uuid thread keys (headless "task-<id>",
  // "shadow-wa-<n>", the composite "<profile>:<contact>:active") can NEVER be
  // stored — skip the whole block instead of burning a 400 PATCH, a 400 POST
  // and a doomed title call per headless turn (nothing ever reads those rows).
  let threadWasCreated = false;
  let threadNeedsTitle = false;
  // The fallback title this turn put on the row — set only when a write that
  // carried it SUCCEEDED (the mint, or the title-IS-NULL patch on an untitled
  // thread). The model title may overwrite exactly that value, and nothing
  // else. When no write carried it (the title patch failed) the row is still
  // untitled and the guard value stays null: a guard of "title = <fallback>"
  // would never match an untitled row, so the thread would stay untitled and
  // every later turn would pay a doomed title call again. The title gate then
  // falls back to a "title IS NULL" guard instead.
  let plantedTitle: string | null = null;
  if (isInteractiveThreadKey(userMessageThreadId)) {
    // The fallback title rides the touch: patch 1 (title IS NULL) plants it on
    // an untitled thread, patch 2 (profile_id IS NULL) binds the serving
    // profile. Cut by code point — a UTF-16 half-surrogate makes the row write
    // fail outright.
    const fallbackTitle = truncateByCodePoints(lastText, 80) || "Conversation";
    // agent_threads.profile_id is a uuid. The fallback profile's id is the
    // literal "fallback": it can never be stored, so a turn served by it is
    // not bound at all (a uuid column rejects the value before any row is
    // matched, which used to fail both patches and record a bind failure on
    // every such turn).
    const bindableProfileId = UUID_KEY_RE.test(profile.id) ? profile.id : null;
    const bindThreadViaPatches = async () => {
      const titlePatch = await turnStore.patchThread(
        userMessageThreadId,
        bindableProfileId ? { title: fallbackTitle, profile_id: bindableProfileId } : { title: fallbackTitle },
        "title",
      );
      if (titlePatch.error) console.error("thread title patch error", titlePatch.error);
      else plantedTitle = fallbackTitle;
      if (!bindableProfileId) return;
      const bindPatch = await turnStore.patchThread(
        userMessageThreadId,
        { profile_id: bindableProfileId },
        "profile_id",
      );
      if (bindPatch.error) {
        // The unbound-thread failure class (browser-created threads sat
        // unbound from the week of 17 November 2026 to the 0.4.5 fix — the
        // existence check answered "new" because its count was requested
        // through the post-mutation select(), where postgrest-js v2 ignores
        // it). Surface in /studygram-check-failures via an existing kernel
        // source; product_failures has no CHECK on kind.
        console.error("thread profile_id bind patch error", bindPatch.error);
        fireAndForget(
          writeFailure(turnStore, {
            source: "agent_model",
            kind: "thread_bind_failed",
            message: `agent_threads.profile_id bind failed: ${bindPatch.error.message}`,
            contactId: contact_id,
            authUserId,
            threadId: userMessageThreadId,
            channel,
            details: {
              profile_id: bindableProfileId,
              patch_error: bindPatch.error.message,
              stage: "per_turn_bind",
            },
          }).catch((e) => console.error("thread bind failure capture error", e)),
        );
      }
    };
    // Any thread this turn did not mint itself — found by the touch, or found
    // again after a lost mint race. It is bound and titled only when its owner
    // is this contact or unknown.
    const bindExistingThread = async (row: TouchedThreadRow | undefined): Promise<void> => {
      // Ownership: a thread that belongs to another contact is not bound or
      // titled by this turn. That is all this check does. The turn itself
      // still runs and still saves its rows under the thread id it was given;
      // nothing here refuses a turn on a thread the caller does not own — that
      // would have to happen before the first row is saved.
      const owner = row?.contact_id;
      if (owner != null && Number(owner) !== Number(contact_id)) {
        console.warn("thread belongs to another contact: no bind, no title", { thread: userMessageThreadId });
        return;
      }
      // The one-LLM-title gate opens when the row has no title yet. The guard
      // the model title carries is chosen at the gate from what this turn
      // managed to plant (see plantedTitle).
      threadNeedsTitle = row?.title == null;
      await bindThreadViaPatches();
    };
    try {
      const { data: touchedRows, error: touchError, count: touchCount } =
        await turnStore.touchThread(userMessageThreadId);

      if (touchError) {
        // Touch failed — log once and skip. NEVER insert on a failed touch:
        // the count is unproven, and a blind INSERT of an existing id 409s.
        console.error("thread touch error — skipping thread mint/bind", touchError);
      } else if (!touchCount) {
        // No row updated → the thread does not exist yet: mint it.
        const { error: insertError } = await turnStore.insertThread({
          id: userMessageThreadId,
          contact_id,
          ...(bindableProfileId ? { profile_id: bindableProfileId } : {}),
          title: fallbackTitle,
          status: "active",
        });
        if (!insertError) {
          // Only a thread this turn really minted counts as created: the
          // title gate below keys on it. The mint carried the fallback title.
          threadWasCreated = true;
          plantedTitle = fallbackTitle;
        } else {
          // INSPECT the insert error. 23505 (unique violation) = lost a race
          // with a concurrent turn that minted the same thread → fall through
          // to the guarded patches (idempotent, bind + first title). Anything
          // else is a real failure — log it, don't paper over it.
          if ((insertError as { code?: string }).code === "23505") {
            // Lost a race with another writer that minted the row first — the
            // browser creates its thread row untitled, just before the first
            // message. From here on it is an existing thread: read it back
            // once and handle it by the same rule as any other.
            const again = await turnStore.touchThread(userMessageThreadId);
            if (again.error || !again.count) {
              // The row cannot be read back: nothing is written to it, and the
              // title is left to a later turn.
              console.error("thread touch error after a lost mint race — skipping bind/title", again.error);
            } else {
              await bindExistingThread(Array.isArray(again.data) ? again.data[0] : undefined);
            }
          } else {
            console.error("thread insert error", insertError);
          }
        }
      } else {
        // Existing thread.
        await bindExistingThread(Array.isArray(touchedRows) ? touchedRows[0] : undefined);
      }
    } catch (err) {
      console.error("thread touch error", err);
    }
  }

  // ---- Build tools in-process (no HTTP hop, no MCP protocol) ----
  // Caller block, built once and shared with the toolset (so sub-agents get the
  // REAL caller via toolCtx.caller, not a stub) and the system prompt below.
  const caller = {
    ...(contactRow as Record<string, unknown>),
    id: authUserId,
    contact_id: contact_id,
    roles: (callerAccess.roles as string[]) ?? context?.user_roles ?? [],
    capabilities: (callerAccess.capabilities as string[]) ?? context?.user_capabilities ?? [],
    scope_kind: (callerAccess.scope_kind as string) ?? context?.user_scope_kind ?? "all",
    scope_dimensions:
      (callerAccess.scope_dimensions as string[]) ?? context?.user_scope_dimensions ?? [],
    territory_country_names: (callerAccess.territory_country_names as string[]) ?? [],
    is_admin: isInternalAdmin,
  // contactRow's identity fields are typed optional (headless paths pass minimal
  // rows) while PromptContext.caller requires them — the spread carries whatever
  // the row actually holds. Assertion only; runtime unchanged.
  } as unknown as PromptContext["caller"];

  // ---- Per-turn session facts (date/time + in-flight background-OCR docs) ----
  // Built ONCE here and carried on BOTH toolCtx (so sub-agents inherit it via
  // invokeSubAgent) and promptContext (so resolveSystemPrompt renders it).
  // Authoritative server clock, formatted in the caller's timezone (LLMs have no
  // inherent sense of "today"); document_processing = scanned PDFs whose text is
  // still being extracted client-side while the user's message is held.
  const tz = context?.timezone;
  let nowLabel: string;
  try {
    nowLabel = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      ...(tz ? { timeZone: tz } : {}),
    }).format(new Date());
  } catch {
    nowLabel = new Date().toUTCString();
  }
  const pendingDocs = context?.document_processing ?? [];
  // DEC-084: the caller's active cross-thread memories — read through the turn
  // store's caller-authority slice (userClient under the Supabase default) so
  // RLS is the authority, newest first, capped at 5. Failure is non-fatal: a
  // memory-table hiccup must never break the turn.
  let memories: { kind: string; content: string }[] = [];
  if (contact_id) {
    try {
      const { data: memRows } = await turnStore.selectActiveMemories(contact_id);
      if (Array.isArray(memRows)) memories = memRows as { kind: string; content: string }[];
    } catch (memErr) {
      console.error("agent_memories read error", memErr);
    }
  }
  // Staging front-door: unfiled attachments in THIS thread (chat_attachments
  // still status='staged'). Read through the store's caller-authority slice
  // (userClient under the Supabase default) so RLS is the authority; the
  // prompt block (formatSessionBlock) tells the model to file them via
  // file_staged_object_as_document once the client record exists. Non-fatal,
  // same rule as memories: a staging-table hiccup must never break the turn.
  let unfiledAttachments: { attachment_id: string; file_name: string }[] = [];
  try {
    if (turnStore.stageChatAttachments && userMessageThreadId) {
      // Chat attachments staged before the thread existed sit under a per-user
      // pending key (the panel can't know the runtime thread id on a brand-new
      // chat) — re-key them to THIS thread first. Owner-RLS narrows the update
      // to the caller's own rows.
      const { data: stagedRows } = await turnStore.stageChatAttachments(
        authUserId,
        userMessageThreadId,
      );
      if (Array.isArray(stagedRows)) {
        unfiledAttachments = (stagedRows as { id: string; file_name: string }[]).map((r) => ({
          attachment_id: r.id,
          file_name: r.file_name,
        }));
      }
    }
  } catch (stagedErr) {
    console.error("chat_attachments read error", stagedErr);
  }

  const session: SessionContext = {
    now: nowLabel,
    ...(tz ? { timezone: tz } : {}),
    ...(pendingDocs.length > 0 ? { document_processing: pendingDocs } : {}),
    ...(memories.length > 0 ? { memories } : {}),
    ...(unfiledAttachments.length > 0 ? { unfiled_attachments: unfiledAttachments } : {}),
  };

  // ---- Typed lane identity (0.4.8, systemic fix #7) ----
  // ONE derivation per turn, from the thread key (kernel/lane.ts): uuid keys
  // are interactive (agent_threads rows — the chat surface, the only place an
  // approval card can exist); pseudo keys ('task-N' runner keys, channel keys,
  // the composite fallback) are headless. Threaded exactly like `session`:
  // set on BOTH toolCtx (tools + sub-agents consume ctx.lane) and promptContext
  // (resolveSystemPrompt renders lane-conditional lines), built once here.
  const lane: Lane = laneFromThreadKey(userMessageThreadId);

  // DEC-101 stage 1 → 2026-11-14 amendment: consumer builtin tools read/write
  // Supabase tables directly, so they stay Supabase-stack-bound. But the
  // EXTERNAL toolset (ext-http, ext-mcp) is backend-independent — it needs
  // only the caller token and the failure hook — and gating it behind an
  // admin client left every twin turn PROMPT-ONLY (live 2026-11-14: the
  // model truthfully reported "no note tool" with the tool attached and
  // write-classified). Non-Supabase backends now build a MINIMAL ctx: admin
  // is absent-at-runtime (typed via cast — the published ToolCtx keeps
  // `admin` required so consumer packs don't recompile; no pack loads on
  // these hosts, and the default builtin contributor iterates an empty map,
  // so nothing can dereference it). Warn ONLY when a consumer pack is
  // actually registered (its tools would be silently missing otherwise).
  const consumerPackLoaded = Object.keys(getBuiltinToolMap()).length > 0;
  const toolCtx: ToolCtx | null = {
    token,
    userId: authUserId,
    email: contactRow?.email ?? undefined,
    channel,
    viewing,
    userOrgId: context?.user_org_id ?? null,
    threadId: userMessageThreadId,
    lane,
    contactId: contact_id,
    profileId: profile.id,
    admin: (supabaseAdmin ?? undefined) as ToolCtx["admin"],
    caller,
    subagentCalls: { count: 0 },
    session,
    // TASK-235: long turns can outlive the caller's ~1h access token — the
    // first PGRST301 tool error renews the caller's session and retries once
    // (DEC-085 pattern). Sub-agents inherit this via ctx spread. 0.4.1: the
    // PRIMARY lane is the caller's refresh token (anon-key grant — the
    // GoTrue admin mint 401s on legacy-key-disabled projects); the store's
    // minter stays the FALLBACK, and is the only lane on headless channels
    // (no refresh token in the request). Renewer is undefined for no-auth
    // turns — unchanged.
    renewSession: createSessionRenewer({
      admin: turnStore.mintUserToken,
      authUserId,
      ...(deps.supabaseUrl && deps.anonKey
        ? { supabaseUrl: deps.supabaseUrl, anonKey: deps.anonKey }
        : {}),
      ...(deps.refreshToken ? { refreshToken: deps.refreshToken } : {}),
    }),
  };
  if (!supabaseAdmin && consumerPackLoaded) {
    console.warn(
      "[agent-turn] no admin client on this turn backend — the registered consumer builtin toolset is disabled (DEC-101 stage 1: builtins are Supabase-stack-bound; external tools remain active)",
    );
  }

  // model/run id are assigned after buildModel below; declared here so the
  // failure-capture closure reads the live values at failure time.
  let activeModelId: string | undefined;
  let activeRunId: string | undefined;
  // 0.4.1 per-turn failure dedup: parallel tool fan-outs re-issuing the same
  // doomed call (and withSessionRenewal's one retry of it) each landed an
  // identical product_failures row. ONE row per (toolName, message, thread)
  // per turn — repeats are suppressed with a running warn line; the first
  // row's details stamps the containment so triage knows later copies of the
  // same failure were folded into it.
  const seenToolFailureKeys = new Set<string>();
  let dedupedToolFailures = 0;
  const onFailure = (info: { toolName: string; args: Record<string, unknown>; error: string }) => {
    const dedupKey = `${info.toolName}\u0000${info.error}\u0000${userMessageThreadId}`;
    if (seenToolFailureKeys.has(dedupKey)) {
      dedupedToolFailures++;
      console.warn(
        `[agent-turn] identical tool failure suppressed this turn (${dedupedToolFailures} folded so far): ${info.toolName}`,
      );
      return;
    }
    seenToolFailureKeys.add(dedupKey);
    fireAndForget(
      writeFailure(turnStore, {
        source: "agent_tool",
        kind: info.toolName,
        message: info.error,
        contactId: contact_id,
        authUserId,
        threadId: userMessageThreadId,
        channel,
        details: {
          args: redact(info.args),
          profile_id: profile.id,
          model: activeModelId,
          run_id: activeRunId,
          url: context?.url ?? null,
          path: context?.path ?? null,
          // 0.4.1: further IDENTICAL (tool, message) failures in THIS turn
          // are deduped into this row — it is the first occurrence.
          turn_failure_dedup: "first_occurrence",
        },
      }).catch((e) => console.error("tool failure capture error", e)),
    );
  };

  // ---- TASK-231: ONE turn deadline, propagated everywhere. A controller (not
  // AbortSignal.timeout) because the signal must reach TOOL execution too:
  // in-flight tool fetches that ignore the abort kept the SDK's teardown alive
  // past the platform kill (live 2026-09-09 13:34 — the 128s checkpoint
  // survived, the 140s abort persist never landed). buildToolset races every
  // tool execute against this signal, so at the deadline tools settle
  // immediately and the graceful path (final persist + note + clean stream
  // end) completes with ~15s of margin before the platform kill.
  // The agent's loop settings (loop_config) can only tighten: a step cap or
  // a turn budget above this runtime's is cut to it (maxToolStepsFor,
  // turnBudgetMsFor). One budget for the whole turn — the deadline below,
  // the checkpoint before it and whatever a fallback model is left with.
  const deviceBudget = isBrowserInference ? profile.loop_config?.turnBudgetMs : undefined;
  const turnBudgetMs = deviceBudget ?? turnBudgetMsFor(profile);
  const maxToolSteps = maxToolStepsFor(profile);
  if (asksForTextToolCalling(profile)) {
    console.warn(
      `[agent-runtime] agent ${profile.id} asks for text tool calling (loop_config.toolCalling); this runtime has native tool calling only, and used that`,
    );
  }
  const turnAbortController = new AbortController();
  // Browser turns inherit caller cancellation and opt into a deadline per profile.
  const turnSignal = deps.workspaceInference ? AbortSignal.any([turnAbortController.signal, req.signal])
    : turnAbortController.signal;
  if (toolCtx) toolCtx.turnAbortSignal = turnSignal;
  let turnDeadlineTimer: ReturnType<typeof setTimeout> | null = isBrowserInference && !deviceBudget ? null : setTimeout(
    () => turnAbortController.abort(new Error("turn deadline reached")),
    turnBudgetMs,
  );
  const disarmTurnDeadline = () => {
    if (turnDeadlineTimer !== null) {
      clearTimeout(turnDeadlineTimer);
      turnDeadlineTimer = null;
    }
  };

  const { tools, cleanup: cleanupToolset } = deps.workspaceInference
    ? { tools: deps.workspaceInference.tools as Record<string, unknown>, cleanup: async () => {} }
    : profile.passthrough_mode || !toolCtx
    ? { tools: {} as Record<string, unknown>, cleanup: async () => {} }
    : await buildToolset(toolCtx, profile, subjectContactId, onFailure);

  // Release toolset-contributor resources (e.g. external MCP clients) when the
  // run ends — on success OR error. Deduped so an error-then-finish path
  // closes once. No-op for the default CRM contributor.
  let toolsetCleanedUp = false;
  const runToolsetCleanup = () => {
    if (toolsetCleanedUp) return;
    toolsetCleanedUp = true;
    fireAndForget(cleanupToolset().catch((e) => console.error("toolset cleanup error", e)));
  };

  // ---- 2026-11-14: the toolset is finally known — close the second gap ----
  // A kept approval-responded-no-output chip whose tool is not in THIS turn's
  // toolset (tool-less profile, or the tool was removed between the card and
  // the decision) cannot execute: the SDK produces no tool-result and the
  // converter throws AI_MissingToolResultsError, burning the whole budget.
  // Demote such chips before the model messages assemble (needs `tools`, so
  // it cannot ride trimHistoryForReplay at the trim site).
  if (isApprovalTurn) {
    replayHistory = demoteKeptChipsWithUnknownTools(replayHistory, new Set(Object.keys(tools)));
  }

  // ---- Build system prompt from context config ----
  const promptContext: PromptContext = {
    caller,
    viewing: {
      entity_type: context?.entity_type,
      entity_id: context?.entity_id,
      entity_label: context?.entity_label ?? context?.label,
      // The viewed entity's org (link_document scoping — consumed by the tool).
      entity_org_id: context?.entity_org_id,
      // TASK-004 advisory pre-check (RLS stays the authority). Rendered by the
      // viewing block ONLY when false, so the model never proposes a filing the
      // caller cannot perform.
      can_write_documents: context?.can_write_documents,
      entity_summary: entitySummary,
      entity_fields: viewingFields,
      filter_summary: context?.filter_summary,
    },
    tools: Object.keys(tools),
    profile: {
      name: profile.name,
      channel,
      persona: profile.persona,
    },
    history: serverHistory.length > 0
      ? { messages: serverHistory, count: serverHistory.length }
      : undefined,
    features: {
      ...(context?.selection ? { selection: context.selection } : {}),
    },
    // Per-turn session facts → resolveSystemPrompt renders the date/doc block in
    // ONE place (works for both block-based + raw-template profiles + sub-agents).
    session,
    // Typed lane identity (0.4.8): same single derivation as toolCtx.lane above.
    lane,
  };

  // resolveSystemPrompt renders the session block (date/time + in-flight docs) from
  // promptContext.session — built once above — for BOTH prompt paths AND sub-agents.
  const systemPrompt = deps.workspaceInference?.systemPrompt ?? await resolveSystemPrompt(profile, promptContext);

  // ---- Dry-run mode: return compiled prompt without LLM call ----
  if (dryRun) {
    return jsonResp(200, {
      systemPrompt,
      promptContext: {
        caller: promptContext.caller,
        viewing: promptContext.viewing,
        tools: promptContext.tools,
        profile: promptContext.profile,
        history: promptContext.history,
        session: promptContext.session,
        lane: promptContext.lane,
      },
    });
  }

  // ---- Build provider from the profile's LLM account ----
  const initialRunId = getLovableAiGatewayRunId(req);
  let { gateway, model, modelId } = deps.workspaceInference?.model ?? buildModel(profile, LOVABLE_API_KEY, initialRunId);

  // Build the current user message parts from the real incoming parts so that
  // image/PDF file parts reach the model (vision). docx/xlsx content was
  // already folded into the text by the client, so only text + file parts here.
  const allParts = (lastUserMessage.parts ?? [])
    .filter((p) => p.type === "text" || p.type === "file");
  const hasFileParts = allParts.some((p) => p.type === "file");

  // Vision guard: if the primary model can't see, try the profile's vision
  // account (falling back to the admin-selected document-parsing VLM) for this
  // turn only. Only when nothing vision-capable resolves do we strip the files.
  let visionSupported = deps.workspaceInference?.vision ?? modelSupportsVision(modelId, profile.llm_account);
  let visionFallbackUsed = false;

  // An approval continuation replays stored history (text-only) — no new file
  // parts — so it never re-routes to vision.
  if (!deps.workspaceInference && hasFileParts && !visionSupported && !isApprovalTurn) {
    const visionAccount = await resolveVisionAccount(turnStore, profile);
    if (visionAccount) {
      const visionModelId = visionAccount.default_model?.trim() || modelId;
      ({ gateway, model, modelId } = buildModelFromAccount(
        visionAccount,
        visionModelId,
        LOVABLE_API_KEY,
        initialRunId,
      ));
      visionSupported = true;
      visionFallbackUsed = true;
      console.log(
        `[agent-runtime] vision turn routed to account "${visionAccount.name}" (${visionModelId})`,
      );
    }
  }

  activeModelId = modelId;
  activeRunId = gateway.getRunId?.();

  // ---- TASK-205 (AC-04): arm a fallback model for pre-content provider failures ----
  // Resolution: profile's fallback account → admin default (app_settings
  // agent_fallback_account_id) → null. Null (the default) keeps the response
  // path byte-identical to today — no composer, no second stream. A turn that
  // carries file parts only accepts a fallback that can also see them, or the
  // swap would silently drop the attachments.
  type ModelSpec = ReturnType<typeof buildModel>;
  const turnStartedAt = Date.now();
  // TASK-228: first-chunk (≈ first visible token) wall time, set by the TTFT
  // pipe at the response exit; null for turns too short to observe a chunk.
  let firstChunkAt: number | null = null;
  // TASK-230 + TASK-231: STEP-LEVEL CHECKPOINTING. The assistant row is
  // upserted after every finished step (and on finish/abort), so a platform
  // kill at ANY moment leaves at most one step unrecorded — the 140s-abort →
  // ~150s-kill race can no longer erase a whole turn (live 2026-09-09: the
  // 12:36 turn died in exactly that window and persisted nothing). One row per
  // turn: the first checkpoint inserts, everything after updates it.
  let checkpointRowId: number | null = null;
  const completedSteps: Array<{ content?: unknown; text?: string }> = [];
  let persistChain: Promise<void> = Promise.resolve();
  let fallbackSwapped = false;
  let fallbackSpec: ModelSpec | null = null;
  // ---- 0.4.7: self-resolving primary-model failure rows (rows 1235-1268) ----
  // A pre-content primary failure (the z.ai 429 class) writes an
  // agent_model/streamText row via onError and usually recovers on the
  // TASK-205 fallback — but the row stayed open forever, reading like an
  // outage in /studygram-check-failures. Each such insert's PROMISE is held
  // (id + the exact details it wrote); when the turn finally persists a
  // COMPLETED reply (fallback or primary), those rows — and only those — flip
  // to resolved with the recovery recorded in details. A turn that dies
  // (abort, deadline, honest error) never reaches that persist, so its rows
  // stay open untouched. Other failure kinds (agent_tool, escalations,
  // thread_bind_failed, the fallback's own streamText-fallback row) are NOT
  // captured here and can never be auto-resolved.
  const modelFailureCaptures: Array<Promise<{ id: number; details: Record<string, unknown> } | null>> = [];
  const captureModelFailure = (input: WriteFailureInput): void => {
    const details = { ...(input.details ?? {}) } as Record<string, unknown>;
    // Never rejects: an insert error logs and resolves null — a row that does
    // not exist cannot be resolved.
    const captured = writeFailure(turnStore, input)
      .catch((e) => {
        console.error("model failure capture error", e);
        return null;
      })
      .then((row) => (row?.id != null ? { id: row.id, details } : null));
    modelFailureCaptures.push(captured);
    fireAndForget(captured);
  };
  const resolveModelFailures = (recoveredVia: string): void => {
    if (modelFailureCaptures.length === 0) return;
    fireAndForget(
      (async () => {
        // Await the inserts FIRST: resolution can never race ahead of the
        // capture (a slow insert + fast finish would otherwise leave a
        // freshly-open row behind).
        for (const captured of await Promise.all(modelFailureCaptures)) {
          if (!captured) continue;
          try {
            await resolveFailure(turnStore, {
              id: captured.id,
              details: captured.details,
              recoveredVia,
            });
          } catch (e) {
            // NEVER fail the turn over bookkeeping — the row just stays open.
            console.error("model failure resolution error", e);
          }
        }
      })(),
    );
  };
  if (!deps.workspaceInference && profile.passthrough_mode !== true) {
    const fallbackAccount = await resolveFallbackAccount(turnStore, profile);
    if (fallbackAccount) {
      const fbModelId = fallbackAccount.default_model?.trim() || modelId;
      const needsVision = hasFileParts && visionSupported;
      if (!needsVision || modelSupportsVision(fbModelId, fallbackAccount)) {
        fallbackSpec = buildModelFromAccount(fallbackAccount, fbModelId, LOVABLE_API_KEY, initialRunId);
      } else {
        console.log(
          `[agent-runtime] fallback account "${fallbackAccount.name}" is not vision-capable; not armed for this file turn`,
        );
      }
    }
  }

  // Strip file parts and add a note per attachment when vision is not
  // supported. Staging front-door: staged NON-IMAGE parts are always stripped —
  // the openai converter rejects document URL parts (a PDF crashes it), and
  // staged files live in the private bucket anyway (the model works through
  // the filing tool, not the bytes). Staged images stay visible via their
  // signed URLs.
  const strippedFileNames: string[] = [];
  const filteredParts = allParts.filter((p) => {
    if (p.type !== "file") return true;
    const mediaType = (p as { mediaType?: string }).mediaType ?? "application/octet-stream";
    const isStaged = (p as { staged?: boolean }).staged === true;
    if (isStaged && !mediaType.startsWith("image/")) {
      strippedFileNames.push((p as { filename?: string }).filename ?? "attachment");
      return false;
    }
    if (!visionSupported) {
      strippedFileNames.push((p as { filename?: string }).filename ?? "attachment");
      return false;
    }
    return true;
  });

  const visionNote = strippedFileNames.length > 0
    ? `\n\n[Note: ${strippedFileNames.length} file attachment(s) (${strippedFileNames.join(", ")}) were uploaded but no vision-capable model is configured for this agent. An admin can attach a vision LLM account to this profile in Settings → AI Agent → Model. The documents were stored and their text extracted where possible.]`
    : "";

  if (visionFallbackUsed) {
    console.log(`[agent-runtime] ${allParts.filter((p) => p.type === "file").length} file part(s) sent to the vision model`);
  }


  const currentUserParts = filteredParts.map((p) =>
    p.type === "text"
      ? { type: "text" as const, text: ((p as { text?: string }).text ?? "") + visionNote }
      : {
          type: "file" as const,
          url: (p as { url?: string }).url ?? "",
          mediaType: (p as { mediaType?: string }).mediaType ?? "application/octet-stream",
          ...((p as { filename?: string }).filename
            ? { filename: (p as { filename?: string }).filename }
            : {}),
        },
  );

  // TASK-207: replay the trimmed history. An approval continuation appends NO
  // new user message — the model continues from the (now-responded) chips.
  // replayHistory arrives as stored JSON (Record<string, unknown>[]); ai v7
  // types UIMessage.createdAt as Date while this literal has always carried an
  // ISO string — identical on the wire after JSON serialization. All casts
  // below are assertions, never conversions.
  const modelMessages: UIMessage[] = isApprovalTurn
    ? [...(replayHistory as unknown as UIMessage[])]
    : [
        ...(replayHistory as unknown as UIMessage[]),
        {
          id: "current",
          role: "user" as const,
          content: lastText + visionNote,
          parts: currentUserParts.length > 0
            ? currentUserParts
            : [{ type: "text" as const, text: lastText + visionNote }],
          createdAt: new Date().toISOString(),
        } as unknown as UIMessage,
      ];
  const isPassthrough = profile.passthrough_mode === true;

  // ---- TASK-204 (AC-03) + DEC-115 (0.3.0): human approval gating ----
  // Armed when the profile opts in via confirm_writes (0.2.x semantics) OR
  // when the consumer registered an approval predicate (DEC-115 per-call
  // policy seam). No registration + flag off = the option isn't even passed
  // to streamText, so behavior is byte-identical to the un-armed kernel.
  // CRM write tools (consumer toolMeta action === "write", injected via
  // configureBuiltinTools — S3) pause for a human
  // decision; a denial feeds the model a refusal it must honor (DEC-016-style
  // guard, never a bare error the model could talk around). DEC-115: a
  // registered predicate may card or pass ANY call (per-call approval modes),
  // replacing static classification as the sole signal; predicate/prepare
  // failure degrades to static classification — fail-closed, never more
  // permissive.
  const approvalGatePrepare = getApprovalGatePrepare();
  const confirmWritesApproval =
    !isPassthrough && Object.keys(tools).length > 0 &&
    (profile.confirm_writes === true || approvalGatePrepare !== null);
  // DEC-115: prepare the consumer's per-turn predicate ONCE (async allowed —
  // profile approval-mode reads belong here, cached for the whole turn). A
  // prepare throw degrades to static write-classification but the gate STAYS
  // armed — a broken config read must never ungate writes.
  const gateTurnCtx: ApprovalGateTurnCtx = {
    profileId: profile.id,
    threadId: userMessageThreadId,
    contactId: contact_id,
    authUserId,
    channel,
  };
  let perTurnNeedsCard: NeedsCard | null = null;
  if (approvalGatePrepare) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    try {
      // Bound the prepare so a hung config read cannot eat the TASK-231 turn
      // deadline before the gate ever gets a verdict; a timeout degrades to
      // the static signal (fail-closed).
      const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve(null);
        }, 5_000);
      });
      perTurnNeedsCard = await Promise.race([
        Promise.resolve(approvalGatePrepare(gateTurnCtx)),
        timeout,
      ]);
    } catch (e) {
      console.log(
        "[approval-gate] prepare-error",
        JSON.stringify({
          thread: userMessageThreadId,
          signal: "predicate-error",
          error: e instanceof Error ? e.message : String(e),
        }),
      );
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (timedOut) {
      console.log(
        "[approval-gate] prepare-timeout",
        JSON.stringify({ thread: userMessageThreadId, signal: "predicate-error" }),
      );
    }
  }
  const WRITE_TOOL_NAMES = getWriteClassifiedToolNames();
  // Blocked calls land here (keyed by toolCallId) so persistence renders an
  // approval-requested chip instead of an error chip, and the continuation
  // turn can match the user's decision back to the call.
  const approvalBlockedReasons = new Map<string, string>();
  // 2026-11-10 (the 25b42dea id-space split): ai@7 generates a FRESH approvalId
  // (prefix "aitxt") per blocked call — the client's addToolApprovalResponse
  // echoes THAT id back, not the toolCallId. Persisting approval.id = callId
  // (the old behavior) meant a live-session approval never joined its own
  // persisted chip: the DB flip found nothing (updatedRows 0, no error), the
  // chip stayed approval-requested, and every later replay stamped it "never
  // completed or approved" (escalation #936). Capture the SDK's id per call
  // and persist IT (callId stays the fallback for shapes without one).
  const approvalIdByCallId = new Map<string, string>();
  // THIS turn's approval decisions (toolName+input → approved), filled after
  // convertToModelMessages below via approvalsFromSideChannel (+ the legacy
  // converted-message scan underneath) — never the full replayed history
  // (sticky-approval hardening, see the helpers).
  let currentTurnApprovals: Map<string, boolean> = new Map();
  // K3: re-block keys already surfaced to product_failures this turn — one
  // failure row per (tool, input) per turn, however many steps re-issue it.
  const surfacedReblockLoopKeys = new Set<string>();
  // K3 loop counter: pending approval-requested chips in the PRE-merge history
  // whose identity equals this call. 3+ means the user has approved this exact
  // call repeatedly and the decision never reached the gate (the #925-#928
  // dead-loop class) — surface a distinct failure the app maps for triage.
  const countPendingApprovalChips = (toolName: string, input: unknown): number => {
    const key = approvalMatchKey(toolName, input);
    let count = 0;
    for (const row of preApprovalMergeHistory) {
      const parts = (row as { parts?: unknown }).parts;
      if (!Array.isArray(parts)) continue;
      for (const raw of parts) {
        const p = raw as {
          state?: string;
          toolName?: string;
          input?: unknown;
        } | null;
        if (
          p && typeof p === "object" && p.state === "approval-requested" &&
          typeof p.toolName === "string" &&
          approvalMatchKey(p.toolName, p.input ?? {}) === key
        ) {
          count++;
        }
      }
    }
    return count;
  };
  // streamText hands the approval callback a richer input (ModelMessage[]
  // messages plus toolset context); this callback reads only the subset below,
  // so the param is typed as that subset and `content` is viewed as its parts
  // array. Runtime body unchanged.
  const toolApprovalFn = (input: {
    toolCall: { toolCallId?: string; toolName: string; input?: unknown };
    messages: Array<{ role: unknown; content: unknown }>;
  }) => {
    // Continuation: THIS turn's input carries the user's decision — resolved
    // from the RAW chip side-channel (approvalsFromSideChannel), because ai@7
    // strips/reshapes tool-approval-response parts for local tools so the
    // converted feed can never match. The model re-issues an approved call
    // with a NEW toolCallId, so match on (toolName, canonical input).
    const matchKey = approvalMatchKey(input.toolCall.toolName, input.toolCall.input ?? {});
    const decision = currentTurnApprovals.get(matchKey);
    if (decision !== undefined) {
      // K3 gate verdict log — the dead-loop class is greppable edge-side.
      console.log(
        "[approval-gate]",
        decision ? "matched-approved" : "matched-denied",
        JSON.stringify({
          tool: input.toolCall.toolName,
          thread: userMessageThreadId,
          tool_call_id: input.toolCall.toolCallId ?? null,
        }),
      );
      return decision
        ? "approved"
        : { type: "denied" as const, reason: "The user declined this action." };
    }
    // DEC-115 (0.3.0): the per-call decision — the consumer predicate's
    // verdict is the SOLE signal when armed; static write-classification
    // otherwise. Pure core in approval-gate.ts (ONE definition, shared with
    // its unit tests).
    const gateDecision = decideApprovalGate({
      needsCard: perTurnNeedsCard,
      predicateArmed: approvalGatePrepare !== null,
      writeClassified: WRITE_TOOL_NAMES.has(input.toolCall.toolName),
      call: {
        toolName: input.toolCall.toolName,
        input: input.toolCall.input ?? {},
        ctx: gateTurnCtx,
      },
    });
    if (gateDecision.signal === "predicate-error") {
      console.log(
        "[approval-gate] predicate-error",
        JSON.stringify({
          tool: input.toolCall.toolName,
          thread: userMessageThreadId,
          error: gateDecision.error ?? null,
        }),
      );
    }
    if (gateDecision.kind === "not-applicable") return "not-applicable";
    // S5: the approval-card copy is consumer branding.
    const reason = deps.workspaceInference ? "Review this operation before continuing." : getBranding().approvalReason;
    if (typeof input.toolCall.toolCallId === "string") {
      approvalBlockedReasons.set(input.toolCall.toolCallId, reason);
    }
    // K3: verdict log + loop detector.
    const pendingChips = countPendingApprovalChips(input.toolCall.toolName, input.toolCall.input ?? {});
    console.log(
      "[approval-gate] re-blocked-user-approval",
      JSON.stringify({
        tool: input.toolCall.toolName,
        thread: userMessageThreadId,
        signal: gateDecision.signal,
        pending_chips_same_call: pendingChips,
      }),
    );
    if (pendingChips >= 3 && !surfacedReblockLoopKeys.has(matchKey)) {
      surfacedReblockLoopKeys.add(matchKey);
      fireAndForget(
        writeFailure(turnStore, {
          source: "agent_model",
          kind: "approval_reblock_loop",
          severity: "high",
          message:
            `Tool "${input.toolCall.toolName}" carded by ${gateDecision.signal} re-blocked for approval with ${pendingChips} prior pending chip(s) for the same call — approval decisions are not reaching the gate (K1-class dead loop)`,
          contactId: contact_id,
          authUserId,
          threadId: userMessageThreadId,
          channel,
          details: {
            tool_name: input.toolCall.toolName,
            profile_id: profile.id,
            pending_chips: pendingChips,
            signal: gateDecision.signal,
          },
        }).catch((e) => console.error("approval loop failure capture error", e)),
      );
    }
    return { type: "user-approval" as const, reason };
  };

  // ---- Persist one finished assistant turn (TASK-206/203/214 + 204 chips) ----
  // Shared by the primary turn AND the TASK-205 fallback turn, so a mid-flight
  // model swap lands exactly one assistant row with the model that produced it.
  type AssistantTurnEvent = {
    content?: unknown;
    text?: string;
    usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
    steps?: unknown[];
    finishReason?: string;
  };
  // Stream callback params carry explicit structural annotations instead of
  // relying on ai@7 d.ts inference: the SDK reshapes its event shapes between
  // minors (7.0.41 vs 7.0.139 already differ), and a `deno test` type-check
  // under a different deno/TS pairing than `deno check` loses the contextual
  // types for these callbacks entirely — TS7006 on every param (CI red
  // 2026-11-10..13 while every gate and the local suite stayed green). The
  // pipeline narrows at runtime; these aliases just keep both checkers honest.
  type StreamStepLike = { content?: unknown; text?: unknown };
  // Standalone (not `AssistantTurnEvent & {steps: …}` — intersecting an
  // optional steps?: unknown[] with a required one degrades the element back
  // to unknown). Still assignable to AssistantTurnEvent for
  // persistAssistantTurn(event) on the finish path.
  type StreamFinishEventLike = {
    content?: unknown;
    text?: string;
    usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
    steps: StreamStepLike[];
    finishReason?: string;
  };

  const persistAssistantTurn = (
    event: AssistantTurnEvent,
    used: { model: ModelSpec["model"]; modelId: string; gateway: ModelSpec["gateway"]; modelFallbackUsed: boolean },
    opts?: { final?: boolean },
  ) => {
    // ---- TASK-206 (AC-05a): persist tool calls as ordered UIMessage parts ----
    // Walk event.content so persisted parts keep the live turn's text/tool-chip
    // order; fetchAgentHistory replays them verbatim so chips survive reload.
    // Tool outputs are size-capped so a huge search result doesn't blow up the
    // row (and the history token budget, which is octet_length(content)/4).
    const MAX_PERSISTED_TOOL_OUTPUT_CHARS = 4_000;
    const capPersisted = (v: unknown): unknown => {
      try {
        const s = JSON.stringify(v ?? null) ?? "null";
        if (s.length <= MAX_PERSISTED_TOOL_OUTPUT_CHARS) return v;
        return {
          truncated: true,
          original_length: s.length,
          preview: s.slice(0, MAX_PERSISTED_TOOL_OUTPUT_CHARS),
        };
      } catch {
        return { truncated: true, unserializable: true };
      }
    };

    const contentParts = (event.content ?? []) as Array<Record<string, unknown>>;
    const callsById = new Map<string, Record<string, unknown>>();
    for (const part of contentParts) {
      if (part.type === "tool-call" && typeof part.toolCallId === "string") {
        callsById.set(part.toolCallId, part);
      }
    }
    const resolvedCallIds = new Set<string>();
    const uiParts: Array<Record<string, unknown>> = [];
    for (const part of contentParts) {
      if (part.type === "text" && typeof part.text === "string" && part.text) {
        uiParts.push({ type: "text", text: part.text });
      } else if (part.type === "tool-result" || part.type === "tool-error") {
        const callId = part.toolCallId as string | undefined;
        if (!callId) continue;
        resolvedCallIds.add(callId);
        const call = callsById.get(callId);
        const toolName = (part.toolName as string | undefined) ??
          (call?.toolName as string | undefined) ?? "unknown";
        const isDynamic = (part.dynamic as boolean | undefined) ??
          (call?.dynamic as boolean | undefined) ?? false;
        const chip: Record<string, unknown> = {
          type: isDynamic ? "dynamic-tool" : `tool-${toolName}`,
          toolCallId: callId,
          toolName,
          input: (call?.input as unknown) ?? part.input ?? {},
        };
        if (part.type === "tool-error") {
          chip.state = "output-error";
          chip.errorText = String(part.error ?? "tool error");
        } else {
          chip.state = "output-available";
          chip.output = capPersisted(part.output);
        }
        uiParts.push(chip);
      }
    }
    // Calls with no result: an approval-blocked call (TASK-204) becomes an
    // approval-requested chip — the UI renders the Approve/Deny card and the
    // turn can continue once answered. Everything else was aborted mid-call —
    // errored, not a forever-spinner: the turn is over.
    for (const [callId, call] of callsById) {
      if (resolvedCallIds.has(callId)) continue;
      const blockedReason = approvalBlockedReasons.get(callId);
      if (blockedReason) {
        uiParts.push({
          type: call.dynamic ? "dynamic-tool" : `tool-${call.toolName}`,
          toolCallId: callId,
          toolName: call.toolName,
          input: call.input ?? {},
          state: "approval-requested",
          approval: { id: approvalIdByCallId.get(callId) ?? callId, requestReason: blockedReason },
        });
        continue;
      }
      uiParts.push({
        type: call.dynamic ? "dynamic-tool" : `tool-${call.toolName}`,
        toolCallId: callId,
        toolName: call.toolName,
        input: call.input ?? {},
        state: "output-error",
        errorText: "tool call did not complete before the turn ended",
      });
    }
    const toolParts = uiParts.filter((p) => p.type !== "text");
    if (uiParts.length === 0) {
      uiParts.push({ type: "text", text: event.text || "" });
    }

    // ---- TASK-230: persist-on-abort ---------------------------------------
    // An aborted/errored turn that DID work (parsed documents, labeled rows)
    // must land its partial turn — otherwise the next turn is amnesiac and
    // restarts the whole task (live 2026-09-09: three "update case summary"
    // pokes each restarted from zero because dead turns persisted nothing).
    // Unfinished turns with NOTHING durable (pre-content failures) stay
    // unpersisted — that case is either a fallback swap (the fallback row
    // carries the turn) or an honest empty.
    const unfinished =
      event.finishReason === "error" || event.finishReason === "aborted" || event.finishReason === "abort";
    if (unfinished && uiParts.length === 0) return;
    const isFinal = opts?.final === true || unfinished;
    // 0.4.7: this persist is the turn's COMPLETED reply (final AND not an
    // abort/error partial) — the turn served the user, so the primary-model
    // failure rows it captured this turn resolve HERE. modelFallbackUsed
    // records which lane served the recovery; aborts, deadline checkpoints
    // and honest-error finishes take the unfinished branch and leave the rows
    // open. Fire-and-forget by construction — bookkeeping can never fail the
    // turn.
    if (isFinal && !unfinished) {
      resolveModelFailures(used.modelFallbackUsed ? "fallback" : "primary");
    }
    if (unfinished) {
      uiParts.push({
        type: "text",
        text: "⏱️ This turn hit its time limit before finishing — the work done so far is saved here. Ask me to continue and I'll pick up from this state.",
      });
    }

    const assistantContent = {
      role: "assistant",
      content: event.text || "",
      parts: uiParts,
      createdAt: new Date().toISOString(),
    };

    // ---- TASK-203 (AC-02): usage/cost telemetry on every assistant row ----
    // Feeds the Settings → AI Agent usage view and TASK-202's per-profile budget.
    const usage = event.usage;

    // ---- TASK-228 (Wave B): per-turn latency + one structured metrics line ----
    // Logged once per turn (final finish or abort) — checkpoints stay silent.
    const totalMs = Date.now() - turnStartedAt;
    const firstTokenMs = firstChunkAt !== null ? firstChunkAt - turnStartedAt : null;
    if (isFinal) {
      console.info(
        "[turn_metrics]",
        JSON.stringify({
          profile: profile.slug,
          model: used.modelId,
          fallback: used.modelFallbackUsed || false,
          total_ms: totalMs,
          first_token_ms: firstTokenMs,
          steps: event.steps?.length ?? null,
          tool_calls: toolParts.length,
          finish_reason: event.finishReason ?? null,
          channel,
        }),
      );
    }

    // ---- TASK-230/231: checkpoint upsert, serialized through persistChain.
    // Every call rewrites the SAME assistant row (insert once, update after),
    // registered with waitUntil each time so the runtime survives until the
    // whole chain settles.
    const rowMetadata = {
      source: "agent-runtime",
      channel,
      model: used.modelId,
      profile_id: profile.id,
      run_id: used.gateway.getRunId?.(),
      usage: {
        input_tokens: usage?.inputTokens ?? null,
        output_tokens: usage?.outputTokens ?? null,
        total_tokens: usage?.totalTokens ?? null,
        steps: event.steps?.length ?? null,
        vision_fallback: visionFallbackUsed || null,
        model_fallback: used.modelFallbackUsed || null,
        finish_reason: event.finishReason ?? null,
      },
      latency: {
        total_ms: totalMs,
        first_token_ms: firstTokenMs,
      },
      tool_calls_count: toolParts.length,
      ...(isFinal ? {} : { checkpoint: true }),
    };
    const persistTask = async () => {
      try {
        // TASK-211: the replacement is about to be written — only now drop the
        // rows it replaces (see regenerateCleanupAfterId above). Own guard: a
        // failed cleanup must never block the persist, and the flag stays set
        // so the next checkpoint/final retries it.
        if (regenerateCleanupAfterId !== null) {
          try {
            const { error: delErr } = await turnStore.deleteAssistantRowsAfter(
              userMessageThreadId,
              regenerateCleanupAfterId,
            );
            if (delErr) console.error("regenerate cleanup error:", delErr.message);
            else regenerateCleanupAfterId = null;
          } catch (cleanupErr) {
            console.error("regenerate cleanup error", cleanupErr);
          }
        }
        if (checkpointRowId !== null) {
          const { error } = await turnStore.updateInteractionRow(checkpointRowId, {
            content: assistantContent,
            metadata: rowMetadata,
            ...(toolParts.length > 0 ? { tool_calls: { version: 1, parts: toolParts } } : {}),
          });
          if (error) console.error("failed to update checkpoint row", error);
          return;
        }
        const { id } = await saveMessage(turnStore, {
          entity_type: "contact",
          entity_id: contact_id,
          interaction_type: "agent_chat",
          channel,
          thread_id: userMessageThreadId,
          sender_type: "assistant",
          sender_id: agentContactId ? String(agentContactId) : null,
          sender_fullname: `${profile.name} (${deps.workspaceInference ? "Frontbase" : getBranding().senderName})`,
          content: assistantContent,
          parent_interaction_id: userInteractionId,
          metadata: rowMetadata,
          ...(toolParts.length > 0 ? { tool_calls: { version: 1, parts: toolParts } } : {}),
        });
        checkpointRowId = id;
      } catch (err) {
        console.error("failed to persist assistant message", err);
      }
    };
    persistChain = persistChain.then(persistTask);
    fireAndForget(persistChain.catch(() => {}));

    // ---- TASK-214 (AC-12): LLM title on the thread's first completed exchange ----
    // Gated on "this turn gave the thread its title": the turn created the
    // thread, or the touched row still had none. Final persistence only (an
    // ungated gate fired one call per step checkpoint), and a thread that
    // already carries a title — a user rename, a later turn — is left alone.
    if (
      isFinal && (threadWasCreated || threadNeedsTitle) && !isPassthrough &&
      (event.text || "").trim().length > 0
    ) {
      generateThreadTitle(turnStore, {
        model: used.model,
        threadId: userMessageThreadId,
        lastUserText: lastText,
        assistantText: event.text || "",
        // The model title may only replace the fallback this turn planted, so a
        // rename made while the model was working survives. When the turn needs a
        // title but planted nothing (its fallback write failed), the model title
        // lands only on a thread that still has no title.
        ...(plantedTitle !== null ? { replaces: plantedTitle } : { onlyIfUntitled: true }),
      });
    }
  };

  // Converted once, reused by the primary AND the fallback turn so a swap
  // replays the exact same context. ignoreIncompleteToolCalls is belt-and-braces
  // with trimHistoryForReplay: a tool-call with no terminal state is dropped
  // rather than breaking the provider protocol.
  //
  // Poison-row fallback: a single malformed persisted row used to throw AFTER
  // the user/thread rows were already persisted — an opaque 500 with no
  // failure record, and EVERY later turn of the thread replayed the same rows
  // and failed identically (the thread stayed wedged). Record the failure and
  // degrade to the last user message alone: the turn runs amnesiac instead of
  // poisoning the thread.
  let modelMessagesConverted: Awaited<ReturnType<typeof convertToModelMessages>>;
  try {
    modelMessagesConverted = await convertToModelMessages(modelMessages, {
      ignoreIncompleteToolCalls: true,
    });
  } catch (err) {
    console.error("convertToModelMessages error — replaying the current message only", err);
    fireAndForget(
      writeFailure(turnStore, {
        source: "agent_model",
        kind: "convertToModelMessages",
        message: describeStreamError(err),
        contactId: contact_id,
        authUserId,
        threadId: userMessageThreadId,
        channel,
        details: { profile_id: profile.id, model: activeModelId, run_id: activeRunId, url: context?.url ?? null, path: context?.path ?? null },
      }).catch((e) => console.error("convert failure capture error", e)),
    );
    const lastUserOnly = [...modelMessages].reverse().find((m) => m.role === "user");
    try {
      modelMessagesConverted = await convertToModelMessages(
        lastUserOnly ? [lastUserOnly] : [],
        { ignoreIncompleteToolCalls: true },
      );
    } catch (fallbackErr) {
      console.error("convertToModelMessages fallback error", fallbackErr);
      modelMessagesConverted = [] as unknown as Awaited<ReturnType<typeof convertToModelMessages>>;
    }
  }

  // Which approval decisions apply to THIS turn (sticky-approval hardening —
  // only the messages after the last genuine user message may auto-approve a
  // re-issued call). TWO sources, composed:
  //
  // - K1 side-channel (AUTHORITATIVE): approvalsFromSideChannel walks the RAW
  //   request messages (uiMessages — the payload is never replay-trimmed, and
  //   its chips carry the full {toolName, input, approval.id} identity). ai@7
  //   emits surviving tool-approval-response parts with NO toolName/input and
  //   drops them entirely for non-provider-executed tools (verified ai@7.0.139
  //   dist), so the converted feed structurally cannot match — the pre-K1
  //   scan-only behavior re-blocked EVERY write on confirm_writes profiles
  //   (product_failures #925-#928).
  // - Legacy converted-message scan stays underneath for provider-executed
  //   tools, whose responses DO survive conversion; side-channel entries win.
  currentTurnApprovals = collectCurrentTurnApprovals(
    modelMessagesConverted as unknown as Array<{ role: string; content: unknown }>,
  );
  const sideChannelApprovals = approvalsFromSideChannel(uiMessages, approvalResponses);
  for (const [key, approved] of sideChannelApprovals) {
    currentTurnApprovals.set(key, approved);
  }

  // ---- K2/K3 gate observability: continuation-turn markers ----
  // Greppable edge-side so a dead-approval loop announces itself in the logs
  // instead of showing up only as an end-user "approve does nothing".
  if (isApprovalTurn) {
    console.log(
      "[approval-gate] approval continuation turn",
      JSON.stringify({
        thread: userMessageThreadId,
        responses: approvalResponses.length,
        matched_keys: sideChannelApprovals.size,
      }),
    );
    if (approvalResponses.length === 0) {
      console.warn(
        "[approval-gate] continuation detected but collectApprovalResponses returned EMPTY — no decision to apply (check the client addToolApprovalResponse chip shape)",
      );
    } else if (sideChannelApprovals.size === 0) {
      console.warn(
        "[approval-gate] continuation has responses but NO (toolName,input) identity resolved from raw chips — expect a re-block (K1-class)",
        JSON.stringify({
          thread: userMessageThreadId,
          approval_ids: approvalResponses.map((r) => r.approvalId),
        }),
      );
    }
  }

  // ---- TASK-231: pre-deadline FORCED checkpoint (135s) ----
  // The deadline abort at 140s depends on SDK callbacks completing — but
  // in-flight tool fetches (a parse batch) don't honor the abort, so onAbort
  // can land after the platform's ~150s kill (live 2026-09-09 13:34: the
  // 128s checkpoint survived, the 140s abort persist never did). This timer
  // fires 5s BEFORE the deadline and checkpoints directly through the same
  // chain — no SDK cooperation needed. liveToolCalls captures in-flight tool
  // calls via onChunk so even unfinished calls appear (marked errored) in the
  // persisted state.
  const liveToolCalls = new Map<string, Record<string, unknown>>();
  let forcedCheckpointDone = false;
  const forcedCheckpointTimer = isBrowserInference ? undefined : setTimeout(
    () => {
      if (forcedCheckpointDone || fallbackSwapped) return;
      forcedCheckpointDone = true;
      console.warn("[agent-runtime] pre-deadline forced checkpoint firing");
      persistAssistantTurn(
        {
          content: [
            ...completedSteps.flatMap((s) => (s.content ?? []) as Array<Record<string, unknown>>),
            ...[...liveToolCalls.values()],
          ],
          text: completedSteps.map((s) => s.text ?? "").join(""),
          steps: completedSteps as unknown[],
          finishReason: "aborted",
        },
        { model, modelId, gateway, modelFallbackUsed: false },
        { final: true },
      );
      // Cancel in-flight tools NOW (they race this signal in buildToolset) so
      // the SDK's teardown completes inside the platform budget instead of
      // hanging on a non-abortable parse fetch until the kill.
      turnAbortController.abort(new Error("turn deadline reached"));
      disarmTurnDeadline();
    },
    Math.max(1_000, turnBudgetMs - 5_000),
  );
  const disarmForcedCheckpoint = () => {
    forcedCheckpointDone = true;
    clearTimeout(forcedCheckpointTimer);
  };

  // A linked record or reviewed answer can be revoked during generation.
  // Keep both private until the same source authorizes release.
  const linked = deps.workspaceInference?.memory;
  let approved: {kind: string; text: string} | undefined;
  let budgetFailure: string | undefined;
  const stillApproved = async () => {
    if (!linked || !approved || turnSignal.aborted) return false;
    const signal = AbortSignal.any([turnSignal, AbortSignal.timeout(10_000)]);
    const current = await linked.source.read(linked.recipient, linked.destination, signal).catch(() => null);
    return !signal.aborted && current?.kind === approved.kind && current.text === approved.text;
  };

  const result = streamText({
    model,
    ...(deps.workspaceInference?.transform && {experimental_transform:deps.workspaceInference.transform}),
    ...(isPassthrough ? {} : { system: systemPrompt }),
    messages: modelMessagesConverted,
    ...(isPassthrough || Object.keys(tools).length === 0
      ? {}
      : { tools: tools as Record<string, never> }),
    stopWhen: stepCountIs(maxToolSteps),
    ...(deps.workspaceInference && { prepareStep: async ({ stepNumber, messages }) => {
      const inference = deps.workspaceInference!;
      // Keep private context out of stored messages, system instructions and
      // tool-enabled steps. Recheck access at the model boundary, after setup.
      let prepared = messages;
      let fragments=inference.budget?.fragments;
      if (inference.memory) {
        const { source, destination } = inference.memory;
        if ((destination === 'browser') !== (inference.execution === 'browser') ||
            !['browser','docker','remote'].includes(destination)) throw Error('Memory unavailable.');
        const evidence = await source.read(inference.memory.recipient, destination, turnSignal).catch(() => null);
        turnSignal.throwIfAborted();
        const last = messages.at(-1);
        if (!evidence || last?.role !== 'user') throw Error('Memory unavailable.');
        if (!inference.budget) throw Error('Memory unavailable.');
        if (linked && !linked.guidance) approved = { kind: evidence.kind, text: evidence.text };
        // A verbatim request can prime small models to copy the question.
        // Keep the entire authorized record together and closest to generation.
        fragments=[...(fragments ?? []),{section:'retrieved' as const,required:true,text:evidence.text,
          ...(inference.memory.guidance?.quoteAction && {position:'after' as const})}];
      }
      const toolsActive = !inference.memory &&
        (inference.allowToolsForStep?.(stepNumber >= maxToolSteps - 1) ?? stepNumber < maxToolSteps - 1);
      if (inference.budget) {
        const result = await fitChatContext(prepared, {
          ...inference.budget, fragments, system: systemPrompt, signal: turnSignal,
          toolsActive: toolsActive && !!inference.budget.tools?.length,
        });
        if (linked && !linked.guidance && !await stillApproved()) throw Error('Memory unavailable.');
        if (inference.memory?.guidance) {
          const {source,recipient,destination,guidance}=inference.memory;
          const current=await source.read(recipient,destination,turnSignal).catch(()=>null);
          turnSignal.throwIfAborted();
          const cost=result.fragmentCosts.at(-1);
          if (!cost || !current || current.text!==fragments?.at(-1)?.text) throw Error('Memory unavailable.');
          if (guidance.prepare) {
            if (!await guidance.prepare(turnSignal) ||
                (await source.read(recipient,destination,turnSignal))?.text!==current.text)
              throw Error('Memory unavailable.');
            turnSignal.throwIfAborted();
          }
          approved = {kind:current.kind, text:current.text};
          guidance.onUse?.({...guidance.receipt,cost,measurement:result.measurement});
        }
        prepared=result.messages;
      }
      return { messages:prepared, ...(!toolsActive && { toolChoice:'none' as const }) };
    } }),
    // TASK-231: capture in-flight tool calls for the pre-deadline checkpoint.
    onChunk: (chunkEvent: unknown) => {
      // deno-lint-ignore no-explicit-any
      const c = ((chunkEvent as any)?.chunk ?? chunkEvent) as Record<string, unknown> | undefined;
      if (c && c.type === "tool-call" && typeof c.toolCallId === "string") {
        liveToolCalls.set(c.toolCallId, {
          type: c.dynamic === true ? "dynamic-tool" : `tool-${String(c.toolName ?? "unknown")}`,
          toolCallId: c.toolCallId,
          toolName: String(c.toolName ?? "unknown"),
          input: (c.input as unknown) ?? {},
        });
      }
      // 2026-11-10: the approval-request chunk carries the SDK-generated
      // approvalId the client will echo back — join it to the call so the
      // persisted chip and the client's decision share ONE id
      // (approvalIdByCallId note above).
      if (
        c && c.type === "tool-approval-request" &&
        typeof c.approvalId === "string" &&
        typeof (c.toolCall as { toolCallId?: unknown } | undefined)?.toolCallId === "string"
      ) {
        approvalIdByCallId.set(
          (c.toolCall as { toolCallId: string }).toolCallId,
          c.approvalId,
        );
      }
    },
    // ---- TASK-205 (AC-03) + TASK-228: provider retries + a hard wall-clock deadline ----
    // maxRetries rides the SDK's built-in exponential backoff for 5xx/network
    // blips. 1 (not the SDK default 2): a 429 is quasi-persistent under the
    // coding-plan RPM caps, and the third attempt just stretched the thinking
    // wheel by ~6s before producing the same answer — fail fast into the
    // TASK-205 fallback (which itself retries once) instead. The deadline
    // guarantees a hung stream can't hang the turn past the edge wall clock.
    ...(deps.workspaceInference?.execution === 'server' && { maxOutputTokens: 1024 }),
    ...deps.workspaceInference?.sampling,
    maxRetries: deps.workspaceInference ? 0 : 1,
    abortSignal: turnSignal,
    ...(confirmWritesApproval ? { toolApproval: toolApprovalFn } : {}),
    onError: (err: unknown) => {
      if (deps.workspaceInference) {
        // Workspace providers can echo private input in failures. Release
        // timers and tools without persisting or logging upstream payloads.
        disarmForcedCheckpoint();
        disarmTurnDeadline();
        runToolsetCleanup();
        return;
      }
      console.error("streamText error", err);
      const msg = describeStreamError(err);
      // 0.4.7: the insert's id is CAPTURED (captureModelFailure) so a turn
      // that recovers — usually on the TASK-205 fallback — can resolve it.
      captureModelFailure({
        source: "agent_model",
        kind: "streamText",
        message: msg,
        contactId: contact_id,
        authUserId,
        threadId: userMessageThreadId,
        channel,
        details: { profile_id: profile.id, model: activeModelId, run_id: activeRunId, url: context?.url ?? null, path: context?.path ?? null },
      });
      runToolsetCleanup();
    },
    // TASK-231: step-level checkpoint — after every finished step, upsert the
    // partial turn so a platform kill mid-turn loses at most one step.
    onStepEnd: (step: StreamStepLike) => {
      if (forcedCheckpointDone) return; // the forced final already wrote the row
      if (fallbackSpec && fallbackSwapped) return;
      liveToolCalls.clear(); // the finished step's calls are in its content now
      completedSteps.push({ content: step.content as unknown, text: step.text as unknown as string });
      persistAssistantTurn(
        {
          content: completedSteps.flatMap((s) => (s.content ?? []) as Array<Record<string, unknown>>),
          text: completedSteps.map((s) => s.text ?? "").join(""),
          steps: completedSteps as unknown[],
        },
        { model, modelId, gateway, modelFallbackUsed: false },
      );
    },
    onFinish: async (event: StreamFinishEventLike) => {
      // TASK-205: with a fallback armed, skip the primary's row when the
      // composer swapped pre-content — the fallback persists instead, and a
      // duplicate primary row would double the turn. TASK-230: an error/abort
      // WITHOUT a swap now persists its PARTIAL turn (see persistAssistantTurn)
      // so the next turn resumes instead of restarting from zero.
      if (forcedCheckpointDone) {
        // TASK-231: the forced checkpoint already finalized this row (with the
        // note) — a trailing SDK finish would overwrite it and drop the note
        // (live 2026-09-09 probe5: finish event had finishReason undefined).
        runToolsetCleanup();
        return;
      }
      if (fallbackSpec && fallbackSwapped) {
        runToolsetCleanup();
        return;
      }
      disarmForcedCheckpoint();
      // Normal finish: disarm the deadline abort too, or the 140s timer stays
      // armed and later aborts a dead controller.
      disarmTurnDeadline();
      await persistAssistantTurn(event, { model, modelId, gateway, modelFallbackUsed: false }, { final: true });
      runToolsetCleanup();
    },
    // TASK-230: deadline/abort mid-turn — persist the finished steps' partial
    // work (tool chips + text) so the next turn continues. onAbort may ALSO be
    // followed by onFinish; persistAssistantTurn's turnPersisted flag makes the
    // second call a no-op. Skips when a pre-content fallback swap took over.
    onAbort: async (event: StreamFinishEventLike) => {
      if (forcedCheckpointDone) {
        runToolsetCleanup();
        return;
      }
      if (fallbackSpec && fallbackSwapped) {
        runToolsetCleanup();
        return;
      }
      disarmForcedCheckpoint();
      disarmTurnDeadline();
      const content = event.steps.flatMap((s) => (s.content ?? []) as Array<Record<string, unknown>>);
      const text = event.steps.map((s) => s.text ?? "").join("");
      await persistAssistantTurn(
        { content, text, steps: event.steps as unknown[], finishReason: "aborted" },
        { model, modelId, gateway, modelFallbackUsed: false },
        { final: true },
      );
      runToolsetCleanup();
    },
  });

  // ---- Response stream ----
  // No fallback armed (the default): byte-identical toUIMessageStreamResponse.
  // Fallback armed: pipe the UI stream through composeWithFallback, which swaps
  // in a fallback turn ONLY when the provider died before any content part —
  // mid-answer failures surface honestly instead of stitching two half-replies.
  const messageMetadata = ({ part }: { part: { type: string; usage?: unknown } }): Record<string, unknown> | undefined => {
    // Forward counts only. Raw provider metadata can include request details.
    if (deps.workspaceInference && part.type === "finish-step") {
      const usage = part.usage as {inputTokens?:number; outputTokens?:number} | undefined;
      if (usage && Number.isSafeInteger(usage.inputTokens) && Number.isSafeInteger(usage.outputTokens))
        return { passUsage: { input: usage.inputTokens, output: usage.outputTokens } };
    }
    if (part.type === "start") {
      const meta: Record<string, unknown> = {
        showToolCalls: profile.show_tool_calls !== false,
      };
      if (isInternalAdmin) {
        meta._debug = {
          systemPrompt,
          modelMessages: modelMessages.map((m) => ({
            role: m.role,
            // ai v7's UIMessage type has no `content` (parts-only) — the replayed
            // stored rows carry it. Assertions only.
            content: typeof (m as unknown as { content?: unknown }).content === "string"
              ? (m as unknown as { content: string }).content
              : Array.isArray(m.parts)
                ? (m.parts as Array<Record<string, unknown>>)
                    .filter((p) => p.type === "text")
                    .map((p) => (p.text as string) || "")
                    .join("")
                : "",
          })),
          promptContext: {
            caller: promptContext.caller,
            viewing: promptContext.viewing,
            tools: promptContext.tools,
            profile: promptContext.profile,
            history: promptContext.history,
            lane: promptContext.lane,
          },
          profile: {
            id: profile.id,
            name: profile.name,
            model: profile.model,
            passthrough_mode: profile.passthrough_mode,
            system_prompt_template: profile.system_prompt_template ? "set" : "null (fallback)",
          },
        };
      }
      return meta;
    }
    return undefined;
  };
  const uiStreamOnError = (err: unknown) => {
    if (deps.workspaceInference && err instanceof ContextBudgetError) {
      // Preserve only the fixed local budget diagnostic when preparation stops
      // before disclosure. Never forward a buffered model or adapter error.
      if (linked?.guidance && !approved) budgetFailure = new ContextBudgetError(err.reason).message;
      return err.message;
    }
    if (deps.workspaceInference?.memory) return "Memory turn unavailable.";
    if (deps.workspaceInference) return "The workspace model could not complete this reply.";
    console.error("UI stream error", err);
    return err instanceof Error ? err.message : "Stream error";
  };
  const streamHeaders = getLovableAiGatewayResponseHeaders(undefined, {
    ...corsHeaders,
    ...(initialRunId ? { "X-Lovable-AIG-Run-ID": initialRunId } : {}),
  });

  let response: Response;
  if (!fallbackSpec) {
    response = result.toUIMessageStreamResponse({
      messageMetadata,
      onError: uiStreamOnError,
      headers: streamHeaders,
    });
  } else {
    const uiStream = result.toUIMessageStream({ messageMetadata, onError: uiStreamOnError });
    const composed = composeWithFallback(
      uiStream as unknown as ReadableStream<UiStreamPart>,
      () => {
        fallbackSwapped = true;
        console.warn(
          `[agent-runtime] primary model failed pre-content; falling back to "${fallbackSpec!.modelId}"`,
        );
        // The fallback gets the REMAINING turn budget (the primary already
        // spent some), so a swap near the deadline dies honestly instead of
        // doubling the wall clock past the platform limit.
        const remainingMs = turnBudgetMs - (Date.now() - turnStartedAt) - 5_000;
        const fb = streamText({
          model: fallbackSpec!.model,
          // 0.4.7 (loop-guard repeat-blocks): the fallback re-plans with the
          // same replayed history and the same per-turn loop guard — tell the
          // model not to re-issue a (tool, args) pair the history already
          // carries (the post-429 repeat-read pattern).
          system: withFallbackRepeatCaution(systemPrompt),
          messages: modelMessagesConverted,
          ...(Object.keys(tools).length === 0 ? {} : { tools: tools as Record<string, never> }),
          stopWhen: stepCountIs(maxToolSteps),
          maxRetries: 1,
          abortSignal: turnAbortController.signal,
          ...(confirmWritesApproval ? { toolApproval: toolApprovalFn } : {}),
          onError: (err: unknown) => {
            console.error("streamText fallback error", err);
            const msg = describeStreamError(err);
            fireAndForget(
              writeFailure(turnStore, {
                source: "agent_model",
                kind: "streamText-fallback",
                message: msg,
                contactId: contact_id,
                authUserId,
                threadId: userMessageThreadId,
                channel,
                details: { profile_id: profile.id, model: fallbackSpec!.modelId, url: context?.url ?? null, path: context?.path ?? null },
              }).catch((e) => console.error("fallback failure capture error", e)),
            );
          },
          // TASK-231: fallback turn checkpoints too (its own step stream).
          onStepEnd: (step: StreamStepLike) => {
            if (forcedCheckpointDone) return;
            completedSteps.push({ content: step.content as unknown, text: step.text as unknown as string });
            persistAssistantTurn(
              {
                content: completedSteps.flatMap((s) => (s.content ?? []) as Array<Record<string, unknown>>),
                text: completedSteps.map((s) => s.text ?? "").join(""),
                steps: completedSteps as unknown[],
              },
              {
                model: fallbackSpec!.model,
                modelId: fallbackSpec!.modelId,
                gateway: fallbackSpec!.gateway,
                modelFallbackUsed: true,
              },
            );
          },
          onFinish: async (event: StreamFinishEventLike) => {
            // TASK-230: the shared persist handles partials — a fallback turn
            // that errored mid-answer lands its partial row (finish_reason
            // marks it); a pre-content error has no parts and stays unpersisted.
            if (forcedCheckpointDone) {
              runToolsetCleanup();
              return;
            }
            // The fallback stream is done — disarm the deadline abort so it
            // can't fire into a dead controller (the swap early-return above
            // keeps it armed: the fallback turn still runs under it).
            disarmTurnDeadline();
            await persistAssistantTurn(event, {
              model: fallbackSpec!.model,
              modelId: fallbackSpec!.modelId,
              gateway: fallbackSpec!.gateway,
              modelFallbackUsed: true,
            }, { final: true });
            runToolsetCleanup();
          },
          onAbort: async (event: StreamFinishEventLike) => {
            if (forcedCheckpointDone) {
              runToolsetCleanup();
              return;
            }
            disarmTurnDeadline();
            const content = event.steps.flatMap((s) => (s.content ?? []) as Array<Record<string, unknown>>);
            const text = event.steps.map((s) => s.text ?? "").join("");
            await persistAssistantTurn(
              { content, text, steps: event.steps as unknown[], finishReason: "aborted" },
              {
                model: fallbackSpec!.model,
                modelId: fallbackSpec!.modelId,
                gateway: fallbackSpec!.gateway,
                modelFallbackUsed: true,
              },
            );
            runToolsetCleanup();
          },
        });
        return fb.toUIMessageStream({ messageMetadata, onError: uiStreamOnError }) as unknown as ReadableStream<UiStreamPart>;
      },
    );
    // The composed stream carries UI-message PART OBJECTS — it must go through
    // the SDK's SSE serializer (which also stamps the v1 protocol header).
    // A raw `new Response(composed)` cannot read object chunks: the client got
    // an empty 200 with no content-type (live 2026-08-31, first fallback arming).
    response = createUIMessageStreamResponse({
      stream: composed as unknown as Parameters<typeof createUIMessageStreamResponse>[0]["stream"],
      headers: streamHeaders,
    });
  }

  // ---- TASK-228 + TASK-231 phase 1: response watchdog (heartbeat + TTFT).
  // Applied once at the exit so BOTH paths (direct and fallback-composed)
  // share it: idle-triggered `: ping` SSE comments keep proxies' idle timers
  // fed during long silent tool phases (Supabase 150s idle, Cloudflare ~100s
  // between bytes), and the first DATA chunk sets firstChunkAt (TTFT metric —
  // comment frames don't count). The gateway header wrapper downstream may
  // hold that chunk for the run-id, but enqueue time IS first-token time.
  if (response.body) {
    // TTFT = first DELTA frame (reasoning or text). The SDK's start/start-step
    // frames flow as soon as the stream is read — counting them made ttft_ms
    // read ~8ms (live probe 2026-09-09), which is worthless.
    const DELTA = [100, 101, 108, 116, 97]; // "delta"
    const containsDelta = (c: Uint8Array): boolean => {
      outer: for (let i = 0; i + DELTA.length <= c.length; i++) {
        for (let j = 0; j < DELTA.length; j++) {
          if (c[i + j] !== DELTA[j]) continue outer;
        }
        return true;
      }
      return false;
    };
    // TASK-231: the deadline note as UI text frames, injected into the live
    // stream right before the abort frame — the client renders the paused card
    // at the deadline without waiting for a history reload.
    const NOTE_TEXT =
      "\n\n⏱️ This turn hit its time limit before finishing — the work done so far is saved here. Ask me to continue and I'll pick up from this state.";
    const noteId = "deadline-note";
    const enc = new TextEncoder();
    const injectBeforeAbort = enc.encode(
      `data: {"type":"text-start","id":"${noteId}"}\n\n` +
        `data: {"type":"text-delta","id":"${noteId}","delta":${JSON.stringify(NOTE_TEXT)}}\n\n` +
        `data: {"type":"text-end","id":"${noteId}"}\n\n`,
    );
    const watched = attachStreamWatchdog(response.body, {
      isDataChunk: containsDelta,
      injectBeforeAbort,
      onFirstData: () => {
        if (firstChunkAt === null) firstChunkAt = Date.now();
      },
    });
    response = new Response(watched, response);
  }

  // ---- 2026-11-14: the response must not close before the turn's persists ----
  // DEC-007 contract: the caller reads thread state the moment the response
  // ends (the service's pending_approvals read; any orchestrator's follow-up).
  // ai@7 may close the UI stream BEFORE our awaited onFinish persist commits
  // (live race: the approval-requested chip landed ~ms after the client saw
  // stream-end → "empty reply" on a card-only turn). Gate the body's close on
  // persistChain — the serialized queue of every persistAssistantTurn call —
  // snapshotted at flush time (the last scheduled persist is included).
  {
    const chainRef = () => persistChain;
    const gated = response.body!.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          controller.enqueue(chunk);
        },
        async flush(controller) {
          try {
            await chainRef().catch(() => {});
          } catch {
            // the gate must never fail the stream
          }
          void controller;
        },
      }),
    );
    response = new Response(gated, response);
  }

  if (linked && response.body) {
    // No partial disclosure on a failed check. Ordinary chat and tools still
    // stream directly. Bound the buffered SSE even for misbehaving providers.
    const chunks: Uint8Array[] = [];
    let size = 0;
    response = new Response(response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk) {
        size += chunk.byteLength;
        if (size <= 2 * 1024 * 1024) chunks.push(chunk);
      },
      async flush(controller) {
        if (size <= 2 * 1024 * 1024 && await stillApproved()) {
          for (const chunk of chunks) controller.enqueue(chunk);
        } else {
          controller.enqueue(new TextEncoder().encode(
            'data: ' + JSON.stringify({type:'error',errorText:budgetFailure ?? 'Memory turn unavailable.'}) +
            '\n\ndata: [DONE]\n\n'));
        }
      },
    })), response);
  }
  return withLovableAiGatewayRunIdHeader(response, gateway, corsHeaders);
}
