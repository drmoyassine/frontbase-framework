/**
 * backends/turn-store — DEC-101 stage 1, the TURN-PATH DATA PORT.
 *
 * Every DB site on the agent turn path (message persistence, history replay,
 * turn budget, thread touch/title, failure capture, approval persist, profile
 * resolution, session reads) goes through this named-operation port instead of
 * driving a raw backend client. The contract mirrors the channels/ idiom:
 * operations return channels-style `PromiseLike<{ data, error }>` results with
 * RAW ROWS — all post-processing (mapping, fallbacks, dedupe, budget sums,
 * filterActiveSkills, trimHistoryForReplay) stays in the core modules, so a
 * second backend cannot change turn semantics, only row transport.
 *
 * The verbatim Supabase implementation is the DEFAULT: `supabaseTurnStore()`
 * in backends/supabase/turn-store.ts extracts the exact builder chains these
 * modules ran inline before the fold — the Supabase path is byte-identical.
 * The authority split (which client a read runs under) is baked at
 * construction: admin-authority ops (interactions writes, profile reads,
 * failures) and caller-authority ops (memories, chat_attachments, history
 * replay when a dedicated read client is configured) keep their client.
 *
 * Stage-1 honest limitations (documented in the plan):
 *   - AUTH seam: `mintUserToken` is an OPTIONAL slice. Backends without a
 *     GoTrue-equivalent implement it via {@link stubMintUserToken} — it logs
 *     `auth_backend_unsupported` once per call and returns null, so the turn
 *     degrades to non-renewing (the pre-TASK-235 behavior), never escalates.
 *   - Consumer-entity surfaces (`selectEntityFields`, `stageChatAttachments`)
 *     are OPTIONAL slices: consumer tables (provider entity tables,
 *     chat_attachments) are not part of the 30-table kernel twin. Absent
 *     slice = the turn skips that block, exactly like today's non-fatal
 *     catch paths.
 *   - Tools stay bound to the Supabase stack (ToolCtx.admin is a
 *     SupabaseClient); runAgentTurn disables the consumer toolset when no
 *     admin client exists rather than passing a lie down into tools.
 *
 * This file is TYPE-ONLY (plus the console-only stub) — no backend imports,
 * keeping the kernel boundary clean.
 */

/** channels-style structural result — NOT a structural Promise: supabase-js
 * builders are thenables without .catch/.finally, so ports await them but
 * never chain promise combinators on the builder itself. */
export interface TurnStoreResult<T> {
  data: T | null;
  /** `code` is the PostgreSQL SQLSTATE where the backend has one (the Supabase
   *  backend passes PostgREST's; the libsql backend maps SQLite's constraint
   *  errors onto the matching states). */
  error: { message: string; code?: string } | null;
  count?: number | null;
}

/** One row of {@link TurnStore.touchThread}'s witness. */
export interface TouchedThreadRow {
  id: string;
  title: string | null;
  /** The contact the thread belongs to; absent when a store cannot read it. */
  contact_id?: number | null;
}

/** Raw interactions row handed to {@link TurnStore.insertInteraction}. The
 * module owns the row shape (message-store.ts); the port carries it verbatim. */
export type InteractionInsertRow = Record<string, unknown>;

/**
 * The turn-path data port. Each method is ONE named operation extracted
 * verbatim from the pre-fold module bodies (see supabaseTurnStore for the
 * chain-for-chain Supabase rendering).
 */
export interface TurnStore {
  // ── interactions (admin authority) ─────────────────────────────────────
  /** message-store.saveMessage's insert: `.insert(row, {count:"exact"}).select("id")`. */
  insertInteraction(row: InteractionInsertRow): PromiseLike<TurnStoreResult<{ id: number }[]>>;
  /** Checkpoint/approval content updates: `.update(fields).eq("id", id)`. */
  updateInteractionRow(id: number, fields: Record<string, unknown>): PromiseLike<TurnStoreResult<unknown[]>>;
  /** History replay read: thread+agent_chat filter, one neq per excluded id,
   * newest-first, limited. Runs under the dedicated history read client when
   * the store was constructed with one (app chat: the caller client). */
  selectHistoryRows(
    threadId: string,
    excludeIds: number[],
    maxMessages: number,
  ): PromiseLike<TurnStoreResult<{ content: unknown; token_count: number | null }[]>>;
  /** TASK-211 regenerate: newest user row of the thread (maybeSingle). */
  selectLastUserRow(threadId: string): PromiseLike<TurnStoreResult<{ id: number } | null>>;
  /** TASK-211 regenerate: delete the assistant rows after the last user row. */
  deleteAssistantRowsAfter(threadId: string, afterId: number): PromiseLike<TurnStoreResult<unknown[]>>;
  /** Approval persist: the 5 newest assistant rows' (id, content). */
  selectRecentAssistantRows(
    threadId: string,
    limit: number,
  ): PromiseLike<TurnStoreResult<{ id: number; content: unknown }[]>>;
  /** TASK-202: user-turn count in the rolling window (head:true count). */
  countUserTurns(
    contactId: number,
    profileId: string,
    sinceIso: string,
  ): PromiseLike<TurnStoreResult<unknown[]>>;
  /** TASK-202: assistant rows' metadata->usage in the rolling window. */
  selectAssistantUsageRows(
    contactId: number,
    profileId: string,
    sinceIso: string,
  ): PromiseLike<TurnStoreResult<{ usage: unknown }[]>>;

  // ── agent_threads (admin authority) ────────────────────────────────────
  /** Thread touch: `.update({updated_at: now}, {count:"exact"}).eq("id", id).select("id, title")`.
   *  The returned rows are the existence witness — count = rows.length (NEVER a
   *  header-parsed count: postgrest-js v2 puts count on the mutation; the
   *  chained select() takes columns only, so the old
   *  `.select("id", {count})` cast was a silent no-op and every existing thread
   *  read as "new"). Count drives the threadWasCreated decision; the touched
   *  row's null title drives the one-LLM-title gate (first turn only), and its
   *  contact_id tells the caller whether the thread is the caller's own. */
  touchThread(threadId: string): PromiseLike<TurnStoreResult<TouchedThreadRow[]>>;
  /** First-message thread mint (row carries id/contact/profile/title/status). */
  insertThread(row: Record<string, unknown>): PromiseLike<TurnStoreResult<unknown>>;
  /** Conditional thread patch: `.update(fields).eq("id", id)` plus one
   *  `.is(column, null)` when whereNullColumn is given, plus one
   *  `.eq(column, value)` per `whereEq` entry (a compare-and-swap: the patch
   *  lands only while those columns still hold the given values). */
  patchThread(
    threadId: string,
    fields: Record<string, unknown>,
    whereNullColumn?: string,
    whereEq?: Record<string, unknown>,
  ): PromiseLike<TurnStoreResult<unknown>>;

  // ── product_failures (admin authority) ─────────────────────────────────
  /** failure-store.writeFailure's insert: `.insert(row).select("id")`. */
  insertFailure(row: Record<string, unknown>): PromiseLike<TurnStoreResult<{ id: number }[]>>;
  /** OPTIONAL kernel-auto resolution slice (0.4.7): `.update(fields).eq("id", id)`
   *  on a failure row whose id THIS turn's writeFailure returned — the
   *  agent_model/streamText 429 class that recovers on the TASK-205 fallback.
   *  Absent slice = the resolution skips and the row stays open, exactly the
   *  pre-0.4.7 behavior (never a turn failure). */
  updateFailureRow?(id: number, fields: Record<string, unknown>): PromiseLike<TurnStoreResult<unknown[]>>;

  // ── session reads (caller authority — userClient, baked at construction) ──
  /** DEC-084: the caller's active cross-thread memories, newest first (limit 5). */
  selectActiveMemories(contactId: number): PromiseLike<TurnStoreResult<{ kind: string; content: string }[]>>;
  /** OPTIONAL staging front-door: re-key `pending-<uid>` rows onto the thread,
   *  then list this thread's staged attachments. Consumer table — absent on
   *  backends that don't ship the staging machinery. */
  stageChatAttachments?(
    authUserId: string,
    threadId: string,
  ): PromiseLike<TurnStoreResult<{ id: string | number; file_name: string }[]>>;

  // ── agent-profile resolution (admin authority) ─────────────────────────
  /** Profile discovery when no explicit profile id rides the request. */
  rpcResolveProfileId(params: {
    p_auth_user_id: string;
    p_contact_id: number | null;
    p_channel: string;
  }): PromiseLike<TurnStoreResult<unknown>>;
  /** The profile row with its three llm_accounts embeds + tool junction. */
  selectProfileRow(profileId: string): PromiseLike<TurnStoreResult<Record<string, unknown> | null>>;
  selectGlobalSkills(): PromiseLike<TurnStoreResult<Record<string, unknown>[]>>;
  selectProfileSkills(profileId: string): PromiseLike<TurnStoreResult<Record<string, unknown>[]>>;
  selectProfileSubagents(profileId: string): PromiseLike<TurnStoreResult<Record<string, unknown>[]>>;
  selectProfileExternalTools(profileId: string): PromiseLike<TurnStoreResult<Record<string, unknown>[]>>;
  /** app_settings single-key read (vision/fallback account pointers). */
  selectAppSetting(key: string): PromiseLike<TurnStoreResult<{ value?: unknown } | null>>;
  /** Active llm_accounts row by id. */
  selectLlmAccount(accountId: string): PromiseLike<TurnStoreResult<Record<string, unknown> | null>>;

  // ── OPTIONAL slices ────────────────────────────────────────────────────
  /** OPTIONAL consumer-entity read for the viewing prompt block
   *  (`.from(table).select(columns).eq("id", id).maybeSingle()`). Absent on
   *  backends that don't ship the consumer entity tables — the block skips,
   *  exactly like today's non-fatal catch. */
  selectEntityFields?(
    table: string,
    columns: string,
    id: number,
  ): PromiseLike<TurnStoreResult<Record<string, unknown> | null>>;
  /** OPTIONAL AUTH-seam slice: mint a session token for the SAME auth user.
   *  Backends without an auth provider implement {@link stubMintUserToken}. */
  mintUserToken?(authUserId: string): Promise<string | null>;
}

/**
 * The honest AUTH-seam stub (DEC-101 stage 1): log once per attempt, return
 * null. The turn degrades to non-renewing session renewal — never escalates,
 * never fakes success.
 */
export function stubMintUserToken(backendLabel: string): (authUserId: string) => Promise<string | null> {
  return async () => {
    console.warn(
      `[turn-store] auth_backend_unsupported: ${backendLabel} has no AUTH seam — session renewal unavailable (DEC-101 stage 1)`,
    );
    return null;
  };
}
