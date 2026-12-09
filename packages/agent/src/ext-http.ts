// External HTTP-request toolset contributor (DEC-080).
//
// Injects single-call HTTP tools authored in the External Tools UI (DEC-080)
// and attached to the agent profile via agent_profile_external_tools. One
// registry row (agent_external_tools, tool_type='http_request') = exactly one
// model-facing tool — unlike ext-mcp, nothing is discovered at runtime: the
// input schema is DERIVED from the {{param}} placeholders in the admin's URL /
// headers / body templates.
//
// Contract highlights:
//  - Tool keys are `ext_http_<slug>` (sanitizeToolKey("http", slug, …)) —
//    shares the ext_ namespace with MCP tools (`ext_<server>_<tool>`); a
//    collision needs a contrived MCP slug and resolves by contributor order.
//  - No roster cache: params are recomputed per contribute() from the row
//    (cheap — three template scans) and the roster can never go stale.
//  - Per-tool isolation: a misconfigured row contributes nothing and produces
//    exactly one product_failures row; every other tool and the turn continue.
//  - Every execute error is an HttpToolError, prefixed "code: message"
//    (config_error | usage_error | http_error | timeout) so failure triage can
//    split admin config vs model args vs endpoint health — and every one goes
//    through withErrorGuard (hardcoded anti-hallucination wrapper).
//  - Secrets resolve server-side in executeHttpTool → resolveAuthHeaders; the
//    model never sees credentials, and auth headers always override any
//    template-supplied header of the same name.
//
// Registered as a side-effect import from agent-profile.ts (like ext-mcp), so
// every buildToolset() caller — agent-runtime turns AND sub-agent toolsets —
// composes HTTP tools with zero per-entrypoint wiring.

import { tool, jsonSchema } from "ai";
import { registerToolsetContributor, withErrorGuard, type ToolsetContributor } from "./toolset-registry.ts";
import { registerExtHttpWriteTools } from "./kernel/consumer-config.ts";
import type { AgentHttpToolRef } from "./agent-profile.ts"; // TYPE-ONLY (erased) — no runtime cycle
import {
  sanitizeToolKey,
  clampResult,
  extractParams,
  executeHttpTool,
  httpToolInputSchema,
  httpToolDescription,
  HttpToolError,
} from "./ext-mcp-helpers.ts";

const extHttpContributor: ToolsetContributor = {
  id: "ext-http",
  contribute: ({ ctx, profile, onFailure }) => {
    // Attached+enabled+active tools are resolved at profile-load time
    // (resolveAgentProfile) — this contributor does zero DB I/O.
    const httpTools = profile.http_tools ?? [];

    const tools: Record<string, unknown> = {};
    const usedNames = new Set<string>(); // dedupe across ALL HTTP tools in this toolset
    const writeKeys: string[] = [];
    const safeOnFailure = (toolName: string, args: Record<string, unknown>, error: string) => {
      if (!onFailure) return;
      try {
        onFailure({ toolName, args, error });
      } catch {
        // capture hook must never break the tool response
      }
    };

    for (const cfg of httpTools) {
      // Derive the schema from the row's templates. Issues here mean the row
      // was saved through a path that skipped validation (or was edited by
      // hand) — skip this ONE tool, report, keep the rest of the turn.
      const { params, issues } = extractParams(
        cfg.url_template,
        cfg.headers_template,
        cfg.body_template,
      );
      if (issues.length > 0) {
        safeOnFailure(
          `ext:http:${cfg.slug}`,
          { op: "configure" },
          `config_error: ${issues.map((i) => `${i.field}: ${i.message}`).join("; ")}`,
        );
        continue;
      }

      const key = sanitizeToolKey("http", cfg.slug, usedNames);
      // 2026-11-14 write classification (fail-safe, the DEC-115 philosophy):
      // a non-read-only tool whose method mutates (POST/PUT/PATCH/DELETE) is
      // a WRITE and card-gates under confirm_writes; GET and read_only=1 stay
      // ungated. Registered on the keys ACTUALLY contributed (dedupe-suffixed
      // included) — an all-GET/empty toolset registers the empty set, which
      // clears stale keys from a previous contribute in this process.
      if (cfg.read_only !== true && cfg.method !== "GET") writeKeys.push(key);
      tools[key] = tool({
        description: httpToolDescription(cfg.slug, cfg.description),
        inputSchema: jsonSchema<Record<string, unknown>>(httpToolInputSchema(params)),
        execute: async (args: Record<string, unknown>) => {
          try {
            const out = await executeHttpTool(cfg, args ?? {}, ctx.token);
            return clampResult(out.body);
          } catch (err) {
            // "code: message" — the code lets failure triage split config vs
            // usage vs endpoint health at a glance.
            const msg =
              err instanceof HttpToolError
                ? `${err.code}: ${err.message}`
                : err instanceof Error
                  ? err.message
                  : String(err);
            safeOnFailure(key, args ?? {}, msg);
            return { error: withErrorGuard(key, msg) };
          }
        },
      });
    }

    registerExtHttpWriteTools(writeKeys);
    return { tools };
  },
};

registerToolsetContributor(extHttpContributor);
