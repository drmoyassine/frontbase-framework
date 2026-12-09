/**
 * control-plane-api/router — the control plane over HTTP (DEC-011).
 *
 * One function, `handleControlPlaneRequest(request, deps)`: it takes a Web
 * `Request` and answers a Web `Response`, and it reaches the database only
 * through a {@link ControlPlaneStore}. So the same router serves an in-memory
 * store in a test and a Supabase store behind an edge function.
 *
 *   GET    /control/v1/agents                          the agents the caller may see
 *   GET    /control/v1/agents/{slug}                   one agent as a definition; ETag = its revision
 *   PUT    /control/v1/agents/{slug}                   save a definition → one transaction, one revision
 *   POST   /control/v1/agents/{slug}/rollback          { revision } → write an earlier revision back
 *   GET    /control/v1/agents/{slug}/resolved          ?target=kernel|workspace|visitor|prompt → bundle + report
 *   POST   /control/v1/agents/{slug}/render            { variables } → prompt + report
 *   GET    /control/v1/revisions/{slug}                the agent's history
 *   GET    /control/v1/catalog[?consumer=…]            what a consumer can grant
 *   PUT    /control/v1/catalog                         { entries } → a consumer mirrors its tools
 *
 * Five rules hold on every route:
 *
 *   - The router never throws. A fault inside it is a 500 with a sentence,
 *     and nothing about the fault reaches the caller.
 *   - A refusal says why and what to do next, in `error.message`, under a
 *     stable `error.code`.
 *   - Nothing is written that did not validate. A definition goes through
 *     `parseAgentDefinition` first; every problem comes back with its path.
 *   - A save is one transaction. The caller states the revision it read
 *     (`If-Match`); if the agent moved on, the save is refused with 409 and
 *     nothing is written.
 *   - The caller is who the host says it is. The router does not authenticate.
 */
import {
  compileKernel,
  compilePrompt,
  compileVisitor,
  compileWorkspace,
  MissingVariablesError,
} from "../control-plane/index.ts";
import { definitionFromRowSnapshot } from "../control-plane/adapters/row-snapshot.ts";
import { definitionInStoreOrder, resolutionFromStoreRows } from "../control-plane/adapters/store-rows.ts";
import { parseAgentDefinition, parseToolCatalogEntry } from "../control-plane/validate.ts";
import type { VariableValue } from "../control-plane/compile-prompt.ts";
import type { CompileReport, ToolCatalogEntry } from "../control-plane/types.ts";
import { API_PREFIX, type ControlPlaneDeps, type ErrorBody, type StoreResult, type StoreStatus } from "./types.ts";

/** The most a request body may carry. A definition is a few kilobytes. */
export const MAX_BODY_BYTES = 1_000_000;

const JSON_TYPE = "application/json; charset=utf-8";
const TARGETS = ["kernel", "workspace", "visitor", "prompt"] as const;
type Target = typeof TARGETS[number];

/** What a route answers: a status, a JSON body (none for 204 and 304) and optional headers. */
interface Reply {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

/** Answer a request. Never throws. */
export async function handleControlPlaneRequest(request: Request, deps: ControlPlaneDeps): Promise<Response> {
  const cors = deps.corsHeaders ?? {};
  try {
    const reply = await route(request, deps);
    if (reply.status === 304 || reply.status === 204) return new Response(null, { status: reply.status, headers: { ...cors, ...reply.headers } });
    return new Response(JSON.stringify(reply.body ?? null), { status: reply.status, headers: { ...cors, ...reply.headers, "content-type": JSON_TYPE } });
  } catch (error) {
    // The caller learns that the request could not be answered, and no more.
    console.error("[control-plane] a request faulted", error);
    const body: ErrorBody = { error: { code: "internal", message: "The control plane could not answer this request. Try again, and report it if it keeps happening." } };
    return new Response(JSON.stringify(body), { status: 500, headers: { ...cors, "content-type": JSON_TYPE } });
  }
}

async function route(request: Request, deps: ControlPlaneDeps): Promise<Reply> {
  if (request.method === "OPTIONS") return { status: 204, body: null, headers: { "access-control-allow-methods": "GET,PUT,POST,OPTIONS", "access-control-allow-headers": "authorization,content-type,if-match,if-none-match,x-api-key" } };
  const url = new URL(request.url);
  const at = url.pathname.indexOf(API_PREFIX);
  if (at < 0) return notFound("route");
  // The host may mount the API under its own path (`/control-plane/control/v1/…`).
  const rest = url.pathname.slice(at + API_PREFIX.length);
  const segments = rest.split("/").filter((s) => s.length > 0).map(decodeSegment);
  const method = request.method;
  const store = deps.store;

  // ── /agents and /agents/{slug}[/…] ──
  if (segments[0] === "agents") {
    if (segments.length === 1) return method === "GET" ? listAgents(store) : methodNotAllowed("GET");
    const slug = segments[1]!;
    if (segments.length === 2) {
      if (method === "GET") return getAgent(store, slug, url.searchParams.get("revision"), request.headers.get("if-none-match"));
      if (method === "PUT") return saveAgent(request, store, slug);
      return methodNotAllowed("GET, PUT");
    }
    if (segments.length === 3) {
      if (segments[2] === "resolved") return method === "GET" ? resolved(store, slug, url, deps) : methodNotAllowed("GET");
      if (segments[2] === "render") return method === "POST" ? render(request, store, slug) : methodNotAllowed("POST");
      if (segments[2] === "rollback") return method === "POST" ? rollback(request, store, slug) : methodNotAllowed("POST");
    }
    return notFound("route");
  }

  // ── /revisions/{slug} ──
  if (segments[0] === "revisions" && segments.length === 2) {
    if (method !== "GET") return methodNotAllowed("GET");
    const listed = await store.listRevisions(segments[1]!);
    return sent(listed, (revisions) => ({ status: 200, body: { slug: segments[1], revisions } }));
  }

  // ── /catalog ──
  if (segments[0] === "catalog" && segments.length === 1) {
    if (method === "GET") {
      const consumer = url.searchParams.get("consumer");
      const got = await store.getCatalog(consumer);
      return sent(got, (entries) => ({ status: 200, body: { entries } }));
    }
    if (method === "PUT") return putCatalog(request, store);
    return methodNotAllowed("GET, PUT");
  }
  return notFound("route");
}

/** A path segment, decoded. One that is not per-cent encoded is kept as it is, and then matches no agent. */
function decodeSegment(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

// ── reading ─────────────────────────────────────────────────────────────────

async function listAgents(store: ControlPlaneDeps["store"]): Promise<Reply> {
  const listed = await store.listAgents();
  return sent(listed, (agents) => ({ status: 200, body: { agents } }));
}

/** `"<n>"` — the revision, quoted, for `ETag`. */
export function revisionETag(revision: number): string {
  return `"r${revision}"`;
}

/** True when an `If-None-Match` or `If-Match` value matches the ETag. */
export function etagMatches(header: string | null, etag: string): boolean {
  if (header === null) return false;
  return header.split(",").some((part) => {
    const one = part.trim();
    return one === "*" || one === etag || one.replace(/^W\//, "") === etag;
  });
}

async function getAgent(store: ControlPlaneDeps["store"], slug: string, revisionParam: string | null, ifNoneMatch: string | null): Promise<Reply> {
  const pinned = revisionParam === null ? null : Number(revisionParam);
  if (pinned !== null && (!Number.isSafeInteger(pinned) || pinned <= 0)) {
    return invalidOne("revision", "must be a whole number above zero");
  }
  const got = await store.getAgent(slug, pinned);
  if (!got.ok) return failed(got);
  const definition = definitionFromRowSnapshot(got.value.snapshot);
  definition.metadata.revision = got.value.revision;
  const etag = revisionETag(got.value.revision);
  const headers = { etag, "cache-control": "private, no-cache" };
  if (etagMatches(ifNoneMatch, etag)) return { status: 304 };
  return { status: 200, body: { definition }, headers };
}

// ── compiling ───────────────────────────────────────────────────────────────

function turnFrom(url: URL): { channel: string; entityType?: string | null; route?: string | null } {
  const channel = url.searchParams.get("channel") ?? "app_chat";
  const entityType = url.searchParams.get("entityType");
  const route = url.searchParams.get("route");
  return { channel, ...(entityType === null ? {} : { entityType }), ...(route === null ? {} : { route }) };
}

async function resolved(store: ControlPlaneDeps["store"], slug: string, url: URL, deps: ControlPlaneDeps): Promise<Reply> {
  const targetParam = url.searchParams.get("target") ?? "kernel";
  if (!(TARGETS as readonly string[]).includes(targetParam)) {
    return invalidOne("target", `must be one of ${TARGETS.join(", ")}, or left out for kernel`);
  }
  const target = targetParam as Target;
  const got = await store.getAgent(slug);
  if (!got.ok) return failed(got);
  const definition = definitionFromRowSnapshot(got.value.snapshot);
  definition.metadata.revision = got.value.revision;
  const turn = turnFrom(url);
  let bundle: unknown;
  let report: CompileReport;
  if (target === "kernel") {
    // What a live turn is resolved from: the kernel's own store reads.
    const rows = await store.resolve(slug);
    if (!rows.ok) return failed(rows);
    if (rows.value === null) return notFound("agent");
    const resolution = resolutionFromStoreRows(rows.value, turn, { fallbackPersona: deps.fallbackPersona ?? "" });
    // The kernel reads an agent's tools and skills itself, in its own order: the compile takes those two lists from the rows.
    ({ bundle, report } = compileKernel(definitionInStoreOrder(definition, rows.value), resolution));
  } else if (target === "workspace") {
    ({ bundle, report } = compileWorkspace(definition));
  } else if (target === "visitor") {
    try {
      ({ bundle, report } = compileVisitor(definition, url.searchParams.get("key") ?? undefined));
    } catch (error) {
      return invalidOne("target", error instanceof Error ? error.message : "the agent is not published to visitors");
    }
  } else {
    try {
      ({ bundle, report } = compilePrompt(definition));
    } catch (error) {
      if (error instanceof MissingVariablesError) return missingVariables(error.names);
      throw error;
    }
  }
  return { status: 200, body: { slug, revision: got.value.revision, target, bundle, report } };
}

async function render(request: Request, store: ControlPlaneDeps["store"], slug: string): Promise<Reply> {
  const body = await readJson(request);
  if ("status" in body) return body;
  const variables = body.value.variables ?? {};
  if (!isRecord(variables)) return invalidOne("variables", "must be an object of names and values");
  const descriptions = body.value.skillDescriptions ?? [];
  if (!Array.isArray(descriptions) || !descriptions.every((d) => typeof d === "string")) {
    return invalidOne("skillDescriptions", "must be an array of strings");
  }
  const got = await store.getAgent(slug);
  if (!got.ok) return failed(got);
  const definition = definitionFromRowSnapshot(got.value.snapshot);
  definition.metadata.revision = got.value.revision;
  try {
    const { bundle, report } = compilePrompt(definition, { variables: variables as Record<string, VariableValue>, skillDescriptions: descriptions as string[] });
    return { status: 200, body: { slug, revision: got.value.revision, prompt: bundle.prompt, sections: bundle.sections, report } };
  } catch (error) {
    if (error instanceof MissingVariablesError) return missingVariables(error.names);
    throw error;
  }
}

function missingVariables(names: string[]): Reply {
  return {
    status: 422,
    body: {
      error: {
        code: "variables_missing",
        message: `The prompt has placeholders without a value: ${names.join(", ")}. Pass each one in "variables".`,
        issues: names.map((name) => ({ path: `variables.${name}`, message: "has no value" })),
      },
    },
  };
}

// ── writing ────────────────────────────────────────────────────────────────

async function saveAgent(request: Request, store: ControlPlaneDeps["store"], slug: string): Promise<Reply> {
  const body = await readJson(request);
  if ("status" in body) return body;
  const parsed = parseAgentDefinition(body.value);
  if (!parsed.ok) {
    return {
      status: 422,
      body: { error: { code: "invalid", message: "The definition has problems; nothing was written.", issues: parsed.issues }, warnings: parsed.warnings },
    };
  }
  const definition = parsed.value;
  if (definition.metadata.slug !== slug) {
    return invalidOne("metadata.slug", `names "${definition.metadata.slug}" but was sent to "${slug}"; the two must be the same`);
  }
  const ifMatch = request.headers.get("if-match");
  let expected: number | null = null;
  if (ifMatch !== null) {
    if (!/^(W\/)?"r(\d+)"$/.test(ifMatch.trim())) return invalidOne("If-Match", 'must be the revision’s ETag, as in "r3"');
    expected = Number(/"r(\d+)"/.exec(ifMatch)![1]);
  } else if (definition.metadata.revision !== null) {
    expected = definition.metadata.revision;
  }
  // The DEFINITION goes to the store: a grant may name a skill by slug
  // alone, and only the store knows which id that slug is.
  const saved = await store.saveAgent(slug, definition, { revision: expected });
  if (!saved.ok) return failed(saved, "save");
  return {
    status: 200,
    body: { slug, revision: saved.value.revision, created: saved.value.created, ...(parsed.warnings.length > 0 ? { warnings: parsed.warnings } : {}) },
    headers: { etag: revisionETag(saved.value.revision) },
  };
}

async function rollback(request: Request, store: ControlPlaneDeps["store"], slug: string): Promise<Reply> {
  const body = await readJson(request);
  if ("status" in body) return body;
  const target = body.value.revision;
  if (typeof target !== "number" || !Number.isSafeInteger(target) || target <= 0) {
    return invalidOne("revision", "must be the revision to write back, a whole number above zero");
  }
  const earlier = await store.getAgent(slug, target);
  if (!earlier.ok) return failed(earlier);
  // The stored rows must still be a definition this version accepts.
  const checked = parseAgentDefinition(definitionFromRowSnapshot(earlier.value.snapshot));
  if (!checked.ok) {
    return {
      status: 422,
      body: { error: { code: "invalid", message: `Revision ${target} does not validate as a definition, so it cannot be written back.`, issues: checked.issues } },
    };
  }
  const current = await store.getAgent(slug);
  if (!current.ok) return failed(current);
  // The revision's definition goes back as it was read, against the revision the agent is at now.
  const saved = await store.saveAgent(slug, checked.value, { revision: current.value.revision });
  if (!saved.ok) return failed(saved, "rollback");
  return { status: 200, body: { slug, revision: saved.value.revision, restoredFrom: target }, headers: { etag: revisionETag(saved.value.revision) } };
}

async function putCatalog(request: Request, store: ControlPlaneDeps["store"]): Promise<Reply> {
  const body = await readJson(request);
  if ("status" in body) return body;
  const list = body.value.entries;
  if (!Array.isArray(list) || list.length > CATALOG_MAX) {
    return invalidOne("entries", `must be an array of at most ${CATALOG_MAX} catalog entries`);
  }
  const entries: ToolCatalogEntry[] = [];
  const issues: { path: string; message: string }[] = [];
  list.forEach((raw, i) => {
    const parsed = parseToolCatalogEntry(raw);
    if (parsed.ok) entries.push(parsed.value);
    else for (const issue of parsed.issues) issues.push({ path: issue.path ? `entries[${i}].${issue.path}` : `entries[${i}]`, message: issue.message });
  });
  if (issues.length) return { status: 422, body: { error: { code: "invalid", message: "Catalog entries have problems; nothing was written.", issues } } };
  const caller = store.caller;
  if (caller.kind === "consumer") {
    const foreign = entries.filter((entry) => entry.consumer !== caller.consumer);
    if (foreign.length) {
      return forbidden(`a key for "${caller.consumer}" cannot write the catalog of "${foreign[0]!.consumer}"`);
    }
  }
  const put = await store.putCatalog(entries);
  if (!put.ok) return failed(put, "save");
  return { status: 200, body: { count: put.value } };
}

/** The most entries one PUT may carry. */
export const CATALOG_MAX = 2000;

// ── plumbing ───────────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The request's JSON body, or the reply that refuses it. */
async function readJson(request: Request): Promise<{ value: Record<string, unknown> } | Reply> {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return { status: 413, body: { error: { code: "too_large", message: `The body is over ${MAX_BODY_BYTES} bytes; a definition is a few kilobytes.` } } };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { status: 400, body: { error: { code: "bad_request", message: "The body is not JSON." } } };
  }
  if (!isRecord(value)) {
    return { status: 400, body: { error: { code: "bad_request", message: "The body must be one JSON object." } } };
  }
  return { value };
}

/** Turn a store refusal into a reply. `what` names the operation for the sentence. */
function failed<T>(result: Extract<StoreResult<T>, { ok: false }>, what?: "save" | "rollback"): Reply {
  const code: Record<StoreStatus, string> = { 403: "not_permitted", 404: "not_found", 409: "revision_conflict", 422: "invalid", 503: "store_unavailable" };
  return { status: result.status, body: { error: { code: code[result.status], message: result.error } } };
}

/** Apply `use` to a successful store answer, or answer the refusal. */
function sent<T>(result: StoreResult<T>, use: (value: T) => Reply): Reply | Promise<Reply> {
  return result.ok ? use(result.value) : failed(result);
}

function invalidOne(path: string, message: string): Reply {
  return { status: 422, body: { error: { code: "invalid", message: `Nothing was written: ${message}.`, issues: [{ path, message }] } } };
}

function forbidden(message: string): Reply {
  return { status: 403, body: { error: { code: "not_permitted", message } } };
}

function notFound(what: "route" | "agent"): Reply {
  return { status: 404, body: { error: { code: "not_found", message: what === "route" ? "There is no such route under the control plane API." : "There is no such agent, or it is not yours to see." } } };
}

function methodNotAllowed(allow: string): Reply {
  return { status: 405, body: { error: { code: "method_not_allowed", message: `This route answers ${allow}.` } }, headers: { allow } };
}
