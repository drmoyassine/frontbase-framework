import type { Hono, Context } from 'hono';
import type { DbRunner } from '@frontbase/edge-infra';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { TenantStore } from '../../db/tenants.js';
import { CloudProjects, DEFAULT_PROJECT, resolveCloudProject, workspaceManager } from '../../db/cloud-projects.js';
import { principalRole, planLimitsForCaller, type PlanLimits } from '../plans/gates.js';
import { zGrantBody, zProjectCreateBody, zProjectMemberBody, zProjectUpdateBody, zTenantUpdateRequest } from '../zod.gen.js';
import { z } from 'zod';

type Env = { Variables: ConsoleAuthVars };
type Ctx = Context<Env>;
const actor = (c:Ctx) => {
    const user = c.get('principal').user as {id?:string;sub?:string};
    return user.id ?? user.sub ?? '';
};
const deny = (c:Ctx) => c.json({detail:'Workspace administrator required'},403);
const absent = (c:Ctx) => c.json({detail:'Resource not found'},404);
const invalid = (c:Ctx) => c.json({detail:'Check the supplied fields'},422);
const name = z.string().trim().min(1).max(120);
const description = z.string().trim().max(1000).nullish();
const profile = zTenantUpdateRequest.extend({
    name:name.optional(),
    settings:z.object({locale:z.string().max(35).optional(),timezone:z.string().max(80).optional()}).strict().optional(),
}).strict();
const create = zProjectCreateBody.extend({name,description}).strict();
const update = zProjectUpdateBody.extend({name:name.optional(),description}).strict();

export function registerCloudProjects(app:Hono<Env>, db:DbRunner, tenants:TenantStore, now:()=>string,
    limitsFor:(tenant:string)=>Promise<PlanLimits|null>, publishing?:import('../project-publishing.js').ProjectPublishing) {
    const store = (c:Ctx) => new CloudProjects(db,c.get('tenant'));
    const manager = (c:Ctx) => workspaceManager(principalRole(c));
    const list = async (c:Ctx) => {
        const active = c.req.header('X-Project-Id') || DEFAULT_PROJECT;
        const rows = await store(c).list(actor(c),principalRole(c) ?? '');
        return rows.map(row=>{
            const targets=publishing?.forProject(c.get('tenant')+':project:'+row.id);
            const destination=targets?.find(t=>t.environment==='production')??targets?.[0];
            return {...row,is_active_project:row.id===active,
                ...(destination?{site_origin:'https://'+destination.host}:{})};
        });
    };
    const readProfile = async (tenant:string) => {
        const info = await tenants.getTenant(tenant);
        if (!info) return null;
        const [row] = await db.query('SELECT settings FROM cloud_tenant_profiles WHERE tenant_slug=?',[tenant]);
        return {id:tenant,...info,settings:row ? JSON.parse(String(row.settings)) : {}};
    };

    app.use('/api/tenants/me',async (c,next)=>{c.header('Cache-Control','no-store');await next();});
    app.get('/api/tenants/me',async c=>{
        const tenant = await readProfile(c.get('tenant'));
        return tenant ? c.json({tenant,can_manage:manager(c)}) : absent(c);
    });
    app.put('/api/tenants/me',async c=>{
        if (!manager(c)) return deny(c);
        const parsed = profile.safeParse(await c.req.json().catch(()=>null));
        if (!parsed.success || !Object.keys(parsed.data).length) return invalid(c);
        const tenant = c.get('tenant');
        const info = await readProfile(tenant);
        if (!info) return absent(c);
        const {name,settings} = parsed.data;
        if (settings) {
            try { new Intl.DateTimeFormat(settings.locale,{timeZone:settings.timezone}); }
            catch { return invalid(c); }
            await db.exec(`INSERT INTO cloud_tenant_profiles (tenant_slug,settings) VALUES (?,?)
                ON CONFLICT(tenant_slug) DO UPDATE SET settings=excluded.settings`,
                [tenant,JSON.stringify({...info.settings,...settings})]);
        }
        if (name) await tenants.updateTenant(tenant,{name});
        return c.json({success:true,tenant:await readProfile(tenant)});
    });

    const path = '/api/projects';
    const item = path+'/:project_id';
    app.use(path+'/*',async (c,next)=>{
        c.header('Cache-Control','no-store');
        if (c.req.method!=='GET' && !manager(c)) return deny(c);
        await next();
    });
    app.get(path,async c=>c.json({projects:await list(c)}));
    app.post(path,async c=>{
        if (!manager(c)) return deny(c);
        const result = create.safeParse(await c.req.json().catch(()=>null));
        if (!result.success) return invalid(c);
        const limits = await planLimitsForCaller(limitsFor,c.get('tenant'),principalRole(c));
        const cap = typeof limits?.projects==='number' ? limits.projects : limits ? 1 : -1;
        const id = await store(c).create(result.data.name,result.data.description ?? null,cap,now());
        if (!id) return c.json({detail:'limit_exceeded',limit:'projects'},402);
        return c.json({project:(await list(c)).find(p=>p.id===id)});
    });
    app.patch(item,async c=>{
        const result = update.safeParse(await c.req.json().catch(()=>null));
        if (!result.success || !Object.keys(result.data).length) return invalid(c);
        const id = c.req.param('project_id')!;
        if (!await store(c).exists(id)) return absent(c);
        if (!await store(c).update(id,result.data.name,result.data.description)) return absent(c);
        return c.json({project:(await list(c)).find(p=>p.id===id)});
    });
    app.delete(item,async c=>{
        const id = c.req.param('project_id')!;
        if (id===DEFAULT_PROJECT) return c.json({detail:'The default project cannot be archived'},409);
        if (publishing?.forProject(c.get('tenant')+':project:'+id).length)
            return c.json({detail:'Detach the project engines before archiving.'},409);
        return await store(c).archive(id,now()) ? c.json({success:true}) : absent(c);
    });
    app.get(item+'/members',async c=>{
        if (!manager(c)) return deny(c);
        const id=c.req.param('project_id')!;
        if (!await store(c).exists(id)) return absent(c);
        return c.json(await store(c).members(id));
    });
    app.post(item+'/members',async c=>{
        const result=zProjectMemberBody.strict().safeParse(await c.req.json().catch(()=>null));
        if (!result.success) return invalid(c);
        const id=c.req.param('project_id')!;
        if (!await store(c).exists(id)) return absent(c);
        return await store(c).assign(id,result.data.user_id,result.data.role) ? c.json({success:true}) : absent(c);
    });
    app.delete(item+'/members/:user_id',async c=>{
        const id=c.req.param('project_id')!;
        if (!await store(c).exists(id)) return absent(c);
        return await store(c).assign(id,c.req.param('user_id')!,'denied') ? c.json({success:true}) : absent(c);
    });
    for(const kind of ['datasources','connected-accounts','edge-resources'] as const) {
        app.get(item+'/'+kind,async c=>{
            const id=c.req.param('project_id')!;
            const projects=store(c);
            if (!manager(c)) {
                if (kind!=='edge-resources') return deny(c);
                if (!await projects.access(id,actor(c),principalRole(c) ?? '')) return absent(c);
                // Membership grants visibility of assigned names only.
                const {granted}=await projects.resources(id,kind);
                return c.json({granted,available:[]});
            }
            if (!await projects.exists(id)) return absent(c);
            return c.json(await projects.resources(id,kind));
        });
        app.post(item+'/'+kind,async c=>{
            const id=c.req.param('project_id')!;
            const result=zGrantBody.strict().safeParse(await c.req.json().catch(()=>null));
            if (!result.success) return invalid(c);
            if (!await store(c).exists(id)) return absent(c);
            return await store(c).grant(id,kind,result.data.resource_id) ? c.json({success:true}) : absent(c);
        });
        app.delete(item+'/'+kind+'/:resource_id',async c=>{
            const id=c.req.param('project_id')!;
            if (!await store(c).exists(id)) return absent(c);
            return await store(c).revoke(id,kind,c.req.param('resource_id')!) ? c.json({success:true}) : absent(c);
        });
    }

    // Only project-owned data is partitioned. Identity, workspace plans and
    // administrator credentials always resolve against the authenticated tenant.
    app.use('*', async (c,next)=>{
        const path=c.req.path;
        // Scope authenticated API routes by default, including new endpoints.
        // Account, billing and workspace administration stay workspace-wide.
        if (!path.startsWith('/api/') || !c.get('principal') ||
            /^\/api\/(account|auth|admin|tenants|projects|billing|plans|deployment|security-events|passkeys)(\/|$)/.test(path) ||
            path==='/api/settings/invites') return next();
        c.header('Cache-Control','private, no-store');
        const scope=await resolveCloudProject(db,c.get('principal'),c.req.header('X-Project-Id'));
        if (!scope) return absent(c);
        if (scope.role==='viewer' && !['GET','HEAD','OPTIONS'].includes(c.req.method)) {
            return c.json({detail:'Read-only project access'},403);
        }
        if (scope.id!==DEFAULT_PROJECT) {
            if (path.startsWith('/api/database/') && !['GET','HEAD'].includes(c.req.method)) {
                return c.json({detail:'Manage database connections in the workspace.'},403);
            }
            const bound=publishing?.forProject(scope.namespace)??[];
            if(bound.length && path.startsWith('/api/edge-') && !['GET','HEAD','OPTIONS'].includes(c.req.method) &&
               (path.startsWith('/api/edge-engines/batch/') || bound.some(t=>path.split('/').includes(t.engine))))
                return c.json({detail:'Manage this bound engine through the host.'},409);
            const release=/^\/api\/pages\/[^/]+\/(?:un)?publish\/([a-f0-9-]+)\/?$/.exec(path);
            if(c.req.method==='POST' && release && bound.some(t=>t.engine===release[1])){
                c.set('tenant',scope.namespace);
                return next();
            }
            if (path.startsWith('/api/frontend-edit/') || path.includes('/publish') || path.includes('/unpublish') || path.includes('/publication') || path.includes('/assets/upload')) {
                return c.json({detail:'This project has no publishing target'},409);
            }
            c.set('tenant',scope.namespace);
        }
        await next();
    });
}
