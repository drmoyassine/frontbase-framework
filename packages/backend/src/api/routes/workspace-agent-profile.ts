import {assignedDiscovery,browserGuidance,guidanceEnabled,type WorkspaceDiscovery} from './workspace-guidance.js';
import { WORKSPACE_DEFAULT_PROMPT } from '@frontbase/agent/control-plane';
import type { Hono } from 'hono';
import { z } from 'zod';
import { bodyLimit } from 'hono/body-limit';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { KeyValueStore } from '../store.js';
import type { RemoteAgentPersonas } from '../remote-agent-personas.js';
import { initialHistory, activeDefinition, draftCommand, editorState, publishAgentRevision, revisionCommand, revisionSource, saveAgentDraft, workspaceDefinition, workspaceEditorProfile, workspaceHistory, workspaceProfile } from '../agent-revisions.js';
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
    { name: 'traffic_summary', label: 'Traffic summary', description: 'Read aggregate site requests, status codes, crawler claims and render time for up to seven days. No visitor details. No arguments.', method: 'GET', path: '/api/visitors/summary' },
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
    promptSections: z.unknown().optional(), // Checked against the trimmed prompt by parseFrontbaseWorkspaceDraft.
    tools: z.array(z.string().max(180)).max(80),
    skills: z.array(uuid).max(30),
    loop: z.unknown().optional(),
    generation: z.unknown().optional(),
    context: z.unknown().optional(),
});
const toolInput = z.object({ name: z.string().max(180), args: argsObject.default({}), review: z.boolean().optional(), approval: uuid.optional() }).strict();
const pageEdit = z.object({ id: uuid, title: z.string().max(300).optional(), description: z.string().max(2000).optional() }).strict()
    .refine(args => args.title !== undefined || args.description !== undefined);
const workflow = z.object({ id: uuid, inputs: argsObject.default({}) }).strict();
const theme = z.object({ name: z.string().min(1).max(100), component_type: z.string().min(1).max(100), styles_data: argsObject }).strict();
const themeEdit = z.object({ id: uuid, styles_data: argsObject }).strict();
const datasource = z.object({ datasourceId: uuid, table: z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/) }).strict();
const idOnly = z.object({ id: uuid.or(z.literal('local-edge')) }).strict();
const noArgs = z.object({}).strict();
export const defaultWorkspaceAgentPrompt = WORKSPACE_DEFAULT_PROMPT;

// The list tool provides page identities. Use pages_get for the full editor record.
function summarizePages(result: string): string {
    const { success, data } = JSON.parse(result) as {
        success: boolean; data: { id: string; title?: string; name: string; slug: string }[];
    };
    const summaries = [];
    let remaining = 6000;
    for (const { id, title, name, slug } of data) {
        const summary = { id, title: title || name, slug };
        remaining -= JSON.stringify(summary).length + 1;
        if (remaining < 0) break;
        summaries.push(summary);
    }
    return JSON.stringify({ success, data: summaries, total: data.length });
}

const workspaceProfilePrefix = 'workspace-frontagent-profile-v1:';

export function profileKey(principal: {user:unknown}) {
    const user = principal.user as { role?: string; id?: string; sub?: string } | null;
    if (!user || !['master_admin', 'owner', 'tenant_admin', 'admin'].includes(user.role ?? '')) return null;
    const subject = user.id ?? user.sub;
    return subject ? workspaceProfilePrefix + subject : null;
}

export function canPreviewWorkspaceDraft(principal: Principal) {
    return profileKey(principal) !== null;
}

async function effectiveProfile(saved: ReturnType<typeof workspaceProfile> | null, key: string | null,
    tenant: string, store: KeyValueStore, personas?: RemoteAgentPersonas) {
    if (!saved || !key || !personas) return saved;
    const persona = await personas.workspace(tenant, key.slice(workspaceProfilePrefix.length), store);
    return persona === null ? saved : { ...saved, systemPrompt: persona };
}

export async function workspaceAgentProfile(principal: Principal, store: KeyValueStore, tenant: string, personas?: RemoteAgentPersonas) {
    const key = profileKey(principal);
    if (!key) return null;
    const definition = activeDefinition((await workspaceHistory(store, key, tenant)).value);
    return effectiveProfile(definition ? workspaceProfile(definition) : null, key, tenant, store, personas);
}

type ConnectedTools = {
    discover(tenant: string, enabled?: string[]): Promise<{ name: string; label: string; description: string; write: boolean; binding: string }[]>;
    call(tenant: string, name: string, args: Record<string, unknown>, binding: string, canDispatch: () => Promise<boolean>): Promise<unknown>;
};
// The tag invalidates in-flight selections on a new login, principal or revision.
// It grants no rights. Each tool request independently resolves its principal.
async function routingTag(req:Request,tenant:string,key:string,principal:Principal,revision:number|undefined) {
    const user=principal.user as {role?:string;session_version?:number}|null;
    const basis=[tenant,key,user?.role,user?.session_version,revision,req.headers.get('authorization'),
        req.headers.get('cookie')?.split(';').map(x=>x.trim()).filter(x=>/session|auth|token/i.test(x.split('=')[0]??'')).sort()];
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(basis)));
    return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('');
}

/** Bind a reviewed background request to the published revision and login. */
export async function workspaceRunGrant(req:Request, principal:Principal, tenant:string, store:KeyValueStore){
    const key=profileKey(principal);
    if(!key)return null;
    const history=(await workspaceHistory(store,key,tenant)).value;
    const active=activeDefinition(history);
    if(!active)return null;
    const {loop,context,generation}=workspaceProfile(active);
    if(context?.saveChats===false || (context?.memory && context.memory.preset!=='personal'))return null;
    return {loop,revision:history.revisions.at(-1)?.revision,maxOutputTokens:generation?.maxOutputTokens??1024,tag:await routingTag(req,tenant,key,principal,history.revisions.at(-1)?.revision)};
}

export async function hostedDiscovery(resolve:WorkspaceDiscovery,req:Request,principal:Principal,tenant:string,
    store:KeyValueStore,tag:string,destination:'docker'|'remote',signal:AbortSignal){
    const key=profileKey(principal);
    if(!key)throw Error('Missing workspace identity');
    async function verifiedRevision(owner:string){
        const record=(await workspaceHistory(store,owner,tenant)).value;
        const revision=record.revisions.at(-1)?.revision;
        const active=activeDefinition(record);
        if(!active || !revision || !guidanceEnabled(workspaceProfile(active)) ||
            tag!==await routingTag(req,tenant,owner,principal,revision))throw Error('Workspace profile changed');
        return revision;
    }
    const revision=await verifiedRevision(key);
    const binding=await assignedDiscovery(resolve,tenant,key.slice(workspaceProfilePrefix.length),revision,destination,signal);
    if(!binding)return null;
    return {...binding,async catalog(abort:AbortSignal){
        abort.throwIfAborted();
        const rows=await binding.catalog(abort);
        if(await verifiedRevision(key)!==revision)throw Error('Workspace profile changed');
        return rows;
    }};
}

export function registerWorkspaceAgentProfile(app: App, kv: (tenant: string) => KeyValueStore, now: () => string, runner: DbRunner, connected: ConnectedTools, personas?: RemoteAgentPersonas,
    workspaceScope?:(tenant:string,id:string)=>Promise<string>,discovery?:WorkspaceDiscovery,
    cloud?:{path:string;access:(context:object)=>{actor:string;grant:string;manage:boolean;starter?:boolean}}) {
    const path = cloud?.path ?? '/api/edge-workspace-models/profile';
    const keyFor=(principal:Principal)=>cloud?'cloud-workspace-agent-v1':profileKey(principal);
    const allowed=(name:string)=>!cloud||['local_date','pages_list','pages_get'].includes(name);
    // A fresh manager project gets a read-only browser agent without any writes on GET.
    // A saved profile, private draft or explicit disable always takes precedence.
    async function projectHistory(c:Parameters<NonNullable<typeof cloud>['access']>[0],store:KeyValueStore,key:string,tenant:string){
        const record=await workspaceHistory(store,key,tenant);
        if(!cloud?.access(c).starter||record.raw!==null||activeDefinition(record.value))return record;
        const starter=workspaceDefinition({
            name:'Workspace Agent',systemPrompt:defaultWorkspaceAgentPrompt,
            tools:['pages_get','pages_list'],skills:[],loop:{mode:'smart'},
            generation:{temperature:0,topP:null,maxOutputTokens:128}
        },tenant);
        if(!starter)throw Error('Invalid browser starter');
        return {value:initialHistory(starter),raw:null};
    }
    const tagFor=(c:{req:{raw:Request}},t:string,key:string,p:Principal,rev:number|undefined)=>
        routingTag(c.req.raw,t,cloud?JSON.stringify([key,cloud.access(c).grant]):key,p,rev);
    app.use(path + '/*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next(); });
    async function skills(tenant: string) {
        if(cloud)return [];
        const custom = await runner.query('SELECT id, name, description FROM agent_skills WHERE tenant_slug = ? AND description IS NOT NULL', [tenant]);
        return [
            { id: 'b85d208f-fef2-4208-a2cb-421fb6377905', name: 'Database Query',
                description: 'When asked to inspect a workspace datasource, use queryDatasource only if available. Ask the user which datasource and table to read if either is missing.' },
            ...custom.map(row => ({ id: String(row.id), name: String(row.name), description: String(row.description).slice(0, 600) })),
        ];
    }
    app.get(path, async c => {
        const tenant = c.get('tenant'), store = kv(tenant);
        const key = keyFor(c.get('principal'));
        const history = key ? (await projectHistory(c,store, key, tenant)).value : null;
        const active = history && activeDefinition(history);
        const catalogue = c.req.query('catalogue') === '1';
        const local = active ? workspaceProfile(active) : null;
        const saved = catalogue ? local : await effectiveProfile(local, key, tenant, store, personas);
        if(c.req.query('guidance')!==undefined){
            c.header('Cache-Control','private, no-store');
            const denied=()=>c.json({detail:'Workspace guidance unavailable.'},403);
            const revision=history?.revisions.at(-1)?.revision;
            if(!discovery || catalogue || !key || !revision || !saved || !guidanceEnabled(saved) ||
                c.req.query('guidance')!=='1' ||
                c.req.header('x-frontbase-routing-tag')!==await tagFor(c,tenant,key,c.get('principal'),revision))return denied();
            try{
                const signal=c.req.raw.signal;
                const assigned=await assignedDiscovery(discovery,tenant,key.slice(workspaceProfilePrefix.length),revision,'browser',signal);
                const read=c.req.header('x-frontbase-guidance-read')??null;
                if(!assigned)return read===null?c.json({empty:true}):denied();
                const result=await browserGuidance(assigned,saved,read,signal);
                return result?c.json(result):denied();
            }catch{return denied();}
        }
        const discovered = await connected.discover(tenant, catalogue ? undefined : saved?.tools ?? []);
        // Match the encrypted workspace partition before refreshing a saved view.
        // Neither a local key nor the partition identifier grants tool access.
        c.header('Cache-Control','no-store');
        return c.json({ profile: saved,
            ...(cloud && {verifiedPageReads:true}),
            ...(cloud && saved && !catalogue && cloud.access(c).manage &&
                {draftAccount:{tenant,user:cloud.access(c).actor}}),
            ...(discovery && saved && !catalogue && guidanceEnabled(saved) && {discovery:true}),
            ...(saved?.loop?.views && key && !catalogue && workspaceScope &&
                {viewScope:await workspaceScope(tenant,key.slice(workspaceProfilePrefix.length))}),
            ...(saved && key && history && !catalogue && {routingTag:await tagFor(c,tenant,key,c.get('principal'),history.revisions.at(-1)?.revision)}), ...(history && catalogue && { revisions: editorState(history, workspaceEditorProfile) }), defaultPrompt: defaultWorkspaceAgentPrompt, skills: await skills(tenant), tools: [
            ...toolList.filter(t=>allowed(t.name)&&(!cloud||catalogue||saved?.tools.includes(t.name))).map(({ name,label,description,method,readOnly }) => ({ name,label,description,write: method !== 'GET' && !readOnly })),
            ...discovered.map(({ name,label,description,write }) => ({ name,label,description,write })),
        ] });
    });
    async function validateGrants(tenant: string, draft: ReturnType<typeof workspaceProfile> | null) {
        if(cloud && draft && (draft.tools.some(name=>!allowed(name)) || draft.skills.length ||
            (draft.context?.memory && draft.context.memory.preset!=='personal') || draft.loop?.handoff==='ask'))
            return 'Only project page reads and the local clock are available in this pilot.';
        const external = draft?.tools.filter(name => !toolNames.has(name)) ?? [];
        if (external.length) {
            const available = new Set((await connected.discover(tenant, external)).map(tool => tool.name));
            if (external.some(name => !available.has(name))) return 'A connected tool is unavailable';
        }
        if (draft?.skills.length) {
            const available = new Set((await skills(tenant)).map(skill => skill.id));
            if (draft.skills.some(id => !available.has(id))) return 'Unknown workspace skill';
        }
        return null;
    }

    app.put(path, bodyLimit({ maxSize: 24000 }), async c => {
        if(cloud)return c.json({detail:'Use a versioned draft.'},403);
        const key = keyFor(c.get('principal'));
        if (!key) return c.json({ detail: 'Workspace administrator access required' }, 403);
        const tenant = c.get('tenant'), store = kv(tenant);
        const parsed = profile.nullable().safeParse(await c.req.json().catch(() => undefined));
        if (!parsed.success) return c.json({ detail: 'Invalid workspace agent profile' }, 400);
        const definition = parsed.data && workspaceDefinition(parsed.data, tenant);
        if (parsed.data && !definition) return c.json({ detail: 'Invalid workspace agent definition' }, 400);
        const error = await validateGrants(tenant, definition ? workspaceProfile(definition) : null);
        if (error) return c.json({ detail: error }, 400);
        const { value, raw } = await projectHistory(c,store, key, tenant);
        const date = now();
        if (!await store.compareJson('agent-definition:' + key, raw, publishAgentRevision(value, definition, date), date)) {
            return c.json({ detail: 'The profile changed. Reload and try again.' }, 409);
        }
        return c.body(null, 204);
    });

    app.put(path + '/revisions', bodyLimit({
        maxSize: 24000,
        onError: c => c.json({ detail: 'The draft exceeds 24,000 bytes. Shorten section titles or instructions, or select fewer tools.' }, 413),
    }), async c => {
        const key = keyFor(c.get('principal'));
        if (!key) return c.json({ detail: 'Workspace administrator access required' }, 403);
        const tenant = c.get('tenant'), store = kv(tenant);
        const body = draftCommand.safeParse(await c.req.json().catch(() => undefined));
        if (!body.success) return c.json({ detail: 'Invalid draft request' }, 400);
        const parsed = profile.nullable().safeParse(body.data.profile);
        if (!parsed.success) return c.json({ detail: 'Invalid workspace agent profile' }, 400);
        const definition = parsed.data && workspaceDefinition(parsed.data, tenant);
        if (parsed.data && !definition) return c.json({ detail: 'Invalid workspace agent definition' }, 400);
        const { value, raw } = await projectHistory(c,store, key, tenant);
        const next = saveAgentDraft(value, definition);
        if (value.version !== body.data.version || !await store.compareJson('agent-definition:' + key, raw, next, now())) {
            return c.json({ detail: 'The profile changed. Reload and try again.' }, 409);
        }
        return c.json(editorState(next, workspaceEditorProfile));
    });

    app.post(path + '/revisions', bodyLimit({ maxSize: 1024 }), async c => {
        const key = keyFor(c.get('principal'));
        if (!key) return c.json({ detail: 'Workspace administrator access required' }, 403);
        const tenant = c.get('tenant'), store = kv(tenant);
        const body = revisionCommand.safeParse(await c.req.json().catch(() => undefined));
        if (!body.success) return c.json({ detail: 'Invalid revision request' }, 400);
        const { value, raw } = await projectHistory(c,store, key, tenant);
        if (value.version !== body.data.version) return c.json({ detail: 'The profile changed. Reload and try again.' }, 409);
        const definition = revisionSource(value, body.data);
        if (definition === undefined) return c.json({ detail: 'Draft or revision not found' }, 404);
        const error = await validateGrants(tenant, definition ? workspaceProfile(definition) : null);
        if (error) return c.json({ detail: error }, 400);
        const date = now();
        const next = publishAgentRevision(value, definition, date, body.data.action === 'rollback' ? body.data.revision : undefined);
        if (!await store.compareJson('agent-definition:' + key, raw, next, date)) {
            return c.json({ detail: 'The profile changed. Reload and try again.' }, 409);
        }
        return c.json(editorState(next, workspaceEditorProfile));
    });

    // The read may have completed before revocation while its result was still in
    // transit. Re-resolve the signed-in principal and the latest publication at release.
    app.post(path + '/verify', async c => {
        const tenant = c.get('tenant'), principal = c.get('principal'), key = keyFor(principal);
        const expected = c.req.header('x-frontbase-routing-tag');
        if (!key || !expected) return c.json({detail:'Workspace access required.'},403);
        const {value} = await projectHistory(c,kv(tenant), key, tenant);
        const revision = value.revisions.at(-1)?.revision;
        if (!revision || !activeDefinition(value) || expected !== await tagFor(c, tenant, key, principal, revision))
            return c.json({detail:'Workspace access changed.'},409);
        c.header('Cache-Control','no-store');
        return c.json({current:true});
    });

    app.post(path + '/tool', bodyLimit({ maxSize: 16000 }), async c => {
        const tenant = c.get('tenant'), key = keyFor(c.get('principal'));
        if (!key) return c.json({ detail: 'Workspace administrator access required' }, 403);
        const store = kv(tenant);
        const { value: history } = await projectHistory(c,store, key, tenant);
        const expected=c.req.header('x-frontbase-routing-tag');
        if(cloud&&!expected)return c.json({detail:'Current project grant required.'},403);
        if(expected && expected!==await tagFor(c,tenant,key,c.get('principal'),history.revisions.at(-1)?.revision))
            return c.json({detail:'The published profile changed.'},409);
        const definition = activeDefinition(history);
        const saved = definition && workspaceProfile(definition);
        const input = toolInput.safeParse(await c.req.json().catch(() => null));
        if (!input.success) return c.json({ detail: 'Invalid tool input' }, 400);
        const { name, args, review, approval } = input.data;
        if (!allowed(name) || !saved?.tools.includes(name) || saved.loop?.mode === 'direct' || saved.loop?.maxModelPasses === 1) return c.json({ detail: 'Tool is disabled' }, 403);
        const tool = toolList.find(t => t.name === name);
        const external = !tool && (await connected.discover(tenant, [name]).catch(() => [])).find(t => t.name === name);
        if (!tool && !external) return c.json({ detail: 'Connected tool is unavailable' }, 422);
        if (tool) {
            if (!tool.path) return c.json({ detail: 'This tool runs in the caller’s browser' }, 400);
            const parsed = tool.name === 'pages_update' ? pageEdit.safeParse(args) :
                tool.name === 'triggerWorkflow' ? workflow.safeParse(args) :
                tool.name === 'styles_create' ? theme.safeParse(args) :
                tool.name === 'styles_update' ? themeEdit.safeParse(args) :
                tool.name === 'queryDatasource' ? datasource.safeParse(args) :
                tool.path.includes(':id') ? idOnly.safeParse(args) : noArgs.safeParse(args);
            if (!parsed.success) return c.json({ detail: 'Invalid tool arguments' }, 400);
        }
        const write = tool ? tool.method !== 'GET' && !tool.readOnly : !external || external.write !== false;
        // Draft edits do not change a published grant. Publishing a revision
        // during discovery or review invalidates this in-flight operation.
        const canDispatch = async () => {
            if (c.req.raw.signal.aborted) return false;
            if(cloud){
                const headers=new Headers(c.req.raw.headers);
                headers.delete('content-length');
                const live=await app.fetch(new Request(new URL(path+'/verify',c.req.url),{
                    method:'POST',headers,signal:c.req.raw.signal,
                }));
                await live.body?.cancel();
                if(!live.ok)return false;
            }
            const current = (await projectHistory(c,store, key, tenant)).value;
            return !c.req.raw.signal.aborted && current.revisions.at(-1)?.revision === history.revisions.at(-1)?.revision;
        };
        const cancelled = () => c.json({detail:'Request cancelled or profile changed. Check the current permissions.'},409);
        if (write) {
            if (saved.loop?.writePolicy === 'deny') return c.json({ detail: 'Read-only agent' }, 403);
            // Keep a single short-lived review per principal. A newer proposal supersedes it.
            // Store neither the authority token nor the arguments in the database.
            const slot = 'agent-review:' + key;
            const fingerprint = async (token: string) => {
                const value = JSON.stringify([tenant, key, history.revisions.at(-1)?.revision, name, args, token, external && external.binding]);
                return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))).join('.');
            };
            if (review && !approval) {
                if (!await canDispatch()) return cancelled();
                const token = crypto.randomUUID();
                await store.setJson(slot, { hash: await fingerprint(token), expires: Date.parse(now()) + 120000 }, now());
                return c.json({ token });
            }
            const pending = await store.readJson<{ hash: string; expires: number }>(slot);
            if (!approval || review || !pending?.value || !(pending.value.expires > Date.parse(now())) ||
                pending.value.hash !== await fingerprint(approval) ||
                !await store.compareJson(slot, pending.raw, null, now()))
                return c.json({ detail: 'Review the exact change again before continuing.' }, 409);
        } else if (review || approval) return c.json({ detail: 'Tool permissions changed. Review the request again.' }, 409);
        if (!await canDispatch()) return cancelled();
        if (!tool && external) {
            try {
                const result = await connected.call(tenant, name, args, external.binding, canDispatch);
                return c.json({ result: JSON.stringify(result).slice(0, 10000) });
            } catch { return c.json({ detail: 'Connected tool is unavailable' }, 422); }
        }
        if (!tool?.path) return c.json({ detail: 'Unsupported tool' }, 400);
        const { id, ...payload } = args;
        const outbound = tool.name === 'queryDatasource'
            ? { fetchStrategy: 'proxy', datasourceId: payload.datasourceId, body: { table_name: payload.table, page_size: 25 } }
            : payload;
        const headers = new Headers(c.req.raw.headers);
        headers.delete('x-frontbase-routing-tag');
        headers.delete('x-frontbase-continuation');
        headers.delete('content-length');
        const response = await app.fetch(new Request(new URL(tool.path.replace(':id', encodeURIComponent(String(id ?? ''))), c.req.url), {
            headers, method: tool.method, signal: c.req.raw.signal,
            body: tool.method === 'GET' ? undefined : JSON.stringify(outbound),
        }));
        if (!response.ok) {
            await response.body?.cancel();
            return c.json({ detail: 'Tool request failed', status: response.status },
                !write && (response.status === 502 || response.status === 503 || response.status === 504) ? response.status : 422);
        }
        const result = await response.text();
        if(!write && !await canDispatch())return cancelled();
        // A large editor layout can exceed the tool's response budget. Keep
        // complete, verified metadata instead of handing callers broken JSON.
        if(tool.name==='pages_get' && (cloud||result.length>10000)){
            const page=JSON.parse(result);
            if(page?.success!==true||page.data?.id!==id)return c.json({detail:'Invalid page response'},422);
            const {title,slug}=page.data;
            if(cloud)return c.json({result:JSON.stringify({success:true,data:{id,title:title||page.data.name,slug}})});
            const compact=JSON.stringify({success:true,data:{id,title,slug},truncated:true});
            if(compact.length>10000)return c.json({detail:'Page metadata exceeds the response limit'},422);
            return c.json({result:compact});
        }
        return c.json({ result: tool.name === 'pages_list' ? summarizePages(result) : result.slice(0, 10000) });
    });
}
