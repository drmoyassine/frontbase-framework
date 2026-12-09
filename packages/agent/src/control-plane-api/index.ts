/**
 * @drmoyassine/agent-kernel/control-plane-api — the control plane over HTTP.
 *
 * One function answers every route:
 *
 *   const store = supabaseControlPlaneStore({ caller, client, turnStore });
 *   return await handleControlPlaneRequest(request, { store, corsHeaders });
 *
 * The router knows HTTP and the definition contract and nothing else. It
 * reaches the database only through the `ControlPlaneStore` port, so the same
 * router serves an in-memory store in a test and a Supabase store behind an
 * edge function. The host does two things before it: it settles WHO is
 * calling (a login, or a consumer key in `x-api-key`), and it builds the
 * store for that answer.
 *
 *   handleControlPlaneRequest   never throws; a route table is in router.ts
 *   supabaseControlPlaneStore   the port over a Supabase client (two doors:
 *                               as the caller, or as a consumer key)
 *   createMemoryStore           the port answered from memory (tests, examples)
 *   parseAgentDefinition, compileKernel, …  come from `../control-plane`
 *
 * Nothing in this folder takes a dependency or a runtime: a `Request`, a
 * `Response` and a shape of two methods are all it needs.
 */
export { CATALOG_MAX, MAX_BODY_BYTES, etagMatches, handleControlPlaneRequest, revisionETag } from "./router.ts";
export { createMemoryStore, type MemoryStore } from "./memory-store.ts";
export { UnknownSkillError, slugsToResolve, withSkillIds } from "./skills.ts";
export type { ControlPlaneClient, ControlPlaneReads, PostgrestAnswer, SupabaseControlPlaneDeps } from "./supabase-store.ts";
export { supabaseControlPlaneStore } from "./supabase-store.ts";
export { API_PREFIX } from "./types.ts";
export type {
  AgentListing,
  Caller,
  ControlPlaneDeps,
  ControlPlaneStore,
  ControlScope,
  ErrorBody,
  RevisionListing,
  SaveExpectation,
  Saved,
  StoredAgent,
  StoreResult,
  StoreStatus,
} from "./types.ts";
