import { z } from 'zod';
import { Phase2Store, frontAgentApiPath, frontAgentMcpPath, resolveFrontAgentKey } from '@frontbase/backend';
import type { DbRunner } from '@frontbase/edge-infra';
import { clockTool } from '../../../packages/frontagent/src/tools.js';

const modelsPath = frontAgentApiPath + '/models';
const chatPath = frontAgentApiPath + '/chat/completions';
const maxBody = 128 * 1024;
const functionName = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const content = z.string().max(32_000);
const functionCall = z.object({ name: functionName, arguments: content });
const messages = z.discriminatedUnion('role', [
    z.object({ role: z.literal('system'), content }),
    z.object({ role: z.literal('user'), content }),
    z.object({ role: z.literal('assistant'), content: content.nullish(), tool_calls: z.array(z.object({
        id: z.string().min(1).max(256), type: z.literal('function'), function: functionCall,
    })).max(16).optional() }),
    z.object({ role: z.literal('tool'), content, tool_call_id: z.string().min(1).max(256) }),
]);
const tokens = z.number().int().min(1).max(1024);
const chatInput = z.object({
    model: z.string().min(1).max(128),
    messages: z.array(messages).min(1).max(100),
    stream: z.boolean().default(false),
    stream_options: z.object({ include_usage: z.boolean().optional() }).optional(),
    max_tokens: tokens.optional(),
    max_completion_tokens: tokens.optional(),
    temperature: z.number().min(0).max(2).optional(),
    top_p: z.number().gt(0).max(1).optional(),
    stop: z.union([z.string().max(256), z.array(z.string().max(256)).max(4)]).optional(),
    tools: z.array(z.object({ type: z.literal('function'), function: z.object({
        name: functionName, description: z.string().max(2048).optional(),
        parameters: z.record(z.unknown()).optional(),
    }) })).max(16).optional(),
    tool_choice: z.union([z.enum(['none', 'auto', 'required']), z.object({
        type: z.literal('function'), function: z.object({ name: functionName }),
    })]).optional(),
    parallel_tool_calls: z.boolean().optional(),
}).strict();

class FrontAgentError extends Error {
    constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

async function readJson(request: Request) {
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
        throw new FrontAgentError(415, 'unsupported_media_type', 'Send an application/json request.');
    }
    const tooLarge = () => new FrontAgentError(413, 'body_too_large', 'The request exceeds 128 KiB.');
    if (Number(request.headers.get('content-length')) > maxBody) throw tooLarge();
    const reader = request.body?.getReader();
    const chunks = [];
    let size = 0;
    try {
        if (reader) while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if ((size += value.byteLength) > maxBody) {
                await reader.cancel();
                throw tooLarge();
            }
            chunks.push(value);
        }
    } finally {
        reader?.releaseLock();
    }
    try {
        return JSON.parse(Buffer.concat(chunks, size).toString('utf8')) as unknown;
    } catch {
        throw new FrontAgentError(400, 'invalid_json', 'The request body is not valid JSON.');
    }
}

/** Dedicated Compose inference transport. Never forward caller headers or URLs. */
export function requestHostedCompletion(model: string, payload: object, signal?: AbortSignal) {
    return fetch('http://frontagent:8080/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...payload, model, chat_template_kwargs: { enable_thinking: false } }),
        redirect: 'error',
        signal,
    });
}

const responseHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const streamHeaders = { ...responseHeaders, 'X-Accel-Buffering': 'no' };

export function createHostedFrontAgent(runner: DbRunner, model: string, publicOrigin: string | undefined) {
    let inFlight = false;
    async function complete(input: object, stream: boolean, signal: AbortSignal) {
        if (inFlight) throw new FrontAgentError(429, 'model_busy', 'FrontAgent is handling another request.');
        inFlight = true;
        const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(180_000)]);
        const release = () => { inFlight = false; };
        try {
            const result = await requestHostedCompletion(model, input, requestSignal);
            const contentType = stream ? 'text/event-stream' : 'application/json';
            if (!result.ok || !result.body || !result.headers.get('content-type')?.startsWith(contentType)) {
                await result.body?.cancel();
                if (result.status === 400) throw new FrontAgentError(400, 'model_rejected_input', 'The model rejected the input. Check the conversation length and tool parameters.');
                throw new FrontAgentError(503, 'model_unavailable', 'The hosted model is unavailable.');
            }
            const reader = result.body.getReader();
            let finished = false;
            const finish = () => {
                if (finished) return;
                finished = true;
                requestSignal.removeEventListener('abort', finish);
                release();
            };
            requestSignal.addEventListener('abort', finish, { once: true });
            if (requestSignal.aborted) finish();
            const body = new ReadableStream<Uint8Array>({
                async pull(controller) {
                    try {
                        const { done, value } = await reader.read();
                        if (done) { finish(); controller.close(); }
                        else controller.enqueue(value);
                    } catch (error) {
                        finish();
                        controller.error(error);
                    }
                },
                async cancel() {
                    try { await reader.cancel(); } finally { finish(); }
                },
            });
            return new Response(body, { headers: { ...streamHeaders, 'Content-Type': contentType } });
        } catch (error) {
            release();
            if (error instanceof FrontAgentError) throw error;
            throw new FrontAgentError(503, 'model_unavailable', 'The hosted model is unavailable.');
        }
    }

    async function mcp(request: Request, tenant: string, body: unknown) {
        const [{ Server }, { WebStandardStreamableHTTPServerTransport }, types] = await Promise.all([
            import('@modelcontextprotocol/sdk/server/index.js'),
            import('@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'),
            import('@modelcontextprotocol/sdk/types.js'),
        ]);
        const server = new Server({ name: 'FrontAgent', version: '0.1.0' }, { capabilities: { tools: {} } });
        const empty = { type: 'object' as const, properties: {}, additionalProperties: false };
        const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
        server.setRequestHandler(types.ListToolsRequestSchema, () => ({ tools: [
            { name: clockTool.name, description: 'Read the current time and timezone on the Frontbase server.', inputSchema: empty, annotations: readOnly },
            { name: 'list_engines', description: 'Read Edge Compute inventory for the key’s workspace.', inputSchema: empty, annotations: readOnly },
            { name: 'frontagent_chat', description: 'Generate a reply with the hosted FrontAgent.', annotations: readOnly, inputSchema: {
                type: 'object', required: ['prompt'], additionalProperties: false,
                properties: { prompt: { type: 'string', minLength: 1, maxLength: 16000 } },
            } },
        ] }));
        server.setRequestHandler(types.CallToolRequestSchema, async ({ params }, extra) => {
            const result = (text: string, isError = false) => ({ content: [{ type: 'text' as const, text }], ...(isError && { isError }) });
            const args = params.arguments ?? {};
            if (params.name === 'frontagent_chat') {
                const input = z.object({ prompt: z.string().trim().min(1).max(16000) }).strict().safeParse(args);
                if (!input.success) return result('Supply a prompt of up to 16000 characters.', true);
                try {
                    const reply = await complete({ stream: true, max_tokens: 512, messages: [
                        { role: 'user', content: input.data.prompt },
                    ] }, true, AbortSignal.any([request.signal, extra.signal]));
                    let text = '';
                    let progress = 0;
                    const progressToken = extra._meta?.progressToken;
                    for await (const delta of contentDeltas(reply.body!)) {
                        text += delta;
                        if (progressToken != null) await extra.sendNotification({
                            method: 'notifications/progress', params: { progressToken, progress: ++progress, message: delta },
                        });
                    }
                    return result(text);
                } catch (error) {
                    return result(error instanceof FrontAgentError ? error.message : 'Hosted generation failed.', true);
                }
            }
            if (Object.keys(args).length) return result('This tool accepts no arguments.', true);
            if (params.name === clockTool.name) return result(JSON.stringify(await clockTool.run(args, extra.signal)));
            if (params.name === 'list_engines') {
                const rows = await new Phase2Store(runner, tenant).listEdgeResources('engine');
                return result(JSON.stringify([
                    { name: 'Self-host Edge', provider: 'node', active: true },
                    ...rows.slice(0, 100).map(row => ({ name: row.name, provider: row.provider, active: row.status === 'active' })),
                ]));
            }
            throw new types.McpError(types.ErrorCode.InvalidParams, 'Unknown FrontAgent tool');
        });
        const transport = new WebStandardStreamableHTTPServerTransport();
        await server.connect(transport);
        const result = await transport.handleRequest(request, { parsedBody: body });
        return new Response(result.body, {
            status: result.status, headers: { ...Object.fromEntries(result.headers), ...streamHeaders },
        });
    }

    return async (request: Request): Promise<Response | undefined> => {
        const path = new URL(request.url).pathname;
        if (path !== modelsPath && path !== chatPath && path !== frontAgentMcpPath) return undefined;
        try {
            const origin = request.headers.get('origin');
            if (origin !== null && origin !== publicOrigin) throw new FrontAgentError(403, 'invalid_origin', 'The request origin is not allowed.');
            const tenant = await resolveFrontAgentKey(runner, request.headers.get('authorization'));
            if (!tenant) throw new FrontAgentError(401, 'invalid_api_key', 'A valid hosted FrontAgent bearer key is required.');
            const method = path === modelsPath ? 'GET' : 'POST';
            if (request.method !== method) return new Response(null, { status: 405, headers: { ...responseHeaders, Allow: method } });
            if (path === modelsPath) return Response.json({ object: 'list', data: [{ id: model, object: 'model', created: 0, owned_by: 'frontbase' }] }, { headers: responseHeaders });
            const body = await readJson(request);
            if (path === frontAgentMcpPath) return await mcp(request, tenant, body);
            const input = chatInput.safeParse(body);
            if (!input.success) throw new FrontAgentError(400, 'invalid_request', 'Invalid chat parameters.');
            if (input.data.model !== model) throw new FrontAgentError(404, 'model_not_found', 'Unknown hosted model.');
            const { max_completion_tokens, max_tokens, stream, ...params } = input.data;
            return await complete({ ...params, stream, max_tokens: max_completion_tokens ?? max_tokens ?? 512 }, stream, request.signal);
        } catch (error) {
            const failure = error instanceof FrontAgentError ? error : new FrontAgentError(503, 'unavailable', 'Hosted FrontAgent is unavailable.');
            return Response.json({ error: { message: failure.message, type: failure.code, code: failure.code } }, {
                status: failure.status,
                headers: {
                    ...responseHeaders,
                    ...(failure.status === 401 && { 'WWW-Authenticate': 'Bearer realm="FrontAgent"' }),
                    ...(failure.status === 429 && { 'Retry-After': '2' }),
                },
            });
        }
    };
}

async function* contentDeltas(body: ReadableStream<Uint8Array>) {
    const decoder = new TextDecoder();
    const reader = body.getReader();
    let pending = '';
    try {
        while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            pending += decoder.decode(chunk.value, { stream: true });
            const lines = pending.split('\n');
            pending = lines.pop()!;
            for (const line of lines) {
                if (!line.startsWith('data:')) continue;
                const data = line.slice(5).trim();
                if (data === '[DONE]') return;
                const choice = JSON.parse(data).choices?.[0]?.delta;
                if (typeof choice?.content === 'string' && choice.content) yield choice.content as string;
            }
        }
        throw new FrontAgentError(502, 'stream_interrupted', 'The model stream ended early.');
    } finally {
        try { await reader.cancel(); } finally { reader.releaseLock(); }
    }
}
