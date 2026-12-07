import type { Hono } from 'hono';
import { z } from 'zod';
import { bodyLimit } from 'hono/body-limit';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { KeyValueStore } from '../store.js';
import type { DbRunner } from '@frontbase/edge-infra';

type App = Hono<{ Variables: ConsoleAuthVars }>;
type Principal = ConsoleAuthVars['principal'];
const uuid = z.string().uuid();
const argsObject = z.record(z.string(), z.unknown());
const toolList = [
    { name: 'local_date', label: 'Device date and time', description: 'Current date and time.', method: 'GET', path: '' },
    { name: 'list_engines', label: 'List edge engines', description: 'List workspace edge engines. No arguments.', method: 'GET', path: '/api/edge-engines/' },
    { name: 'engine_info', label: 'Get edge engine', description: 'Read one engine. Arguments: id.', method: 'GET', path: '/api/edge-engines/:id' },
    { name: 'engine_status', label: 'Check edge engine health', description: 'Check the Local Edge engine. No arguments.', method: 'GET', path: '/api/edge-engines/local-edge/health-check' },
    { name: 'pages_list', label: 'List pages', description: 'List workspace pages. No arguments.', method: 'GET', path: '/api/pages/' },
    { name: 'pages_get', label: 'Get page', description: 'Read one page. Arguments: id.', method: 'GET', path: '/api/pages/:id/' },
    { name: 'pages_update', label: 'Edit page title or description', description: 'Change page metadata. Arguments: id, title and/or description.', method: 'PUT', path: '/api/pages/:id/' },
    { name: 'styles_list', label: 'List themes', description: 'Read the workspace themes. No arguments.', method: 'GET', path: '/api/themes/' },
    { name: 'styles_get', label: 'Get theme', description: 'Read one theme. Arguments: id.', method: 'GET', path: '/api/themes/:id/' },
    { name: 'styles_update', label: 'Update theme', description: 'Update a theme. Arguments: id, styles_data.', method: 'PUT', path: '/api/themes/:id/' },
    { name: 'styles_create', label: 'Create theme', description: 'Create a theme. Arguments: name, component_type, styles_data.', method: 'POST', path: '/api/themes/' },
    { name: 'queryDatasource', label: 'Read datasource records', description: 'Read up to 25 records. Arguments: datasourceId, table.', method: 'POST', path: '/api/data/execute', readOnly: true },
    { name: 'triggerWorkflow', label: 'Run a workflow draft', description: 'Test a workspace workflow draft, including its actions. Arguments: id, inputs.', method: 'POST', path: '/api/actions/drafts/:id/test' },
];
const toolNames = new Set(toolList.map(tool => tool.name));
const profile = z.object({
    name: z.string().trim().min(1).max(100),
    systemPrompt: z.string().trim().min(1).max(4000),
    tools: z.array(z.string().max(180)).max(80),
    skills: z.array(uuid).max(30),
});
const toolInput = z.object({ name: z.string().max(180), args: argsObject.default({}) });
const pageEdit = z.object({ id: uuid, title: z.string().max(300).optional(), description: z.string().max(2000).optional() }).strict()
    .refine(args => args.title !== undefined || args.description !== undefined);
const workflow = z.object({ id: uuid, inputs: argsObject.default({}) }).strict();
const theme = z.object({ name: z.string().min(1).max(100), component_type: z.string().min(1).max(100), styles_data: argsObject }).strict();
const themeEdit = z.object({ id: uuid, styles_data: argsObject }).strict();
const datasource = z.object({ datasourceId: uuid, table: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/) }).strict();
const idOnly = z.object({ id: uuid.or(z.literal('local-edge')) }).strict();
const noArgs = z.object({}).strict();
export const defaultWorkspaceAgentPrompt = 'You are the Frontbase Workspace Agent. Answer briefly.';

function profileKey(principal: Principal) {
    const user = principal.user as { role?: string; id?: string; sub?: string } | null;
    if (!user || !['master_admin', 'owner', 'tenant_admin', 'admin'].includes(user.role ?? '')) return null;
    const subject = user.id ?? user.sub;
    return subject ? 'workspace-frontagent-profile-v1:' + subject : null;
}

export async function workspaceAgentProfile(principal: Principal, store: KeyValueStore) {
    const key = profileKey(principal);
    return key ? await store.getJson<z.infer<typeof profile> | null>(key, null) : null;
}

type ConnectedTools = {
    discover(tenant: string, enabled?: string[]): Promise<{ name: string; label: string; description: string; write: boolean }[]>;
    call(tenant: string, name: string, args: Record<string, unknown>): Promise<unknown>;
};
export function registerWorkspaceAgentProfile(app: App, kv: (tenant: string) => KeyValueStore, now: () => string, runner: DbRunner, connected: ConnectedTools) {
    const path = '/api/edge-workspace-models/profile';
    async function skills(tenant: string) {
        const custom = await runner.query('SELECT id, name, description FROM agent_skills WHERE tenant_slug = ? AND description IS NOT NULL', [tenant]);
        return [
            { id: 'b85d208f-fef2-4208-a2cb-421fb6377905', name: 'Database Query',
                description: 'When asked to inspect a workspace datasource, use queryDatasource only if available. Ask the user which datasource and table to read if either is missing.' },
            ...custom.map(row => ({ id: String(row.id), name: String(row.name), description: String(row.description).slice(0, 600) })),
        ];
    }
    app.get(path, async c => {
        const tenant = c.get('tenant'), store = kv(tenant);
        const saved = await workspaceAgentProfile(c.get('principal'), store);
        const discovered = await connected.discover(tenant, c.req.query('catalogue') === '1' ? undefined : saved?.tools ?? []);
        return c.json({ profile: saved, defaultPrompt: defaultWorkspaceAgentPrompt, skills: await skills(tenant), tools: [
            ...toolList.map(({ name,label,description,method,readOnly }) => ({ name,label,description,write: method !== 'GET' && !readOnly })),
            ...discovered,
        ] });
    });
    app.put(path, bodyLimit({ maxSize: 24000 }), async c => {
        const key = profileKey(c.get('principal'));
        if (!key) return c.json({ detail: 'Workspace administrator access required' }, 403);
        const parsed = profile.nullable().safeParse(await c.req.json().catch(() => undefined));
        if (!parsed.success) return c.json({ detail: 'Invalid workspace agent profile' }, 400);
        const external = parsed.data?.tools.filter(name => !toolNames.has(name)) ?? [];
        if (external.length) {
            const available = new Set((await connected.discover(c.get('tenant'), external)).map(tool => tool.name));
            if (external.some(name => !available.has(name))) return c.json({ detail: 'A connected tool is unavailable' }, 400);
        }
        if (parsed.data?.skills.length) {
            const available = new Set((await skills(c.get('tenant'))).map(skill => skill.id));
            if (parsed.data.skills.some(id => !available.has(id))) return c.json({ detail: 'Unknown workspace skill' }, 400);
        }
        await kv(c.get('tenant')).setJson(key, parsed.data, now());
        return c.body(null, 204);
    });
    app.post(path + '/tool', bodyLimit({ maxSize: 16000 }), async c => {
        const saved = await workspaceAgentProfile(c.get('principal'), kv(c.get('tenant')));
        const input = toolInput.safeParse(await c.req.json().catch(() => null));
        if (!input.success) return c.json({ detail: 'Invalid tool input' }, 400);
        if (!saved?.tools.includes(input.data.name)) return c.json({ detail: 'Tool is disabled' }, 403);
        const tool = toolList.find(t => t.name === input.data.name);
        if (!tool) {
            try {
                const result = await connected.call(c.get('tenant'), input.data.name, input.data.args);
                return c.json({ result: JSON.stringify(result).slice(0, 10000) });
            } catch { return c.json({ detail: 'Connected tool is unavailable' }, 422); }
        }
        if (!tool.path) return c.json({ detail: 'This tool runs in the caller’s browser' }, 400);
        const args = input.data.args;
        const parsed = tool.name === 'pages_update' ? pageEdit.safeParse(args) :
            tool.name === 'triggerWorkflow' ? workflow.safeParse(args) :
            tool.name === 'styles_create' ? theme.safeParse(args) :
            tool.name === 'styles_update' ? themeEdit.safeParse(args) :
            tool.name === 'queryDatasource' ? datasource.safeParse(args) :
            tool.path.includes(':id') ? idOnly.safeParse(args) : noArgs.safeParse(args);
        if (!parsed.success) return c.json({ detail: 'Invalid tool arguments' }, 400);
        const { id, ...payload } = args;
        const outbound = tool.name === 'queryDatasource'
            ? { fetchStrategy: 'proxy', datasourceId: payload.datasourceId, body: { table_name: payload.table, page_size: 25 } }
            : payload;
        const headers = new Headers(c.req.raw.headers);
        headers.delete('content-length');
        const response = await app.fetch(new Request(new URL(tool.path.replace(':id', encodeURIComponent(String(id ?? ''))), c.req.url), {
            headers, method: tool.method, signal: c.req.raw.signal,
            body: tool.method === 'GET' ? undefined : JSON.stringify(outbound),
        }));
        if (!response.ok) {
            await response.body?.cancel();
            return c.json({ detail: 'Tool request failed', status: response.status }, 422);
        }
        return c.json({ result: (await response.text()).slice(0, 10000) });
    });
}
