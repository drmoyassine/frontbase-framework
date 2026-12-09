/**
 * Kernel tool-execution utilities (TASK-245 phase 1, seam S2).
 *
 * Runtime half of the former crm-tools/helpers.ts: client factory, result
 * builders, zod presets, session renewal, and the managed-lists machinery
 * (`lists` is a kernel table — DEC-066). Types live in ./tool-context.ts.
 * Domain-free per DEC-103; crm-tools/helpers.ts re-exports all of this.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z, type ZodError } from "zod";
import type { SessionContext, TableSchema, ToolCtx, ToolResult } from "./tool-context.ts";

export function sb(ctx: ToolCtx): SupabaseClient {
  const proc = globalThis.process as { env: Record<string, string | undefined> };
  const url = proc?.env?.SUPABASE_URL as string;
  const anon = (proc?.env?.SUPABASE_PUBLISHABLE_KEY ?? proc?.env?.SUPABASE_ANON_KEY) as string;
  return createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${ctx.token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function requireAuth(ctx: ToolCtx): ToolResult | null {
  if (!ctx.token) return textError("Not authenticated");
  return null;
}

/** TASK-235: the PostgREST expired-token signature (PGRST301 / "JWT expired"). */
export function isJwtExpiredText(text: string): boolean {
  return /PGRST301|JWT expired/i.test(text);
}

/**
 * TASK-235: run a tool body with ONE transparent session-renewal retry. Long
 * turns outlive the caller's access token (live 2026-09-12: reads succeeded,
 * then every save failed PGRST301 and the model burned retries on the dead
 * token — update_contact ×3, a fallback note, and the escalation, all one
 * cause). On the first expired-token error: mint a fresh token for the same
 * user via ctx.renewSession, swap ctx.token (the retried body rebuilds its
 * client per call through sb(ctx)), and re-run the body exactly once. A
 * successful retry is invisible — no failure row, the model never knows.
 * Everything else passes through untouched.
 */
export async function withSessionRenewal<T extends ToolResult>(
  ctx: ToolCtx,
  body: () => Promise<T>,
): Promise<T> {
  const first = await body();
  if (!first.isError || !ctx.renewSession) return first;
  const text = first.content?.map((c) => c.text).filter(Boolean).join("\n") ?? "";
  if (!isJwtExpiredText(text)) return first;
  const fresh = await ctx.renewSession();
  if (!fresh) return first;
  ctx.token = fresh;
  try {
    return await body();
  } catch {
    return first; // the original guarded error — the retry must not surface worse
  }
}

export function textError(msg: string): ToolResult {
  return { content: [{ type: "text" as const, text: msg }], isError: true as const };
}

export function validationError(err: ZodError): ToolResult {
  const flat = err.flatten();
  const parts: string[] = [];
  for (const [field, msgs] of Object.entries(flat.fieldErrors) as Array<[string, string[] | undefined]>) {
    if (msgs && msgs.length) parts.push(`${field}: ${msgs.join(", ")}`);
  }
  for (const msg of flat.formErrors as string[]) parts.push(msg);
  return {
    content: [{ type: "text" as const, text: `Validation error — ${parts.join("; ") || "invalid input"}` }],
    structuredContent: { fieldErrors: flat.fieldErrors, formErrors: flat.formErrors } as Record<string, unknown>,
    isError: true as const,
  };
}

export function ok(structured: unknown, textSummary?: string): ToolResult {
  return {
    content: [{ type: "text" as const, text: textSummary ?? JSON.stringify(structured) }],
    structuredContent: structured as Record<string, unknown>,
  };
}

export function okList<T>(rows: T[] | null | undefined, key = "rows"): ToolResult {
  const items = rows ?? [];
  return ok({ [key]: items, count: items.length }, `${items.length} ${key}`);
}

export function okMaybe<T>(row: T | null, notFoundMsg = "Not found or not accessible"): ToolResult {
  if (!row) return textError(notFoundMsg);
  return ok(row);
}

export function dbError(prefix: string, error: { message: string; code?: string }): ToolResult {
  return textError(`${prefix}: ${error.message}${error.code ? ` (${error.code})` : ""}`);
}

export const PAGE_LIMIT = 50;
export const MAX_IDS = 50;

// Re-export z so NEW tool modules can build schemas through this local module
// instead of adding a fresh `npm:zod@^3` import edge. 2026-08-30: the platform's
// deploy bundler 500s ("internal error") on any NEW file that imports an npm:
// specifier directly (existing files are cached); importing z from here keeps
// new tools deployable. Same pattern likely applies to new _shared modules.
export { z };

export const zPositiveInt = z.number().int().positive();
export const zIsoDate = z
  .string()
  .refine((v: string) => !Number.isNaN(Date.parse(v)), { message: "must be an ISO date/timestamp" });
export const zLimit = z.number().int().min(1).max(PAGE_LIMIT).default(20);
export const zOffset = z.number().int().min(0).default(0);
export const zIdList = z.array(zPositiveInt).min(1).max(MAX_IDS);

/**
 * Managed-list cache. Entries expire after LIST_CACHE_TTL_MS: the values feed
 * model-facing enum_like columns (schemaWithManagedEnums), and an unbounded
 * cache kept serving a renamed/edited list for the process lifetime. 60s
 * bounds the staleness well under the other refresh cadences in this repo
 * (secrets-provider and the MCP roster cache refresh every 5 min) because
 * admins edit lists live, without a redeploy.
 */
const LIST_CACHE_TTL_MS = 60_000;
const listCache = new Map<string, { values: string[]; at: number }>();

function parseListContent(content: unknown): string[] | null {
  if (typeof content !== "string") return null;
  try {
    const parsed = JSON.parse(content);
    if (!Array.isArray(parsed)) return null;
    const vals = parsed
      .filter((v) => typeof v === "string")
      .map((v) => (v as string).trim())
      .filter((v) => v.length > 0);
    return vals.length ? vals : null;
  } catch {
    return null;
  }
}

export async function getManagedLists(ctx: ToolCtx, names: string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  const missing: string[] = [];
  for (const n of names) {
    const cached = listCache.get(n);
    if (cached && Date.now() - cached.at < LIST_CACHE_TTL_MS) out[n] = cached.values;
    else missing.push(n);
  }
  if (missing.length) {
    const { data, error } = await sb(ctx)
      .from("lists")
      .select("list_name, list_content")
      .in("list_name", missing);
    if (!error && Array.isArray(data)) {
      for (const row of data as Array<{ list_name: string; list_content: unknown }>) {
        const vals = parseListContent(row.list_content);
        if (vals) {
          listCache.set(row.list_name, { values: vals, at: Date.now() });
          out[row.list_name] = vals;
        }
      }
    }
  }
  return out;
}

export async function getManagedList(ctx: ToolCtx, name: string): Promise<string[] | null> {
  const res = await getManagedLists(ctx, [name]);
  return res[name] ?? null;
}

export async function schemaWithManagedEnums(
  ctx: ToolCtx,
  schema: TableSchema,
  mapping: Record<string, string>,
  extra?: Record<string, unknown>,
  orderedLists: string[] = [],
): Promise<ToolResult> {
  const listNames = Array.from(new Set(Object.values(mapping)));
  const lists = listNames.length ? await getManagedLists(ctx, listNames) : {};
  const ordered = new Set(orderedLists);
  const columns = schema.columns.map((c) => {
    const listName = mapping[c.name];
    const values = listName ? lists[listName] : undefined;
    if (!values) return { ...c };
    return {
      ...c,
      enum_like: values,
      enum_source: `lists.${listName}`,
      ...(listName && ordered.has(listName)
        ? { ordered: true, order_note: "Values are listed in pipeline order; index 0 is the earliest stage." }
        : {}),
    };
  });
  const result = {
    ...schema,
    columns,
    ...(extra ?? {}),
    managed_lists_note:
      "Allowed values come from the managed lists in public.lists and are enforced by database triggers; they can change without a redeploy. Columns flagged `ordered` list their values in pipeline order.",
  };
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result) }],
    structuredContent: result as Record<string, unknown>,
  };
}
