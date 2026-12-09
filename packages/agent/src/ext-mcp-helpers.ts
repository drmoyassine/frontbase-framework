// Pure helpers for the external-MCP toolset contributor (ext-mcp.ts) and the
// ext-mcp-admin edge function. No imports, no top-level Deno access — the
// module stays importable from jest (src/lib/__tests__/ext-mcp-helpers.test.ts)
// exactly like _shared/app-routes.ts. Deno.env is touched ONLY inside
// resolveAuthHeaders, which tests do not exercise.

import type { McpToolDescriptor } from "./mcp-client.ts";

/** OpenAI/Gemini function names: ^[a-zA-Z0-9_-]{1,64}$ — we stay stricter. */
export const MAX_TOOL_NAME = 64;
/** External descriptions are prompt-injection surface — clamp hard. */
export const MAX_DESCRIPTION_CHARS = 1024;
/** Bound context cost of one external tool result. */
export const MAX_RESULT_CHARS = 16 * 1024;

export interface ExtMcpServerAuth {
  auth_mode: "none" | "bearer_secret" | "header_secret" | "caller_jwt";
  auth_secret_name?: string | null;
  auth_header_name?: string | null;
}

const clean = (s: string) =>
  s.replace(/[^a-zA-Z0-9_]/g, "_").replace(/_+/g, "_").replace(/^_+|_+$/g, "");

/**
 * Provider-safe prefixed tool key: `<prefix>_<parts…>` (colons are invalid in
 * OpenAI/Gemini function names). Truncated to MAX_TOOL_NAME and deduped
 * against `used` (later tools in the same toolset win a `_2`,`_3`… suffix).
 * Shared by the ext contributors (`ext_…`) and the sub-agent contributor
 * (`sub_<slug>`).
 */
export function composeToolKey(prefix: string, parts: string[], used: Set<string>): string {
  const joined = parts.map((p) => clean(p)).filter(Boolean).join("_") || "tool";
  const base = `${prefix}_${joined}`.slice(0, MAX_TOOL_NAME).replace(/_+$/, "") || `${prefix}_tool`;
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const candidate = base.slice(0, MAX_TOOL_NAME - suffix.length).replace(/_+$/, "") + suffix;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
}

/**
 * `ext_<slug>_<toolname>` key for external tools — thin wrapper over
 * composeToolKey preserving the legacy empty-input fallbacks.
 */
export function sanitizeToolKey(slug: string, toolName: string, used: Set<string>): string {
  return composeToolKey("ext", [clean(slug) || "server", clean(toolName) || "tool"], used);
}

/**
 * Model-facing description: provenance-prefixed (so the model KNOWS it is
 * third-party), whitespace-collapsed, capped. The clamp is a prompt-injection
 * mitigation — external descriptions are attacker-influential text.
 */
export function clampDescription(d: McpToolDescriptor, slug: string): string {
  const raw = (d.description || d.title || d.name || "No description provided.")
    .replace(/\s+/g, " ")
    .trim();
  const capped = raw.length > MAX_DESCRIPTION_CHARS
    ? raw.slice(0, MAX_DESCRIPTION_CHARS) + "…[truncated]"
    : raw;
  return `[External tool ${slug}.${d.name}] ${capped}`;
}

/** Truncate oversized tool results so one call can't blow the turn's context. */
export function clampResult(value: unknown): unknown {
  if (typeof value === "string") {
    return value.length > MAX_RESULT_CHARS
      ? value.slice(0, MAX_RESULT_CHARS) + "\n…[truncated]"
      : value;
  }
  if (value && typeof value === "object") {
    try {
      const s = JSON.stringify(value);
      if (s.length > MAX_RESULT_CHARS) {
        return { truncated: true, preview: s.slice(0, MAX_RESULT_CHARS) };
      }
      return value;
    } catch {
      // Circular structure etc.
      return "[unserializable tool result]";
    }
  }
  return value;
}

/**
 * Apply the server's tool policy to the discovered roster.
 *  - allowlist: null/undefined/empty array = expose ALL tools the server lists.
 *  - readOnly: when true, withhold tools whose annotations report
 *    readOnlyHint === false (annotation absent → keep; it's a hint, not proof).
 */
export function filterTools(
  tools: McpToolDescriptor[],
  opts: { allowlist?: string[] | null; readOnly?: boolean | null },
): McpToolDescriptor[] {
  const allow = opts.allowlist ?? [];
  const allowSet = allow.length > 0 ? new Set(allow) : null;
  return tools.filter((d) => {
    if (allowSet && !allowSet.has(d.name)) return false;
    if (opts.readOnly && d.annotations?.readOnlyHint === false) return false;
    return true;
  });
}

/** Valid JSON Schema object → pass through; anything else → permissive object. */
export function toInputSchema(raw: unknown): Record<string, unknown> {
  if (
    raw &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    typeof (raw as { type?: unknown }).type === "string"
  ) {
    return raw as Record<string, unknown>;
  }
  return { type: "object", properties: {}, additionalProperties: true };
}

/**
 * Read an edge env var without naming the `Deno` global — this module is also
 * in the src type-check/jest program (via ext-mcp-helpers.test.ts), where no
 * Deno types exist. Same globalThis indirection idiom as sb() in
 * crm-tools/helpers.ts. Prefers Deno.env.get, falls back to process.env
 * (Supabase Edge exposes both).
 *
 * The kernel's own reads go through kernel/env.ts (DEC-012). This module keeps
 * its own copy of the idea on purpose: it is loaded on its own by the app's
 * test program, so it imports nothing.
 */
function getEnv(name: string): string | undefined {
  const deno = (globalThis as { Deno?: { env?: { get?: (n: string) => string | undefined } } }).Deno;
  if (deno?.env?.get) {
    try {
      return deno.env.get(name);
    } catch {
      /* permission-restricted env — fall through */
    }
  }
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[name];
}

/**
 * Resolve the auth headers for a server config. Secrets are read from edge env
 * HERE (never stored in the DB, never sent to the model). A configured-but-
 * missing secret THROWS — silently sending no auth would be a security bug.
 * So does an UNKNOWN auth_mode: rows are DB text cast to a TS union, and the
 * old `default: return {}` failed OPEN, shipping unauthenticated requests to a
 * server the admin believed was protected. `caller_jwt` forwards the caller's
 * consumer JWT (opt-in, trusted servers only: the receiving server can replay
 * it until expiry).
 */
export function resolveAuthHeaders(
  server: ExtMcpServerAuth,
  callerToken: string,
): Record<string, string> {
  switch (server.auth_mode) {
    case "none":
      return {};
    case "caller_jwt":
      return { Authorization: `Bearer ${callerToken}` };
    case "bearer_secret": {
      const secret = server.auth_secret_name
        ? getEnv(server.auth_secret_name)
        : undefined;
      if (!secret) {
        throw new Error(
          `Edge secret '${server.auth_secret_name}' is not set for this MCP server (bearer_secret mode)`,
        );
      }
      return { Authorization: `Bearer ${secret}` };
    }
    case "header_secret": {
      const secret = server.auth_secret_name
        ? getEnv(server.auth_secret_name)
        : undefined;
      if (!server.auth_header_name) {
        throw new Error("header_secret mode requires auth_header_name");
      }
      if (!secret) {
        throw new Error(
          `Edge secret '${server.auth_secret_name}' is not set for this MCP server (header_secret mode)`,
        );
      }
      return { [server.auth_header_name]: secret };
    }
    default:
      // Fail CLOSED: an unknown mode means a hand-edited/skipped-validation
      // row, not "no auth wanted" — sending without credentials is the one
      // outcome we must never guess into.
      throw new Error(
        `Unknown auth_mode '${String(server.auth_mode)}' for this MCP server — refusing to send without auth`,
      );
  }
}

/** djb2 hash — cache invalidation key part (config change → different cache key). */
export function configHash(server: {
  endpoint_url: string;
  auth_mode: string;
  timeout_ms?: number | null;
}): string {
  const s = `${server.endpoint_url}|${server.auth_mode}|${server.timeout_ms ?? ""}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  }
  return h.toString(36);
}

/* ====================================================================== */
/* HTTP request tools (DEC-080) — single-call tools authored as {{param}} */
/* templates in the URL / headers JSON / body JSON. All pure;              */
/* executeHttpTool touches only globalThis.fetch + AbortController so it   */
/* stays jest-testable alongside the rest of this module.                  */
/* ====================================================================== */

export type HttpToolErrorCode = "config_error" | "usage_error" | "http_error" | "timeout";

/**
 * One error type for the whole taxonomy: config_error (bad admin config),
 * usage_error (model sent bad/missing args), http_error (endpoint/network
 * failure), timeout. The contributor prefixes the code onto the
 * product_failures message so triage can split the three causes.
 */
export class HttpToolError extends Error {
  constructor(public code: HttpToolErrorCode, message: string) {
    super(message);
    this.name = "HttpToolError";
  }
}

/**
 * Param name grammar — the single source of truth for every function below.
 * Safe as a JSON-Schema property name for OpenAI/Gemini strict function
 * calling, and cannot contain {}"\/ so it can never break out of a JSON
 * string leaf or alter URL structure.
 */
const PARAM_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/;
const PLACEHOLDER_RE = /\{\{([^{}]*)\}\}/g;
const EXACT_PLACEHOLDER_RE = /^\{\{([^{}]*)\}\}$/;

export interface HttpParam {
  name: string;
  inUrl: boolean;
  inHeaders: boolean;
  inBody: boolean;
}

export type TemplateIssueField = "url_template" | "headers_template" | "body_template";
export type TemplateIssueCode =
  | "malformed_placeholder"
  | "empty_placeholder"
  | "invalid_param_name"
  | "placeholder_not_leaf"
  | "placeholder_in_key";

export interface TemplateIssue {
  field: TemplateIssueField;
  code: TemplateIssueCode;
  message: string;
}

/** A template is "present" unless null/empty — empty string means "omit". */
const hasText = (t: string | null | undefined): t is string =>
  typeof t === "string" && t.trim() !== "";

/**
 * Scan a raw text surface (the URL template) for placeholders. The admin's
 * literals are trusted structure; placeholders must be well-formed.
 * `{{{a}}}` and `{{a}}}` are flagged rather than silently matching the
 * inner/outer pair (stray braces would otherwise ship in the rendered URL).
 */
function scanTextSurface(
  text: string,
  field: TemplateIssueField,
  mark: (name: string) => void,
  issues: TemplateIssue[],
): void {
  let matchCount = 0;
  PLACEHOLDER_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PLACEHOLDER_RE.exec(text)) !== null) {
    matchCount++;
    const raw = m[1];
    const prev = m.index > 0 ? text[m.index - 1] : "";
    const next = text[m.index + m[0].length] ?? "";
    if (prev === "{" || next === "}") {
      issues.push({
        field,
        code: "malformed_placeholder",
        message: `Malformed placeholder near "{{${raw}}}" in ${field} — nested or stray braces.`,
      });
      continue;
    }
    if (raw.trim() === "") {
      issues.push({ field, code: "empty_placeholder", message: `Empty placeholder {{}} in ${field}.` });
      continue;
    }
    if (!PARAM_NAME_RE.test(raw)) {
      issues.push({
        field,
        code: "invalid_param_name",
        message: `Invalid parameter name "${raw}" in ${field} — use letters, digits and underscores, starting with a letter (max 64).`,
      });
      continue;
    }
    mark(raw);
  }
  // Any "{{" that never matched a full placeholder = unclosed (e.g. "{{a}").
  const openCount = text.split("{{").length - 1;
  if (openCount > matchCount) {
    issues.push({
      field,
      code: "malformed_placeholder",
      message: `Unclosed placeholder in ${field} — "{{" without a matching "}}".`,
    });
  }
}

/**
 * Walk a parsed JSON surface (headers/body): string leaves that are EXACTLY
 * one placeholder become params; partial strings containing placeholders are
 * flagged placeholder_not_leaf; placeholders as object keys are rejected.
 * Malformed JSON is NOT flagged here — validation owns JSON validity.
 */
function scanJsonSurface(
  value: unknown,
  field: TemplateIssueField,
  mark: (name: string) => void,
  issues: TemplateIssue[],
): void {
  if (Array.isArray(value)) {
    for (const item of value) scanJsonSurface(item, field, mark, issues);
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.includes("{{")) {
        const exact = EXACT_PLACEHOLDER_RE.exec(k);
        issues.push({
          field,
          code: exact ? "placeholder_in_key" : "malformed_placeholder",
          message: exact
            ? `Placeholder "{{${exact[1]}}}" used as an object key in ${field} is not supported.`
            : `Malformed placeholder in object key "${k}" in ${field}.`,
        });
      }
      scanJsonSurface(v, field, mark, issues);
    }
    return;
  }
  if (typeof value === "string") {
    const exact = EXACT_PLACEHOLDER_RE.exec(value);
    if (exact) {
      const raw = exact[1];
      if (raw.trim() === "") {
        issues.push({ field, code: "empty_placeholder", message: `Empty placeholder {{}} in ${field}.` });
      } else if (!PARAM_NAME_RE.test(raw)) {
        issues.push({
          field,
          code: "invalid_param_name",
          message: `Invalid parameter name "${raw}" in ${field} — use letters, digits and underscores, starting with a letter (max 64).`,
        });
      } else {
        mark(raw);
      }
    } else if (value.includes("{{")) {
      issues.push({
        field,
        code: "placeholder_not_leaf",
        message: `Placeholder in "${value}" (${field}) must be the entire value, e.g. "{{param}}".`,
      });
    }
  }
}

/**
 * Discover the parameters of an HTTP tool from its templates. Same param in
 * multiple surfaces collapses to one HttpParam with the in* flags OR'd — one
 * argument satisfies both (an id echoed in URL and body is one arg). Order is
 * first appearance: URL, then headers, then body.
 */
export function extractParams(
  urlTemplate: string,
  headersTemplate?: string | null,
  bodyTemplate?: string | null,
): { params: HttpParam[]; issues: TemplateIssue[] } {
  const issues: TemplateIssue[] = [];
  const order: string[] = [];
  const map = new Map<string, HttpParam>();
  const upsert = (name: string, flag: "inUrl" | "inHeaders" | "inBody") => {
    const existing = map.get(name);
    if (existing) {
      existing[flag] = true;
      return;
    }
    const p: HttpParam = { name, inUrl: false, inHeaders: false, inBody: false };
    p[flag] = true;
    map.set(name, p);
    order.push(name);
  };

  scanTextSurface(urlTemplate, "url_template", (n) => upsert(n, "inUrl"), issues);
  for (const [tpl, field, flag] of [
    [headersTemplate, "headers_template", "inHeaders"],
    [bodyTemplate, "body_template", "inBody"],
  ] as const) {
    if (!hasText(tpl)) continue;
    try {
      scanJsonSurface(JSON.parse(tpl), field, (n) => upsert(n, flag), issues);
    } catch {
      // Unparseable JSON is validateHttpTemplates' job, not ours.
    }
  }
  return { params: order.map((n) => map.get(n)!), issues };
}

/**
 * Substitute args into the URL template. Literal template text is trusted
 * admin structure and passes through verbatim; substituted values are fully
 * percent-encoded ("/" → %2F kills path-segment injection). A missing
 * required param throws BEFORE any fetch — a literal {{name}} left in a URL
 * would often still be a *valid* URL hitting the wrong endpoint.
 */
export function substituteUrl(urlTemplate: string, args: Record<string, unknown>): string {
  return urlTemplate.replace(PLACEHOLDER_RE, (_all, raw: string) => {
    const name = String(raw);
    const v = args[name];
    if (v === undefined || v === null) {
      throw new HttpToolError("usage_error", `Missing required parameter '${name}' for URL`);
    }
    if (typeof v === "object") {
      throw new HttpToolError("usage_error", `Parameter '${name}' must be a string`);
    }
    return encodeURIComponent(String(v));
  });
}

/**
 * Substitute args into a JSON template (headers or body). Parses once, then
 * walks the tree replacing string leaves that are EXACTLY one placeholder
 * (no encoding — this is a JSON document, not a URL). Missing param throws:
 * shipping a literal "{{name}}" or silently substituting "" both corrupt the
 * payload in ways the receiving API fails opaquely. Returns the substituted
 * VALUE; the caller stringifies for the wire.
 */
export function substituteJson(template: string, args: Record<string, unknown>): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(template);
  } catch (e) {
    throw new HttpToolError("config_error", `Template is not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  return substituteValue(parsed, args);
}

function substituteValue(value: unknown, args: Record<string, unknown>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => substituteValue(item, args));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.includes("{{")) {
        throw new HttpToolError("config_error", "Placeholder in object key is not supported");
      }
      out[k] = substituteValue(v, args);
    }
    return out;
  }
  if (typeof value === "string") {
    const exact = EXACT_PLACEHOLDER_RE.exec(value);
    if (!exact) return value;
    const name = exact[1];
    const v = args[name];
    if (v === undefined || v === null) {
      throw new HttpToolError("usage_error", `Missing required parameter '${name}'`);
    }
    if (typeof v === "object") {
      throw new HttpToolError("usage_error", `Parameter '${name}' must be a string`);
    }
    return String(v);
  }
  return value;
}

export interface HttpValidationIssue {
  field: TemplateIssueField | "auth" | "method" | "timeout_ms";
  code: string;
  message: string;
}

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/**
 * Save-time validation for an HTTP tool config. All issues are blocking
 * errors. The URL check dummy-substitutes every discovered param FIRST —
 * that is what lets "https://{{sub}}.api.com/x" pass while "https://{{host"
 * fails. GET + body is an ERROR, not a warning: Deno's fetch follows the
 * spec and throws "Request with GET/HEAD method cannot have body", so such
 * a tool would fail 100% of the time.
 */
export function validateHttpTemplates(input: {
  urlTemplate: string;
  headersTemplate?: string | null;
  bodyTemplate?: string | null;
  method: string;
  auth: ExtMcpServerAuth;
  timeoutMs?: number | null;
}): HttpValidationIssue[] {
  const issues: HttpValidationIssue[] = [];
  const method = (input.method || "").toUpperCase();

  if (!HTTP_METHODS.includes(method as (typeof HTTP_METHODS)[number])) {
    issues.push({ field: "method", code: "method_invalid", message: `Method must be one of ${HTTP_METHODS.join(", ")}.` });
  }

  const { params, issues: templateIssues } = extractParams(
    input.urlTemplate,
    input.headersTemplate,
    input.bodyTemplate,
  );
  issues.push(...templateIssues);

  // URL shape — only meaningful when the URL surface itself had no issues.
  if (!templateIssues.some((i) => i.field === "url_template")) {
    const dummy: Record<string, string> = {};
    for (const p of params) dummy[p.name] = "paramtest";
    try {
      const url = new URL(substituteUrl(input.urlTemplate, dummy));
      if (url.protocol !== "https:") {
        issues.push({ field: "url_template", code: "url_not_https", message: "URL must use https." });
      }
    } catch (e) {
      if (e instanceof HttpToolError) throw e; // programmer error — surface it
      issues.push({ field: "url_template", code: "url_invalid", message: "URL template is not a valid URL after substituting parameters." });
    }
  }

  if (hasText(input.headersTemplate)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(input.headersTemplate);
    } catch (e) {
      issues.push({
        field: "headers_template",
        code: "headers_invalid_json",
        message: `Headers are not valid JSON: ${e instanceof Error ? e.message : String(e)}`,
      });
      parsed = undefined;
    }
    if (parsed !== undefined) {
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        issues.push({ field: "headers_template", code: "headers_not_object", message: "Headers must be a JSON object of name → value." });
      } else {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          const isPlaceholderLeaf = typeof v === "string" && EXACT_PLACEHOLDER_RE.test(v);
          if (typeof v !== "string" && !isPlaceholderLeaf) {
            issues.push({
              field: "headers_template",
              code: "header_value_not_string",
              message: `Header "${k}" value must be a string (or a "{{param}}" placeholder).`,
            });
          }
        }
      }
    }
  }

  if (hasText(input.bodyTemplate)) {
    try {
      JSON.parse(input.bodyTemplate);
    } catch (e) {
      issues.push({
        field: "body_template",
        code: "body_invalid_json",
        message: `Body is not valid JSON: ${e instanceof Error ? e.message : String(e)}`,
      });
    }
    if (method === "GET") {
      issues.push({
        field: "body_template",
        code: "get_with_body",
        message: "GET requests cannot have a body (fetch throws) — put params in the URL query string instead.",
      });
    }
  }

  const mode = input.auth.auth_mode;
  const AUTH_MODES = ["none", "bearer_secret", "header_secret", "caller_jwt"] as const;
  if (!AUTH_MODES.includes(mode)) {
    issues.push({ field: "auth", code: "auth_invalid", message: `Auth mode must be one of: ${AUTH_MODES.join(", ")}.` });
  } else if (mode === "bearer_secret" && !input.auth.auth_secret_name) {
    issues.push({ field: "auth", code: "auth_invalid", message: "bearer_secret requires a secret name." });
  } else if (mode === "header_secret" && (!input.auth.auth_secret_name || !input.auth.auth_header_name)) {
    issues.push({ field: "auth", code: "auth_invalid", message: "header_secret requires a secret name and a header name." });
  }

  if (input.timeoutMs != null && (input.timeoutMs < 2000 || input.timeoutMs > 120000)) {
    issues.push({ field: "timeout_ms", code: "timeout_out_of_range", message: "Timeout must be between 2000 and 120000 ms." });
  }

  return issues;
}

/**
 * Model-facing JSON Schema for an HTTP tool. Every param is a required
 * string; the per-property description says WHERE the value goes (derived
 * from the in* flags — no extra admin input needed), which is the only
 * signal the model gets beyond the bare name.
 */
export function httpToolInputSchema(params: HttpParam[]): Record<string, unknown> {
  const where = (p: HttpParam): string => {
    const parts: string[] = [];
    if (p.inUrl) parts.push("the request URL");
    if (p.inHeaders) parts.push("the request headers");
    if (p.inBody) parts.push("the JSON body");
    return `Used in ${parts.join(" and ")}.`;
  };
  const properties: Record<string, unknown> = {};
  for (const p of params) {
    properties[p.name] = { type: "string", description: where(p) };
  }
  return {
    type: "object",
    properties,
    required: params.map((p) => p.name),
    additionalProperties: false,
  };
}

/** Provenance-prefixed, clamped model-facing description (same posture as clampDescription). */
export function httpToolDescription(slug: string, description: string | null): string {
  const raw = (description || "No description provided.").replace(/\s+/g, " ").trim();
  const capped =
    raw.length > MAX_DESCRIPTION_CHARS ? raw.slice(0, MAX_DESCRIPTION_CHARS) + "…[truncated]" : raw;
  return `[HTTP tool ${slug}] ${capped}`;
}

/** Config shape of one HTTP tool row (agent_external_tools, tool_type='http_request'). */
export interface HttpToolConfig extends ExtMcpServerAuth {
  slug: string;
  description: string | null;
  method: string;
  url_template: string;
  headers_template: string | null;
  body_template: string | null;
  timeout_ms: number | null;
}

/**
 * Execute one HTTP tool call. Order matters:
 *   substitute URL → re-validate the https scheme (save-time can be skipped)
 *   → headers → body → merge AUTH LAST (DB text must never
 *   override server-side secret config) → default Content-Type when a body
 *   is present and none was set → fetch with AbortController timeout (armed
 *   through the body read, not just time-to-headers) →
 *   parse JSON-or-text → non-2xx = http_error with status + host + a body
 *   head truncated to 500 chars (never a full HTML error page).
 * Throws HttpToolError for every failure class; never returns a partial call.
 */
export async function executeHttpTool(
  cfg: HttpToolConfig,
  args: Record<string, unknown>,
  callerToken: string,
): Promise<{ status: number; body: unknown }> {
  const url = substituteUrl(cfg.url_template, args);

  // Re-validate the save-time scheme policy HERE, at fetch time: https is
  // enforced by validateHttpTemplates only when a row is SAVED, and rows can
  // be hand-edited or written by a path that skipped validation. The model
  // triggers this fetch, so an http:// row would otherwise become a
  // model-triggered plaintext (SSRF) channel. Messages carry the save-time
  // issue codes (url_invalid / url_not_https) so triage lines up.
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new HttpToolError(
      "config_error",
      "URL template is not a valid URL after substituting parameters (url_invalid)",
    );
  }
  if (parsedUrl.protocol !== "https:") {
    throw new HttpToolError("config_error", "URL must use https. (url_not_https)");
  }

  let headers: Record<string, string> = {};
  if (hasText(cfg.headers_template)) {
    const walked = substituteJson(cfg.headers_template, args);
    if (!walked || typeof walked !== "object" || Array.isArray(walked)) {
      throw new HttpToolError("config_error", "Headers template must be a JSON object");
    }
    headers = walked as Record<string, string>;
  }

  let body: unknown;
  if (hasText(cfg.body_template)) {
    body = substituteJson(cfg.body_template, args);
  }

  let authHeaders: Record<string, string>;
  try {
    authHeaders = resolveAuthHeaders(cfg, callerToken);
  } catch (e) {
    throw new HttpToolError("config_error", e instanceof Error ? e.message : String(e));
  }
  headers = { ...headers, ...authHeaders };

  if (body !== undefined && !Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
    headers["Content-Type"] = "application/json";
  }

  const timeoutMs = cfg.timeout_ms ?? 20000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const abortOr = (err: unknown): HttpToolError =>
    err instanceof Error && err.name === "AbortError"
      ? new HttpToolError("timeout", `HTTP tool '${cfg.slug}' timed out after ${timeoutMs}ms`)
      : new HttpToolError(
        "http_error",
        `HTTP tool '${cfg.slug}' request failed: ${err instanceof Error ? err.message : String(err)}`,
      );
  let res: Response;
  try {
    res = await fetch(url, {
      method: cfg.method.toUpperCase(),
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    throw abortOr(err);
  }

  // The abort timer stays armed through the BODY read — clearing it right
  // after fetch() only bounded time-to-headers, so a server trickling the
  // body could hang past timeoutMs. A mid-body abort maps to the same
  // timeout/http_error taxonomy as a pre-headers one.
  let text: string;
  try {
    text = await res.text();
  } catch (err) {
    throw abortOr(err);
  } finally {
    clearTimeout(timer);
  }
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Non-JSON body — return the raw string.
  }
  if (!res.ok) {
    let host = url;
    try {
      host = new URL(url).host;
    } catch {
      // keep the url string
    }
    const head = text.length > 500 ? text.slice(0, 500) + "…" : text;
    throw new HttpToolError("http_error", `HTTP ${res.status} from ${host}: ${head}`);
  }
  return { status: res.status, body: parsed };
}
