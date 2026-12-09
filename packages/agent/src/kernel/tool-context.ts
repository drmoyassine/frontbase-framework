/**
 * Kernel tool-execution context types (TASK-245 phase 1, seam S2).
 *
 * `_shared/kernel/` is the core/domain boundary: EVERYTHING in this directory
 * must stay domain-free (DEC-103). These types are the kernel's tool
 * abstraction — the domain pack (crm-tools and friends) implements tools
 * against them; the kernel never imports the pack.
 *
 * Moved verbatim from crm-tools/helpers.ts (which is now a re-export shim so
 * the 44 tool modules keep importing "./helpers.ts" unchanged).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ZodTypeAny } from "zod";
import type { Lane } from "./lane.ts";

/**
 * Per-turn session facts surfaced into the agent's system prompt — the things the
 * model cannot derive on its own but every turn (including sub-agents) needs:
 *  - `now`: the authoritative current date/time, pre-formatted in the caller's
 *    timezone (LLMs have no inherent sense of "today").
 *  - `document_processing`: scanned docs whose text is still being extracted via
 *    in-browser OCR while the user's actual message is held client-side.
 * Built once per turn by agent-runtime and carried on {@link ToolCtx} so
 * {@link invokeSubAgent} propagates it to sub-agents unchanged.
 */
export interface SessionContext {
  /** Pre-formatted current date/time (server clock, caller's timezone). */
  now: string;
  /** IANA timezone used to format `now`, for display only. */
  timezone?: string;
  /** Scanned docs currently being read via in-browser OCR (held client-side). */
  document_processing?: { filename: string; docId?: number }[];
  /**
   * DEC-084: the caller's active cross-thread memories (cap 5, fetched at turn
   * start under the caller's JWT — RLS is the read authority). Rendered into
   * the system prompt so every thread starts warm; inherited by sub-agents.
   */
  memories?: { kind: string; content: string }[];
  /**
   * Staging front-door (bug-1 fix): attachments staged in THIS thread's
   * private bucket prefix but not yet filed to a client record
   * (chat_attachments status='staged', cap 20, read under the caller's JWT).
   * The prompt block asks the model to file them via
   * file_staged_object_as_document once the client record exists.
   */
  unfiled_attachments?: { attachment_id: string; file_name: string }[];
}

export interface ToolCtx {
  token: string;
  userId?: string;
  email?: string;
  /** Agent channel in play (e.g. app_chat, lead_portal_chat). */
  channel?: string;
  /**
   * ROADMAP-003 / TASK-002: what the caller is LOOKING AT when the turn starts
   * (entity_type from the request context, route = the page path). Consumed by
   * buildToolset to drop tools whose agent_profile_tools.active_when gate does
   * not match. Absent on channels without a viewing surface (headless turns).
   * TASK-003: entityId/entityOrgId ride along so link_document can propose the
   * viewed entity's scope (the gate itself still reads only entityType/route).
   */
  viewing?: {
    entityType?: string | null;
    route?: string | null;
    entityId?: string | number | null;
    entityOrgId?: number | null;
  };
  /** The caller's own org_id (from the request's user_org_id) — the resolver's
   *  uploader-org fallback for link_document. */
  userOrgId?: number | null;
  /** Active agent thread, if any. */
  threadId?: string | null;
  /**
   * Typed lane identity (0.4.8): derived ONCE at turn start from the thread
   * key by {@link isInteractiveThreadKey} (kernel/lane.ts) — uuid keys are
   * "interactive" (the chat surface, where approval cards live), every pseudo
   * key ('task-N' runner keys, channel keys, composite fallbacks) is
   * "headless". Carried on BOTH ToolCtx and PromptContext; sub-agents inherit
   * it (invokeSubAgent spreads ctx and rebuilds the child PromptContext from
   * it). Consumers gate lane-dependent behavior on this typed field instead of
   * re-deriving thread-key shapes.
   */
  lane?: Lane;
  /** Resolved contact id of the caller (for attribution). */
  contactId?: number | null;
  /** The active agent profile id (for profile-scoped lookups, e.g. get_skill). */
  profileId?: string | null;
  /** Sub-agent recursion depth (0 = top-level orchestrator). Bounds nested agent chains. */
  recursionDepth?: number;
  /** Service-role client, for tools that must read internal config regardless of the caller's RLS (e.g. get_skill reads skill bodies). */
  admin?: SupabaseClient;
  /** Resolved caller info (hydrated by agent-runtime) so sub-agents get the real caller, not a stub. */
  caller?: Record<string, unknown>;
  /**
   * Turn-wide sub-agent invocation counter (shared by reference across the
   * orchestrator and all nested sub-agents). Bounds how many sub-agent runs a
   * single streamed turn can spawn. Initialized by agent-runtime per turn.
   */
  subagentCalls?: { count: number };
  /** Per-turn session facts (date/time + in-flight docs). Propagated to sub-agents and
   *  consumed by resolveSystemPrompt so the date/doc prompt is built in ONE place. */
  session?: SessionContext;
  /**
   * TASK-231 (DEC-093): the turn deadline signal. buildToolset races every
   * tool execute against it so in-flight fetches settle at the deadline
   * instead of hanging past the platform kill (which erased whole turns —
   * live 2026-09-09). Absent on hosts that don't set a deadline.
   */
  turnAbortSignal?: AbortSignal;
  /**
   * TASK-235: session renewal for long turns. A turn can outlive the caller's
   * ~1h access token; withSessionRenewal calls this on the first expired-token
   * tool error, swaps ctx.token, and re-runs the tool once (DEC-085 minting —
   * a fresh token for the SAME user, never elevated). Absent = no renewal
   * (headless anon-authority turns; tests).
   */
  renewSession?: () => Promise<string | null>;
}

export interface ToolResult {
  content?: { type: "text"; text: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}

export interface CrmTool {
  name: string;
  title: string;
  description: string;
  inputSchema: ZodTypeAny;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  run: (input: Record<string, unknown>, ctx: ToolCtx) => Promise<ToolResult>;
}

export type SchemaColumn = { name: string; type: string; fk?: string; note?: string };
export type TableSchema = { table: string; columns: readonly SchemaColumn[] };
