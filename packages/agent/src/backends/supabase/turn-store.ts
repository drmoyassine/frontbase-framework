/**
 * backends/supabase/turn-store — the VERBATIM Supabase default for the
 * {@link TurnStore} port (DEC-101 stage 1). Every method here is the exact
 * builder chain the pre-fold core modules ran inline; the Supabase turn path
 * is byte-identical after the fold — same tables, same columns, same authority
 * per call. The authority split is baked at construction:
 *
 *   - `admin` (service role): interactions writes, agent_threads, failures,
 *     agent-profile resolution — everything these modules ran on the admin
 *     client before.
 *   - `userClient` (caller token): agent_memories + chat_attachments reads —
 *     caller-authority by design (DEC-084; the caller must only ever see its
 *     own rows, and RLS enforces it client-side too).
 *   - `historyReadClient` (optional): history replay reads when a host gives
 *     history its own client (app chat passes the caller client here).
 *     Fallback: userClient.
 *
 * Caller-authority ops invoked without their client THROW (fail-loud) rather
 * than silently escalating to admin — that would change RLS visibility under
 * the same API shape.
 *
 * `toTurnStore` is the additive-compat shim: core module functions accept
 * `SupabaseClient | TurnStore`; a raw client is wrapped here (admin-only —
 * exactly the authority those legacy call sites used), an existing store
 * passes through untouched. Builder-chain test stubs (message-store_test)
 * flow through the same wrap and drive the IDENTICAL chains on themselves.
 *
 * The `SupabaseClient` import is TYPE-ONLY (erased by dnt — no runtime dep;
 * same pattern as RunAgentTurnDeps). `mintUserToken` delegates to the existing
 * module fn (no drift).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { InteractionInsertRow, TouchedThreadRow, TurnStore, TurnStoreResult } from "../turn-store.ts";
// Fold modules import their port types from THIS module (their only store
// import) — re-export so the type travels with the default implementation.
export type { InteractionInsertRow, TouchedThreadRow, TurnStore, TurnStoreResult } from "../turn-store.ts";
import { mintUserToken as mintUserTokenViaGoTrue } from "../../mint-user-token.ts";

export interface SupabaseTurnStoreDeps {
  admin: SupabaseClient;
  /** Caller-token client (DEC-084 reads: agent_memories, chat_attachments). */
  userClient?: SupabaseClient;
  /** Dedicated history-read client; falls back to userClient. */
  historyReadClient?: SupabaseClient;
}

function requireClient(client: SupabaseClient | undefined, op: string): SupabaseClient {
  if (!client) {
    throw new Error(
      `turn-store: ${op} needs its caller-authority client — construct supabaseTurnStore({admin, userClient, historyReadClient?}) with it (never silently escalate to admin)`,
    );
  }
  return client;
}

export function supabaseTurnStore(deps: SupabaseTurnStoreDeps): TurnStore {
  const admin = deps.admin;

  return {
    // ── interactions ────────────────────────────────────────────────────
    // message-store.saveMessage (verbatim).
    async insertInteraction(row: InteractionInsertRow): Promise<TurnStoreResult<{ id: number }[]>> {
      return await admin.from("interactions").insert(row, { count: "exact" }).select("id");
    },

    // persistAssistantTurn checkpoint + persistApprovalResponses (verbatim —
    // both update sites never .select()).
    async updateInteractionRow(
      id: number,
      fields: Record<string, unknown>,
    ): Promise<TurnStoreResult<unknown[]>> {
      return await admin.from("interactions").update(fields).eq("id", id);
    },

    // message-store.getHistory (verbatim — historyReadClient ?? userClient).
    async selectHistoryRows(
      threadId: string,
      excludeIds: number[],
      maxMessages: number,
    ): Promise<TurnStoreResult<{ content: unknown; token_count: number | null }[]>> {
      const client = requireClient(deps.historyReadClient ?? deps.userClient, "selectHistoryRows");
      let query = client
        .from("interactions")
        .select("content, token_count")
        .eq("thread_id", threadId)
        .eq("interaction_type", "agent_chat");
      for (const id of excludeIds) {
        query = query.neq("id", id);
      }
      return await query
        .order("created_at", { ascending: false })
        .limit(maxMessages);
    },

    // run-agent-turn regenerate cleanup: last user row (verbatim).
    async selectLastUserRow(threadId: string): Promise<TurnStoreResult<{ id: number } | null>> {
      return await admin
        .from("interactions")
        .select("id")
        .eq("thread_id", threadId)
        .eq("interaction_type", "agent_chat")
        .eq("sender_type", "user")
        .order("id", { ascending: false })
        .limit(1)
        .maybeSingle();
    },

    // run-agent-turn regenerate cleanup: drop the assistant rows after it (verbatim).
    async deleteAssistantRowsAfter(
      threadId: string,
      afterId: number,
    ): Promise<TurnStoreResult<unknown[]>> {
      return await admin
        .from("interactions")
        .delete()
        .eq("thread_id", threadId)
        .eq("interaction_type", "agent_chat")
        .eq("sender_type", "assistant")
        .gt("id", afterId);
    },

    // approval-continuation.persistApprovalResponses (verbatim; limit is the
    // single caller's 5).
    async selectRecentAssistantRows(
      threadId: string,
      limit: number,
    ): Promise<TurnStoreResult<{ id: number; content: unknown }[]>> {
      return await admin
        .from("interactions")
        .select("id, content")
        .eq("thread_id", threadId)
        .eq("interaction_type", "agent_chat")
        .eq("sender_type", "assistant")
        .order("created_at", { ascending: false })
        .limit(limit);
    },

    // turn-budget.fetchTurnUsage user-turn count (verbatim; count carries it).
    async countUserTurns(
      contactId: number,
      profileId: string,
      sinceIso: string,
    ): Promise<TurnStoreResult<unknown[]>> {
      return await admin
        .from("interactions")
        .select("id", { count: "exact", head: true })
        .eq("entity_type", "contact")
        .eq("entity_id", contactId)
        .eq("interaction_type", "agent_chat")
        .eq("sender_type", "user")
        .eq("metadata->>source", "agent-runtime")
        .eq("metadata->>profile_id", profileId)
        .gte("created_at", sinceIso);
    },

    // turn-budget.fetchTurnUsage assistant-usage scan (verbatim; rows are
    // {usage} via PostgREST's metadata->usage projection).
    async selectAssistantUsageRows(
      contactId: number,
      profileId: string,
      sinceIso: string,
    ): Promise<TurnStoreResult<{ usage: unknown }[]>> {
      return await admin
        .from("interactions")
        .select("metadata->usage")
        .eq("entity_type", "contact")
        .eq("entity_id", contactId)
        .eq("interaction_type", "agent_chat")
        .eq("sender_type", "assistant")
        .eq("metadata->>source", "agent-runtime")
        .eq("metadata->>profile_id", profileId)
        .gte("created_at", sinceIso)
        .limit(2000);
    },

    // ── agent_threads ───────────────────────────────────────────────────
    // run-agent-turn thread touch. postgrest-js v2 puts count on the MUTATION
    // (`update(values, { count })` → Prefer: count=exact); the select() that
    // chains after a mutation takes columns ONLY. The old hand-cast
    // `.select("id", { count: "exact" })` silently dropped the option
    // (Prefer carried just return=representation, so the Content-Range parse
    // never ran and count stayed null — every existing thread read as "new",
    // a day-one no-op since 2026-08-03). The count now comes from the returned
    // rows, and the touched row's title rides along so the caller can tell a
    // first turn (title still null) from a later one. Its contact_id lets the
    // caller check that the thread is its own before writing to it.
    async touchThread(
      threadId: string,
    ): Promise<TurnStoreResult<TouchedThreadRow[]>> {
      const touched = await admin
        .from("agent_threads")
        .update({ updated_at: new Date().toISOString() }, { count: "exact" })
        .eq("id", threadId)
        .select("id, title, contact_id");
      if (touched.error) return touched as TurnStoreResult<TouchedThreadRow[]>;
      const rows = Array.isArray(touched.data)
        ? (touched.data as TouchedThreadRow[])
        : [];
      // count = the row witness, never the header parse.
      return { ...touched, count: rows.length } as TurnStoreResult<TouchedThreadRow[]>;
    },

    // First-message thread mint (verbatim).
    async insertThread(row: Record<string, unknown>): Promise<TurnStoreResult<unknown>> {
      return await admin.from("agent_threads").insert(row);
    },

    // Title/profile_id patches (`.is(col, null)` iff the column is named), and
    // the compare-and-swap guards of `whereEq`.
    async patchThread(
      threadId: string,
      fields: Record<string, unknown>,
      whereNullColumn?: string,
      whereEq?: Record<string, unknown>,
    ): Promise<TurnStoreResult<unknown>> {
      // Interpolated-identifier guard: fail closed BEFORE anything is built —
      // a caller must never see a half-built chain for a rejected column.
      for (const column of Object.keys(whereEq ?? {})) {
        if (!/^[a-z_]+$/.test(column)) {
          return { data: null, error: { message: `patchThread: invalid whereEq column ${JSON.stringify(column)}` } };
        }
      }
      let query = admin.from("agent_threads").update(fields).eq("id", threadId);
      if (whereNullColumn) query = query.is(whereNullColumn, null);
      // The guard value goes to .eq() UNCHANGED. PostgREST takes everything
      // after `eq.` as the value, verbatim — it does NOT strip double quotes
      // from it (only list elements of `in.(...)` are unquoted), so a quoted
      // form would compare against a title that contains quote characters and
      // never match. Measured on the project's gateway 2026-11-30: commas,
      // parentheses, quotes, backslashes, newlines and unicode all arrive as
      // themselves once postgrest-js has percent-encoded them (it also encodes
      // `;`, which the server would otherwise read as the end of the parameter).
      for (const [column, value] of Object.entries(whereEq ?? {})) {
        query = query.eq(column, value);
      }
      return await query;
    },

    // ── product_failures ────────────────────────────────────────────────
    // failure-store.writeFailure (verbatim).
    async insertFailure(row: Record<string, unknown>): Promise<TurnStoreResult<{ id: number }[]>> {
      return await admin.from("product_failures").insert(row).select("id");
    },

    // failure-store.resolveFailure (0.4.7): the same no-select update chain as
    // updateInteractionRow — one row, by the id writeFailure returned.
    async updateFailureRow(
      id: number,
      fields: Record<string, unknown>,
    ): Promise<TurnStoreResult<unknown[]>> {
      return await admin.from("product_failures").update(fields).eq("id", id);
    },

    // ── session reads (caller authority) ────────────────────────────────
    // run-agent-turn memories block (verbatim; limit 5 is the single caller's).
    async selectActiveMemories(
      contactId: number,
    ): Promise<TurnStoreResult<{ kind: string; content: string }[]>> {
      const client = requireClient(deps.userClient, "selectActiveMemories");
      return await client
        .from("agent_memories")
        .select("kind, content")
        .eq("owner_contact_id", contactId)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(5);
    },

    // run-agent-turn chat_attachments staging front-door (verbatim pair —
    // re-key pending rows, then list staged; both await inside the caller's
    // one try/catch).
    async stageChatAttachments(
      authUserId: string,
      threadId: string,
    ): Promise<TurnStoreResult<{ id: string | number; file_name: string }[]>> {
      const client = requireClient(deps.userClient, "stageChatAttachments");
      if (threadId) {
        await client
          .from("chat_attachments")
          .update({ thread_id: threadId })
          .eq("thread_id", `pending-${authUserId}`);
      }
      return await client
        .from("chat_attachments")
        .select("id, file_name")
        .eq("thread_id", threadId)
        .eq("status", "staged")
        .order("created_at", { ascending: false })
        .limit(20);
    },

    // ── agent-profile resolution ────────────────────────────────────────
    // agent-profile.resolveAgentProfile (verbatim rpc + args).
    async rpcResolveProfileId(params: {
      p_auth_user_id: string;
      p_contact_id: number | null;
      p_channel: string;
    }): Promise<TurnStoreResult<unknown>> {
      return await admin.rpc("resolve_agent_profile", {
        p_auth_user_id: params.p_auth_user_id,
        p_contact_id: params.p_contact_id,
        p_channel: params.p_channel,
      });
    },

    // agent-profile.resolveAgentProfile (verbatim embed list — two FKs point at
    // llm_accounts, so all three embeds name their constraint).
    async selectProfileRow(profileId: string): Promise<TurnStoreResult<Record<string, unknown> | null>> {
      return await admin
        .from("agent_profiles")
        .select(
          "*, llm_account:llm_accounts!agent_profiles_llm_account_id_fkey(*), vision_llm_account:llm_accounts!agent_profiles_vision_llm_account_id_fkey(*), fallback_llm_account:llm_accounts!agent_profiles_fallback_llm_account_id_fkey(*), tools:agent_profile_tools(tool_name, enabled, scope, active_when), system_prompt_template, context_config, objectives, guardrails, static_context",
        )
        .eq("id", profileId)
        .maybeSingle();
    },

    async selectGlobalSkills(): Promise<TurnStoreResult<Record<string, unknown>[]>> {
      return await admin
        .from("agent_skills")
        .select("name, slug, description")
        .eq("is_active", true)
        .eq("status", "active")
        .eq("scope", "global");
    },

    async selectProfileSkills(profileId: string): Promise<TurnStoreResult<Record<string, unknown>[]>> {
      return await admin
        .from("agent_profile_skills")
        .select("active_when, skill:agent_skills(name, slug, description)")
        .eq("profile_id", profileId)
        .eq("enabled", true)
        // Only ACTIVE skills enter prompts — same gate as selectGlobalSkills.
        // Without the embed filter a draft/archived skill still attached to the
        // profile reached the prompt (the global query always filtered it).
        .eq("skill.is_active", true)
        .eq("skill.status", "active");
    },

    async selectProfileSubagents(profileId: string): Promise<TurnStoreResult<Record<string, unknown>[]>> {
      return await admin
        .from("agent_profile_subagents")
        .select(
          "subagent_profile_id, description_override, deadline_ms, max_steps, subagent:agent_profiles!subagent_profile_id(slug, tool_label, tool_description, expose_as_tool)",
        )
        .eq("profile_id", profileId)
        .eq("enabled", true);
    },

    async selectProfileExternalTools(profileId: string): Promise<TurnStoreResult<Record<string, unknown>[]>> {
      return await admin
        .from("agent_profile_external_tools")
        .select("tool:agent_external_tools(*)")
        .eq("profile_id", profileId)
        .eq("enabled", true);
    },

    // resolveVisionAccount / resolveFallbackAccount (verbatim).
    async selectAppSetting(key: string): Promise<TurnStoreResult<{ value?: unknown } | null>> {
      return await admin.from("app_settings").select("value").eq("key", key).maybeSingle();
    },

    async selectLlmAccount(accountId: string): Promise<TurnStoreResult<Record<string, unknown> | null>> {
      return await admin
        .from("llm_accounts")
        .select("*")
        .eq("id", accountId)
        .eq("is_active", true)
        .maybeSingle();
    },

    // ── AUTH seam ───────────────────────────────────────────────────────
    // Delegates to the ONE GoTrue minting implementation (no drift).
    mintUserToken: (authUserId: string) => mintUserTokenViaGoTrue(admin, authUserId),
  };
}

/**
 * Additive-compat normalize: a raw Supabase client is wrapped as an
 * admin-only store (exactly the authority the legacy call sites used); an
 * existing TurnStore passes through untouched, so a host-supplied store keeps
 * its full authority split and backend identity.
 */
export function toTurnStore(client: SupabaseClient | TurnStore): TurnStore {
  if ("insertInteraction" in client && typeof client.insertInteraction === "function") {
    return client as TurnStore;
  }
  return supabaseTurnStore({ admin: client as SupabaseClient });
}
