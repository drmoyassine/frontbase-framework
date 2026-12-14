/** Stateless MCP tools for trusted, host-installed integrations. No ambient credentials. */
import { z } from "zod/v4";

const protocol = "2025-06-18";
const identifier = z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/);
const metadata = z.strictObject({
  id: identifier,
  title: z.string().trim().min(1).max(100),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
});
const toolInfo = z.strictObject({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,47}$/),
  description: z.string().trim().min(1).max(1024),
  permission: identifier,
  effect: z.enum(["read", "write"]),
});
type ToolInfo = z.infer<typeof toolInfo>;
export interface Principal {
  tenant: string;
  subject: string;
  permissions: readonly string[];
}
type Invocation = { principal: Principal; signal: AbortSignal };
type Output = Record<string, unknown>;

export function defineTool<S extends z.ZodRawShape>(spec: ToolInfo & {
  fields: S;
  run: (args: z.output<z.ZodObject<S>>, context: Invocation) => Output | Promise<Output>;
}) {
  const { fields, run, ...info } = spec;
  const details = toolInfo.parse(info);
  const schema = z.strictObject(fields);
  const inputSchema = z.toJSONSchema(schema, { io: "input" });
  return { ...details, inputSchema, parse: (args: unknown) => {
    const parsed = schema.safeParse(args);
    if (!parsed.success) return null;
    return { args: parsed.data, execute: (context: Invocation) => run(parsed.data, context) };
  } };
}

type Tool = ReturnType<typeof defineTool>;
export function defineIntegration(info: z.input<typeof metadata>, tools: readonly Tool[]) {
  const identity = metadata.parse(info);
  const registry = new Map(tools.map(t => [t.name, { ...t }]));
  if (!tools.length || registry.size !== tools.length) throw new Error("Expected unique tools");
  const manifest = {
    ...identity, schemaVersion: 1, transport: "streamable-http", protocol,
    tools: tools.map(({ parse: _, ...descriptor }) => descriptor),
  };
  return { manifest,
    // Compose trusted integrations without publishing executable definitions in the catalog.
    definitions: () => [...registry.values()].map(tool => ({ ...tool })),
    handler(options: {
    tenant: string;
    authenticate: (request: Request) => Promise<Principal | null>;
    /** Host checks and consumes an independent approval for this exact operation. */
    approve?: (request: { integration: string; version: string; principal: Principal;
      tool: string; args: unknown }) => Promise<boolean>;
    origins?: readonly string[];
  }) {
    if (!options.tenant) throw new Error("Tenant required");
    return async (request: Request): Promise<Response> => {
      const origin = request.headers.get("origin");
      if (origin !== null && !options.origins?.includes(origin)) return new Response(null, { status: 403 });
      if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
      if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
        return new Response(null, { status: 415 });
      let principal;
      try { principal = await options.authenticate(request); }
      catch { return new Response(null, { status: 503 }); }
      if (!principal) return new Response(null, { status: 401 });
      if (!principal.subject || principal.tenant !== options.tenant) return new Response(null, { status: 403 });
      const actor = principal;
      const visible = (t: Tool) => actor.permissions.includes(t.permission)
        && (t.effect === "read" || !!options.approve);
      let id: string | number | null = null;
      const reply = (result: unknown) => Response.json({ jsonrpc: "2.0", id, result },
        { headers: { "Cache-Control": "no-store" } });
      const error = (code: number, message: string) =>
        Response.json({ jsonrpc: "2.0", id, error: { code, message } });
      let body: unknown;
      try { body = await request.json(); } catch { return error(-32700, "Parse error"); }
      const parsed = envelope.safeParse(body);
      if (!parsed.success) return error(-32600, "Invalid request");
      const rpc = parsed.data;
      if (rpc.id === undefined) return new Response(null, { status: 202 });
      id = rpc.id;
      switch (rpc.method) {
        case "initialize":
          return reply({ protocolVersion: protocol, capabilities: { tools: {} },
            serverInfo: { name: identity.id, version: identity.version } });
        case "ping": return reply({});
        case "tools/list":
          return reply({ tools: [...registry.values()].filter(visible).map(t => ({
            name: t.name, description: t.description, inputSchema: t.inputSchema,
            annotations: { readOnlyHint: t.effect === "read" },
          })) });
        case "tools/call": {
          const call = callParams.safeParse(rpc.params);
          if (!call.success) return error(-32602, "Invalid parameters");
          const t = registry.get(call.data.name);
          if (!t || !visible(t)) return error(-32602, "Unknown tool");
          try {
            const args = call.data.arguments ?? {};
            const invocation = t.parse(args);
            if (!invocation) return error(-32602, "Invalid tool arguments");
            if (t.effect === "write" && await options.approve?.({
              integration: identity.id, version: identity.version, principal: actor,
              tool: t.name, args: structuredClone(invocation.args),
            }) !== true) return error(-32001, "Approval required");
            request.signal.throwIfAborted();
            const result = await invocation.execute({ principal: actor, signal: request.signal });
            return reply({ structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] });
          } catch {
            return reply({ isError: true, content: [{ type: "text", text: "Tool execution failed" }] });
          }
        }
        default: return error(-32601, "Method not found");
      }
    };
  } };
}

const envelope = z.object({
  jsonrpc: z.literal("2.0"), id: z.union([z.string(), z.number().int()]).optional(),
  method: z.string(), params: z.unknown().optional(),
});
const callParams = z.object({ name: z.string(), arguments: z.record(z.string(), z.unknown()).optional() });
