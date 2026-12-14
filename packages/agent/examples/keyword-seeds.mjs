// Offline example. Inspect the catalog with --manifest, or run it on loopback.
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { keywordSeeds as integration } from "@frontbase/agent/keyword-seeds";

if (process.argv.includes("--manifest")) {
  console.log(JSON.stringify(integration.manifest, null, 2));
} else {
  const token = process.env.FRONTBASE_DEMO_TOKEN || randomBytes(32).toString("hex");
  const handle = integration.handler({
    tenant: "demo",
    authenticate: async req => req.headers.get("authorization") === "Bearer " + token
      ? { tenant: "demo", subject: "local", permissions: ["keywords.prepare"] } : null,
  });
  const server = createServer(async (req, res) => {
    if (req.url !== "/mcp") return res.writeHead(404).end();
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 65536) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const response = await handle(new Request("http://127.0.0.1/mcp", {
        method: req.method, headers: req.headers,
        body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
      }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(await response.text());
    } catch {
      res.writeHead(400).end();
    }
  });
  server.listen(0, "127.0.0.1", () => {
    console.log("Endpoint http://127.0.0.1:" + server.address().port + "/mcp");
    if (!process.env.FRONTBASE_DEMO_TOKEN) console.log("Temporary local bearer token", token);
  });
}
