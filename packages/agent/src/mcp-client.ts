// Thin MCP client for ANY Streamable HTTP JSON-RPC server (MCP spec 2025-06-18).
// Used by the external-MCP toolset contributor (ext-mcp.ts) and the
// ext-mcp-admin test endpoint. The client is deliberately stateless per call —
// one fetch per JSON-RPC message; no socket, no long-lived SSE stream. Servers
// that answer as a single SSE frame are parsed; multi-frame streaming replies
// are NOT supported (non-streaming JSON is the norm when `Accept` includes
// application/json).
import { getBranding } from "./kernel/consumer-config.ts";

/** Tool annotations as defined by the MCP spec (all optional, hints only). */
export interface McpToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpToolDescriptor {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: McpToolAnnotations;
}

export interface McpCallResult {
  content?: Array<{ type: string; text?: string }>;
  structuredContent?: unknown;
  isError?: boolean;
}

export interface McpClientOptions {
  /** Full https:// endpoint of the server's Streamable HTTP transport. */
  endpoint: string;
  /** Auth headers, resolved by the CALLER (secrets never appear in config objects). */
  headers?: Record<string, string>;
  /** Per-JSON-RPC-call timeout. Default 20s. */
  timeoutMs?: number;
  /** MCP protocol revision to advertise at initialize. */
  protocolVersion?: string;
}

const DEFAULT_PROTOCOL_VERSION = "2025-06-18";
const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * Client identity for initialize: consumer branding's mcpClientName when a
 * pack has registered it, a neutral name otherwise. A missing pack must
 * degrade identity, never the handshake — getBranding() throws unconfigured,
 * and a throw inside initialize() used to be swallowed by the tolerant catch,
 * silently skipping the handshake and breaking every stateful server
 * (2026-10-20: ext-mcp-admin's Settings "Fetch tools" → "Server not
 * initialized" from n8n's MCP trigger was exactly this).
 */
function clientName(): string {
  try {
    return getBranding().mcpClientName;
  } catch {
    return "agent-kernel-mcp-client";
  }
}

export function createMcpClient(opts: McpClientOptions) {
  const endpoint = opts.endpoint.replace(/\/$/, "");
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const advertisedVersion = opts.protocolVersion ?? DEFAULT_PROTOCOL_VERSION;

  let rpcId = 0;
  let sessionId: string | null = null;
  let negotiatedVersion: string | null = null;
  // Why the last initialize handshake failed (null = succeeded or never ran).
  // Chained into later call errors when no session was ever established:
  // stateful servers reject session-less calls with misleading downstream
  // messages ("Server not initialized") — the operator needs the first cause.
  let initFailure: string | null = null;

  // Appended to response-level errors when the handshake never produced a
  // session — turns a downstream symptom into its root cause.
  function handshakeContext(): string {
    return initFailure && !sessionId
      ? ` (no MCP session — initialize failed first: ${initFailure})`
      : "";
  }

  async function rpc(
    method: string,
    params: Record<string, unknown>,
    opts2: { notification?: boolean; captureSession?: boolean } = {},
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      // Required by the MCP Streamable HTTP spec. Preferring a plain JSON reply
      // also keeps this thin client single-response (see file header).
      Accept: "application/json, text/event-stream",
      ...(opts.headers ?? {}),
    };
    // Spec: clients send the negotiated protocol version on subsequent requests.
    if (negotiatedVersion && !opts2.captureSession) {
      headers["MCP-Protocol-Version"] = negotiatedVersion;
    }
    if (sessionId) headers["Mcp-Session-Id"] = sessionId;

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          ...(opts2.notification ? {} : { id: ++rpcId }),
          method,
          ...(Object.keys(params).length > 0 || !opts2.notification ? { params } : {}),
        }),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const reason = err instanceof Error && err.name === "AbortError"
        ? `timed out after ${timeoutMs}ms`
        : err instanceof Error ? err.message : String(err);
      throw new Error(`MCP ${method} failed: ${reason}`);
    }

    const sessionHeader = res.headers.get("Mcp-Session-Id");
    if (sessionHeader) sessionId = sessionHeader;
    if (opts2.captureSession) {
      negotiatedVersion = res.headers.get("MCP-Protocol-Version") ?? negotiatedVersion;
    }

    // The abort timer stays armed through the BODY read — clearing it right
    // after fetch() only bounded time-to-headers, so a server trickling the
    // body could hang past timeoutMs. A mid-body abort gets the same message.
    let raw: string;
    try {
      raw = await res.text();
    } catch (err) {
      const reason = err instanceof Error && err.name === "AbortError"
        ? `timed out after ${timeoutMs}ms`
        : err instanceof Error ? err.message : String(err);
      throw new Error(`MCP ${method} failed: ${reason}`);
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) {
      throw new Error(
        `MCP ${method} failed (${res.status}): ${raw.slice(0, 400)}${handshakeContext()}`,
      );
    }
    // Notifications may be answered 202 with an empty body — nothing to parse.
    if (opts2.notification || raw.trim() === "") return {};

    // The server may answer as JSON or as a single SSE frame.
    let payload: unknown;
    if (raw.startsWith("event:") || raw.includes("\ndata:") || raw.startsWith("data:")) {
      const line = raw
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trim())
        .pop();
      payload = line ? JSON.parse(line) : {};
    } else {
      payload = JSON.parse(raw);
    }

    const body = payload as { result?: unknown; error?: { message?: string } };
    if (body.error) {
      throw new Error(
        (body.error.message || `MCP ${method} error`) + handshakeContext(),
      );
    }
    return body.result ?? {};
  }

  return {
    /**
     * MCP initialize handshake + notifications/initialized. Tolerant: some
     * minimal servers accept direct tools/list without a handshake — a 4xx
     * here is tolerated (session/version stay unset) so listing still works,
     * but the failure REASON is kept and chained into any later
     * session-required rejection instead of being lost.
     */
    async initialize(): Promise<void> {
      try {
        const result = (await rpc(
          "initialize",
          {
            protocolVersion: advertisedVersion,
            capabilities: {},
            // S5: client identification is consumer branding when a pack has
            // registered it; a neutral fallback otherwise (see clientName) —
            // identity must never abort the handshake.
            clientInfo: { name: clientName(), version: "1.0.0" },
          },
          { captureSession: true },
        )) as { protocolVersion?: string } | null;
        if (result?.protocolVersion) negotiatedVersion = result.protocolVersion;
        else if (!negotiatedVersion) negotiatedVersion = advertisedVersion;
        // Post-initialize notification; server may reply 202/empty (handled above).
        await rpc("notifications/initialized", {}, { notification: true });
        initFailure = null;
      } catch (err) {
        // Tolerated (stateless servers keep working) — but never silent.
        initFailure = err instanceof Error ? err.message : String(err);
        negotiatedVersion = negotiatedVersion ?? advertisedVersion;
      }
    },

    async listTools(): Promise<McpToolDescriptor[]> {
      const result = (await rpc("tools/list", {})) as { tools?: McpToolDescriptor[] };
      return result.tools ?? [];
    },

    async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
      return (await rpc("tools/call", { name, arguments: args })) as McpCallResult;
    },
  };
}

export type McpClient = ReturnType<typeof createMcpClient>;
