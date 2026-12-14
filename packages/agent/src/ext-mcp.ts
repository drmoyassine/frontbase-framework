// External-MCP toolset contributor (DEC-079).
//
// Injects tools from third-party MCP servers (Streamable HTTP) attached to the
// agent profile via agent_profile_mcp_servers. One registry row per server
// (agent_mcp_servers); the same server can be attached to ANY profile — the
// skills/subagents reuse pattern.
//
// Contract highlights:
//  - Tool keys are `ext_<slug>_<toolname>` — provider-safe (OpenAI/Gemini
//    reject colons) and collision-free with CRM tools (bare names) and
//    sub-agents (`sub_<slug>`).
//  - The server roster (tools/list) is cached per isolate for LIST_TTL_MS
//    (5 min); a failing server is negative-cached for NEG_TTL_MS (30 s) so a
//    down server never breaks a turn nor gets re-hammered.
//  - A server that fails (auth, timeout, bad config) contributes NOTHING and
//    produces exactly one product_failures row via onFailure — the turn and
//    every other server continue.
//  - Every model-facing error goes through withErrorGuard (hardcoded
//    anti-hallucination wrapper, same as CRM tools).
//  - Secrets are resolved server-side in resolveAuthHeaders; the model only
//    ever sees tool names/descriptions/schemas — never credentials.
//
// Registered as a side-effect import from agent-profile.ts, so every
// buildToolset() caller (agent-runtime turns AND sub-agent toolsets) composes
// external tools with zero per-entrypoint wiring.

import { tool, jsonSchema } from "ai";
import { registerToolsetContributor, withErrorGuard, type ToolsetContributor } from "./toolset-registry.ts";
import { createMcpClient, type McpToolDescriptor } from "./mcp-client.ts";
import type { AgentMcpServerRef } from "./agent-profile.ts"; // TYPE-ONLY (erased) — no runtime cycle
import {
  sanitizeToolKey,
  clampDescription,
  clampResult,
  filterTools,
  toInputSchema,
  resolveAuthHeaders,
  configHash,
} from "./ext-mcp-helpers.ts";

const LIST_TTL_MS = 5 * 60_000;
const NEG_TTL_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 20_000;

/** Roster cache: shared across turns/sub-agents/profiles in this isolate. */
const listCache = new Map<string, { at: number; tools: McpToolDescriptor[] }>();
/** In-flight dedup so concurrent runs (turn + sub-agents) share one tools/list. */
const inflight = new Map<string, Promise<McpToolDescriptor[]>>();

async function listToolsCached(
  server: AgentMcpServerRef,
  client: ReturnType<typeof createMcpClient>,
): Promise<McpToolDescriptor[]> {
  // A caller-specific roster must never populate or reuse the shared cache.
  if (server.auth_mode === "caller_jwt") return client.listTools();
  const key = `${server.id}:${configHash(server)}`;
  const hit = listCache.get(key);
  // Empty roster doubles as the negative marker (down server) — short TTL.
  const ttl = hit && hit.tools.length === 0 ? NEG_TTL_MS : LIST_TTL_MS;
  if (hit && Date.now() - hit.at < ttl) return hit.tools;

  const pending = inflight.get(key);
  if (pending) return pending;

  const p = (async () => {
    try {
      const tools = await client.listTools();
      listCache.set(key, { at: Date.now(), tools });
      return tools;
    } catch (err) {
      // Negative cache: within NEG_TTL_MS, later contribute calls silently
      // contribute nothing (the failure was reported on the call that hit it).
      listCache.set(key, { at: Date.now(), tools: [] });
      throw err;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

const extMcpContributor: ToolsetContributor = {
  id: "ext-mcp",
  contribute: async ({ ctx, profile, onFailure }) => {
    // Attached+enabled+active servers are resolved at profile-load time
    // (resolveAgentProfile) — this contributor does zero DB I/O.
    const servers = profile.mcp_servers ?? [];
    if (servers.length === 0) return { tools: {} };

    const tools: Record<string, unknown> = {};
    const usedNames = new Set<string>(); // dedupe across ALL servers in this toolset
    const safeOnFailure = (toolName: string, args: Record<string, unknown>, error: string) => {
      if (!onFailure) return;
      try {
        onFailure({ toolName, args, error });
      } catch {
        // capture hook must never break the tool response
      }
    };

    await Promise.allSettled(
      servers.map(async (server) => {
        try {
          const client = createMcpClient({
            endpoint: server.endpoint_url,
            // Throws on a configured-but-missing edge secret → server-level catch.
            headers: resolveAuthHeaders(server, ctx.token),
            timeoutMs: server.timeout_ms ?? DEFAULT_TIMEOUT_MS,
          });
          await client.initialize(); // tolerant handshake (see mcp-client.ts)
          const descriptors = await listToolsCached(server, client);

          for (const d of filterTools(descriptors, {
            allowlist: server.tool_allowlist,
            readOnly: server.read_only,
          })) {
            const key = sanitizeToolKey(server.slug, d.name, usedNames);
            tools[key] = tool({
              description: clampDescription(d, server.slug),
              inputSchema: jsonSchema<Record<string, unknown>>(toInputSchema(d.inputSchema)),
              execute: async (args: Record<string, unknown>) => {
                try {
                  const result = await client.callTool(d.name, args ?? {});
                  if (result.isError) {
                    const text =
                      result.content?.map((c) => c.text).filter(Boolean).join("\n") ||
                      "Tool call failed";
                    safeOnFailure(key, args ?? {}, text);
                    return { error: withErrorGuard(key, text) };
                  }
                  return clampResult(
                    result.structuredContent ??
                      result.content?.map((c) => c.text).filter(Boolean).join("\n") ??
                      {},
                  );
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err);
                  safeOnFailure(key, args ?? {}, msg);
                  return { error: withErrorGuard(key, msg) };
                }
              },
            });
          }
        } catch (err) {
          // Server down / bad auth / missing secret: contribute nothing, one
          // failure row, turn continues.
          const msg = err instanceof Error ? err.message : String(err);
          safeOnFailure(`ext:${server.slug}`, { op: "tools/list" }, msg);
        }
      }),
    );

    return {
      tools,
      cleanup: () => {
        // Near-no-op by design: the MCP client is a stateless fetch wrapper
        // (no socket or server-side session we must close), and per-run
        // closures are GC'd with the toolset. The roster TTL cache is
        // deliberately NOT cleared — it is shared across runs in this isolate.
      },
    };
  },
};

registerToolsetContributor(extMcpContributor);
