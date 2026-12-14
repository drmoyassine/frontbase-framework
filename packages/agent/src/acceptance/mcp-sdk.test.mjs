import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { z } from "zod/v4";
import { defineIntegration, defineTool } from "@frontbase/agent/mcp-sdk";
import { createMcpClient } from "../../dist/mcp-client.js";
import { TOOLSET_CONTRIBUTORS } from "@frontbase/agent/toolset-registry";
import "@frontbase/agent/ext-mcp";

const info = { id: "example.catalog", title: "Example catalog", version: "1.0.0" };
const read = defineTool({
  name: "lookup", description: "Look up a sample item", effect: "read",
  permission: "catalog.read", fields: { item: z.string().min(1) },
  run({ item }, { principal }) {
    if (item === "fail") throw Error("sensitive provider message");
    return { item, tenant: principal.tenant };
  },
});
const identities = new Map([
  ["reader", { tenant: "one", subject: "alice", permissions: ["catalog.read"] }],
  ["writer", { tenant: "one", subject: "bob", permissions: ["catalog.write"] }],
  ["other", { tenant: "two", subject: "alice", permissions: ["catalog.read"] }],
]);
const options = {
  tenant: "one",
  authenticate: async req => identities.get(req.headers.get("authorization")?.split(" ")[1]) ?? null,
};

test("the runnable keyword example preserves Arabic and English spelling", { timeout: 10000 }, async t => {
  const token = randomUUID();
  const child = spawn(process.execPath, [fileURLToPath(new URL("../../examples/keyword-seeds.mjs", import.meta.url))], {
    env: { ...process.env, FRONTBASE_DEMO_TOKEN: token }, stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => child.kill());
  let output = "";
  for await (const chunk of child.stdout) {
    output += chunk;
    if (output.includes("\n")) break;
  }
  assert.match(output, /^Endpoint http:\/\/127\.0\.0\.1:\d+\/mcp\s*$/);
  const client = createMcpClient({ endpoint: output.trim().slice(9), headers: { Authorization: "Bearer " + token } });
  await client.initialize();
  const result = await client.callTool("prepare_keywords", { keywords: [" الكويت ", "Kuwait", "kuwait", "الكويت"] });
  assert.deepEqual(result.structuredContent, { keywords: ["الكويت", "Kuwait"], duplicatesRemoved: 2 });
});

test("manifest is serializable and contains only tool metadata", () => {
  const { manifest } = defineIntegration(info, [read]);
  assert.deepEqual(JSON.parse(JSON.stringify(manifest)), manifest);
  assert.equal(manifest.tools[0].inputSchema.additionalProperties, false);
  assert.deepEqual(manifest.tools[0].inputSchema.required, ["item"]);
  assert.throws(() => defineIntegration(info, [read, read]));
});

test("FrontAgent discovers per-caller tools over HTTP and the handler enforces grants", async t => {
  const changed = [];
  const write = defineTool({
    name: "archive", description: "Archive a sample item", effect: "write",
    permission: "catalog.write", fields: { item: z.string().trim() },
    run({ item }) { changed.push(item); return { archived: item }; },
  });
  const integration = defineIntegration(info, [read, write]);
  let approval;
  const handler = integration.handler({ ...options, approve: async request => {
    if (!approval || !assertRequest(request, approval)) return false;
    approval = undefined;
    return true;
  } });
  function assertRequest(request, item) {
    return request.tool === "archive" && request.args.item === item &&
      request.principal.subject === "bob" && request.integration === info.id;
  }
  const server = createServer(async (req, res) => {
    const response = await handler(new Request("http://localhost/mcp", {
      method: req.method, headers: req.headers, body: req, duplex: "half",
    }));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  });
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const endpoint = "http://127.0.0.1:" + server.address().port + "/mcp";
  const client = token => createMcpClient({ endpoint, headers: { Authorization: "Bearer " + token } });
  const contributor = TOOLSET_CONTRIBUTORS.find(c => c.id === "ext-mcp");
  const discover = async (token, read_only = false) => (await contributor.contribute({
    ctx: { token }, profile: { mcp_servers: [{
      id: "same-registration", slug: "demo", endpoint_url: endpoint, auth_mode: "caller_jwt", read_only,
    }] },
  })).tools;
  const tools = await discover("reader");
  assert.deepEqual(Object.keys(tools), ["ext_demo_lookup"]);
  assert.deepEqual(await tools.ext_demo_lookup.execute({ item: "A" }), { item: "A", tenant: "one" });
  assert.deepEqual(Object.keys(await discover("writer")), ["ext_demo_archive"]);
  assert.deepEqual(Object.keys(await discover("writer", true)), []);
  await assert.rejects(client("other").listTools(), /403/);
  await assert.rejects(client("unknown").listTools(), /401/);
  await assert.rejects(client("reader").callTool("archive", { item: "A" }), /Unknown tool/);
  await assert.rejects(client("reader").callTool("lookup", { item: "A", tenant: "two" }), /Invalid tool/);
  const failure = await client("reader").callTool("lookup", { item: "fail" });
  assert.equal(failure.isError, true);
  assert.doesNotMatch(JSON.stringify(failure), /sensitive/);
  approval = "A";
  const archive = item => client("writer").callTool("archive", { item });
  await assert.rejects(archive("B"), /Approval required/);
  assert.deepEqual(changed, []);
  assert.deepEqual((await archive(" A ")).structuredContent, { archived: "A" });
  await assert.rejects(archive("A"), /Approval required/);
  assert.deepEqual(changed, ["A"]);
  const locked = integration.handler(options);
  const request = origin => new Request(endpoint, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer writer",
      ...(origin ? { origin } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: 1 }),
  });
  assert.deepEqual((await (await locked(request())).json()).result.tools, []);
  assert.equal((await locked(request("https://example.invalid"))).status, 403);
});
