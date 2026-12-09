// Regression tests for the 2026-10-20 mcp-client handshake incident:
// initialize() built clientInfo from getBranding(), which throws when no
// consumer pack has registered branding; the tolerant catch swallowed the
// throw, so stateful Streamable HTTP servers (e.g. n8n's MCP Server Trigger)
// rejected every subsequent tools/list with a misleading "Server not
// initialized". Hermetic — spins a local stateful MCP server per test, no
// network, no branding assumptions (identity falls back when unconfigured).
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { createMcpClient } from "./mcp-client.ts";

function statefulServer(
  handler: (req: Request) => Response | Promise<Response>,
): Promise<{ endpoint: string; shutdown: () => Promise<void> }> {
  const server = Deno.serve({ port: 0 }, handler);
  const { port } = server.addr as Deno.NetAddr;
  return Promise.resolve({
    endpoint: `http://127.0.0.1:${port}/mcp`,
    shutdown: () => server.shutdown(),
  });
}

Deno.test("mcp-client: identity never aborts the handshake; session carries to tools/list", async () => {
  const seen: { clientName?: unknown; sessionOnList?: string | null } = {};
  const { endpoint, shutdown } = await statefulServer(async (req) => {
    const msg = await req.json();
    const method = (msg as { method?: string }).method;
    const session = req.headers.get("Mcp-Session-Id");
    if (method === "initialize") {
      seen.clientName = (msg as { params?: { clientInfo?: { name?: string } } }).params
        ?.clientInfo?.name;
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: (msg as { id?: number }).id,
          result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "t", version: "0" } },
        }),
        { status: 200, headers: { "Content-Type": "application/json", "Mcp-Session-Id": "sess-1" } },
      );
    }
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    if (method === "tools/list") {
      seen.sessionOnList = session;
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: (msg as { id?: number }).id,
          result: { tools: [{ name: "scrape" }] },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32601, message: `unexpected ${method}` }, id: null }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  try {
    const client = createMcpClient({ endpoint, timeoutMs: 2_000 });
    await client.initialize(); // must resolve WITHOUT throwing (no branding dependency)
    const tools = await client.listTools();
    assertEquals(tools.map((t) => t.name), ["scrape"]);
    assertEquals(typeof seen.clientName, "string");
    assertEquals((seen.clientName as string).length > 0, true);
    assertEquals(seen.sessionOnList, "sess-1");
  } finally {
    await shutdown();
  }
});

Deno.test("mcp-client: tolerated initialize failure chains into the next call's error", async () => {
  const { endpoint, shutdown } = await statefulServer(async (req) => {
    const msg = await req.json();
    const method = (msg as { method?: string }).method;
    if (method === "initialize") {
      return new Response("handshake exploded", { status: 500 });
    }
    // The n8n shape: session-less call → JSON-RPC error, 200 OK transport.
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Bad Request: Server not initialized" },
        id: null,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  });
  try {
    const client = createMcpClient({ endpoint, timeoutMs: 2_000 });
    await client.initialize(); // tolerant: resolves despite the 500
    let caught: Error | null = null;
    try {
      await client.listTools();
    } catch (e) {
      caught = e as Error;
    }
    assertEquals(caught !== null, true);
    // Downstream symptom AND the swallowed root cause, in one message.
    assertStringIncludes(caught!.message, "Server not initialized");
    assertStringIncludes(caught!.message, "initialize failed first");
    assertStringIncludes(caught!.message, "MCP initialize failed (500)");
  } finally {
    await shutdown();
  }
});
