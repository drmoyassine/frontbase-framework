/**
 * TASK-231 phase 2 (DEC-093): the agent-turn HTTP handler, host-agnostic.
 *
 * Extracted VERBATIM from agent-runtime/index.ts so the SAME request handling
 * runs on Supabase Edge AND in the Docker service (services/agent-runtime/):
 * bearer JWT → auth.getClaims (calls Supabase Auth directly — no gateway
 * dependency), zod validation (20k char cap, trigger semantics), approval/
 * regenerate detection, contact-vs-admin authorization, server-side access
 * hydration, then delegation to the shared runAgentTurn core.
 *
 * The Supabase gateway concerns (verify_jwt, apikey header) are NOT here —
 * hosts that have a gateway keep their front-line checks; hosts that don't
 * rely on the in-handler getClaims validation, which was already the
 * load-bearing check.
 */
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { collectApprovalResponses, isApprovalContinuation } from "./approval-continuation.ts";
import { getCallerAuth } from "./kernel/consumer-config.ts";
import { envGet } from "./kernel/env.ts";
import { runAgentTurn } from "./run-agent-turn.ts";

export const AGENT_TURN_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const FilePartSchema = z.object({
  type: z.literal("file"),
  filename: z.string().optional(),
  mediaType: z.string().optional(),
  url: z.string(),
});

// TASK-215 (AC-13): a giant paste goes straight to the model otherwise — cap
// text parts server-side so the client maxlength is only the happy-path guard.
const MAX_TEXT_CHARS = 20_000;

const TextPartSchema = z.object({
  type: z.literal("text"),
  text: z.string().max(
    MAX_TEXT_CHARS,
    `Message is too long — text is limited to ${MAX_TEXT_CHARS.toLocaleString("en-US")} characters.`,
  ),
});

const UIMessageSchema = z.object({
  id: z.string().optional(),
  role: z.enum(["user", "assistant", "system"]),
  content: z
    .string()
    .max(
      MAX_TEXT_CHARS,
      `Message is too long — text is limited to ${MAX_TEXT_CHARS.toLocaleString("en-US")} characters.`,
    )
    .or(z.array(z.any()))
    .optional(),
  parts: z.array(z.union([TextPartSchema, FilePartSchema, z.record(z.any())])).optional(),
  createdAt: z.union([z.string(), z.date()]).optional(),
});

const ContextSchema = z.object({
  path: z.string().optional(),
  url: z.string().optional(),
  // Caller's IANA timezone (sent by the browser) — used to format the current date/time in the
  // user's locale and inject it into the system prompt (LLMs have no inherent sense of "today").
  timezone: z.string().optional(),
  label: z.string().optional(),
  entity_type: z.string().optional(),
  entity_id: z.union([z.string(), z.number()]).optional(),
  entity_label: z.string().optional(),
  entity_meta: z.record(z.any()).optional(),
  // Viewed entity's org + the caller's own org (forward-looking: link_document scoping).
  entity_org_id: z.number().nullable().optional(),
  // TASK-004: client-side can_write_document_for pre-check (advisory only —
  // RLS stays the write authority). false suppresses doomed link_document
  // proposals in the viewing prompt block.
  can_write_documents: z.boolean().optional(),
  filter_summary: z.string().optional(),
  user_contact_type: z.string().optional(),
  user_org_id: z.number().nullable().optional(),
  user_capabilities: z.array(z.string()).optional(),
  user_scope_kind: z.string().optional(),
  user_scope_dimensions: z.array(z.string()).optional(),
  user_roles: z.array(z.string()).optional(),
  selection: z
    .object({
      entityType: z.string(),
      selectedIds: z.array(z.union([z.string(), z.number()])),
      summaries: z.array(
        z.object({
          id: z.union([z.string(), z.number()]),
          label: z.string(),
          meta: z.record(z.any()).optional(),
        }),
      ),
    })
    .optional(),
  // Scanned PDFs whose text is still being extracted via in-browser OCR (client-side state).
  // Surfaced into the system prompt so the agent can answer status questions mid-turn.
  document_processing: z
    .array(
      z.object({
        filename: z.string(),
        docId: z.number().optional(),
      }),
    )
    .optional(),
}).optional();

const RequestSchema = z.object({
  contact_id: z.number().int().positive(),
  channel: z.string().default("app_chat"),
  thread_id: z.string().optional(),
  profile_id: z.string().uuid().optional(),
  messages: z.array(UIMessageSchema).min(1),
  context: ContextSchema,
  dry_run: z.boolean().optional(),
  // AI SDK transport fields (DefaultChatTransport puts trigger + messageId in
  // the body). trigger="regenerate-message" marks a Regenerate click (TASK-211):
  // the last uiMessage is the EXISTING user message re-sent, not a new turn.
  trigger: z.enum(["submit-message", "regenerate-message"]).optional(),
  messageId: z.string().optional(),
  // 0.4.1: the app-chat client sends its SESSION REFRESH token so a long turn
  // can renew an expired access token via the anon-key refresh grant — the
  // GoTrue admin mint lane 401s on projects with legacy keys disabled, so
  // without this withSessionRenewal could never renew. Body-scoped and
  // optional: it is only threaded into the turn's renewer (never persisted,
  // never logged), and headless channels omit it, keeping the mint fallback.
  refresh_token: z.string().optional(),
});

export interface AgentTurnHttpOptions {
  corsHeaders?: Record<string, string>;
  /** Read once per request. On Supabase Edge these come from function env. */
  env?: {
    supabaseUrl: string;
    anonKey: string;
    serviceKey: string;
    lovableApiKey: string;
    agentContactId: string;
  };
}

export async function handleAgentTurnRequest(
  req: Request,
  opts: AgentTurnHttpOptions = {},
): Promise<Response> {
  const corsHeaders = opts.corsHeaders ?? AGENT_TURN_CORS_HEADERS;
  const jsonResp = (status: number, payload: unknown) =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResp(405, { error: "Method not allowed" });
  }

  const envRead = () => opts.env ?? {
    supabaseUrl: envGet("SUPABASE_URL") ?? "",
    anonKey: envGet("SUPABASE_ANON_KEY") ?? envGet("SUPABASE_PUBLISHABLE_KEY") ?? "",
    serviceKey: envGet("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    lovableApiKey: envGet("AGENT_TEXT_MODEL_API_KEY") ?? envGet("LOVABLE_API_KEY") ?? "",
    agentContactId: envGet("AGENT_CONTACT_ID") ?? "",
  };
  const { supabaseUrl: SUPABASE_URL, anonKey: ANON_KEY, serviceKey: SERVICE_KEY, lovableApiKey: LOVABLE_API_KEY, agentContactId: AGENT_CONTACT_ID } = envRead();

  // No LOVABLE_API_KEY gate here: it is only consumed when a profile actually
  // routes through the Lovable AI gateway (agent-profile.ts fails fast with a
  // clear config error in that case). Profiles on openai_compatible accounts
  // (zai, OpenAI, custom gateways) never touch it — the old http-level gate
  // 500'd every turn on hosts that simply didn't set the key.

  // ---- Authenticate caller ----
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return jsonResp(401, { error: "Missing authorization header" });
  }

  const token = authHeader.slice("Bearer ".length);
  const authClient = createClient(SUPABASE_URL, ANON_KEY);
  const { data: claimsData, error: claimsError } = await authClient.auth.getClaims(token);
  if (claimsError || !claimsData?.claims?.sub) {
    return jsonResp(401, { error: "Invalid or expired token" });
  }
  const authUserId = claimsData.claims.sub as string;

  // ---- Validate body ----
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonResp(400, { error: "Invalid JSON body" });
  }

  const parsed = RequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    // Surface the size-cap message as the error itself, not buried in zod details.
    const tooBig = parsed.error.issues.find(
      (i) => i.code === "too_big" && typeof i.message === "string" && i.message.includes("limited to"),
    );
    if (tooBig) {
      return jsonResp(400, { error: tooBig.message });
    }
    return jsonResp(400, { error: "Validation failed", details: parsed.error.flatten() });
  }
  const {
    contact_id,
    channel,
    thread_id,
    profile_id,
    messages: uiMessages,
    context,
    refresh_token,
  } = parsed.data;

  // ---- TASK-204 (AC-03): approval continuation detection ----
  // addToolApprovalResponse on the client fires a follow-up request whose LAST
  // message is the assistant message holding approval-responded chips — not a
  // new user turn. Fold the decision into server history and continue the turn
  // instead of persisting a duplicate user message.
  const approvalResponses = collectApprovalResponses(
    uiMessages as unknown as { role?: string; parts?: unknown }[],
  );
  const isApprovalTurn = isApprovalContinuation(
    uiMessages as unknown as { role?: string; parts?: unknown }[],
    approvalResponses,
  );

  // ---- TASK-211 (AC-09): regenerate detection ----
  // useChat's regenerate() re-sends the conversation with the trailing assistant
  // message removed, so the last uiMessage is the SAME user message as before.
  // Persisting it again would duplicate the user row; the replaced assistant
  // rows are deleted so the one-answer-per-turn invariant survives reloads.
  const isRegenerateTurn =
    parsed.data.trigger === "regenerate-message" && !isApprovalTurn;

  // Service-role client for trusted runtime operations (message persistence, etc.)
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  // User-scoped client for authorization checks — forwards the caller's JWT so
  // auth.uid()-based functions (is_internal_admin, has_capability) resolve correctly.
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  // ---- Authorize (TASK-245 S4): the caller-authorization POLICY is consumer
  // config (contacts table, is_internal_admin/get_my_access RPCs, lead-as-self
  // identity rule — registered via configureCallerAuth at pack load). The
  // kernel owns only the CallerAuthInput/Verdict contract; a host that never
  // imported the consumer's pack fails LOUDLY instead of authorizing nobody.
  const authorizeCaller = getCallerAuth();
  if (!authorizeCaller) {
    console.error(
      "[agent-turn] no caller-authorization hook registered — did the entrypoint import the consumer's tool pack?",
    );
    return jsonResp(500, { error: "Agent runtime misconfigured: no caller authorization registered" });
  }
  const auth = await authorizeCaller({
    admin,
    userClient,
    authUserId,
    contactId: contact_id,
    agentContactId: AGENT_CONTACT_ID ? Number(AGENT_CONTACT_ID) : null,
  });
  if (!auth.ok) {
    return jsonResp(auth.status, { error: auth.error });
  }
  const { contactRow, callerAccess, isInternalAdmin, agentContactId } = auth;
  // ---- TASK-200 (DEC-085): the turn core is shared with the headless
  // channel executor — everything below the request plumbing lives in
  // _shared/run-agent-turn.ts, extracted verbatim (prompt snapshots are the
  // byte-stability gate).
  return runAgentTurn({
    req,
    admin,
    userClient,
    token,
    authUserId,
    contactId: contact_id,
    contactRow: contactRow,
    callerAccess,
    isInternalAdmin,
    agentContactId,
    channel,
    threadId: thread_id,
    profileId: profile_id ?? null,
    context,
    messages: uiMessages,
    approvalResponses,
    isApprovalTurn,
    isRegenerateTurn,
    dryRun: parsed.data.dry_run === true,
    // The AI SDK transport's messageId — the exact retry key for the
    // user-row double-submit guard in runAgentTurn (was parsed but dropped).
    clientMessageId: parsed.data.messageId ?? null,
    // 0.4.1 refresh-token session renewal: the caller's refresh token rides
    // the request body; supabaseUrl + anonKey arm the anon-key refresh grant
    // (the GoTrue admin mint lane 401s on legacy-key-disabled projects).
    refreshToken: refresh_token,
    supabaseUrl: SUPABASE_URL,
    anonKey: ANON_KEY,
    lovableApiKey: LOVABLE_API_KEY,
    corsHeaders,
    jsonResp,
  });
}
