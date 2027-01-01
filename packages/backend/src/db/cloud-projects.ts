import type { DbRunner } from '@frontbase/edge-infra';
import { withTeamSeats } from './team-seats.js';

import type { CommunityInvite } from '../api/store.js';

export const DEFAULT_PROJECT = 'default';
export const workspaceManager = (role?: string) =>
    ['master_admin','owner','tenant_admin','admin'].includes(role ?? '');

// A project namespace can never be a public tenant slug. Existing sites keep
// their original partition. Only pass server-validated project IDs here.
export function projectNamespace(tenant: string, id: string) {
    return id === DEFAULT_PROJECT ? tenant : tenant + ':project:' + id;
}

// The host and the API share this check. A scope always starts from a
// verified session. A client can select an ID, never a database namespace.
export async function resolveCloudProject(db:DbRunner, principal:{tenant?:string;user:unknown},
    project:string|null|undefined) {
    const user=principal.user as {id?:string;sub?:string;role?:string}|null;
    const tenant=principal.tenant;
    if (!tenant || !user || tenant.includes(':project:')) return null;
    const id=project ?? DEFAULT_PROJECT;
    if (id!==DEFAULT_PROJECT && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return null;
    const role=user.role ?? '';
    if (tenant==='_root' && id!==DEFAULT_PROJECT && !['master_admin','owner'].includes(role)) return null;
    const effective=id===DEFAULT_PROJECT && workspaceManager(role) ? role
        : await new CloudProjects(db,tenant).access(id,user.id ?? user.sub ?? '',role);
    return effective ? {id,namespace:projectNamespace(tenant,id),role:String(effective)} : null;
}

// Background consumers receive a signed namespace, never a browser selection.
export async function activeJobPartition(db:DbRunner, partition:string) {
    const [tenant,project,...rest]=partition.split(':project:');
    if (project===undefined) return true;
    if (!tenant || !project || project===DEFAULT_PROJECT || rest.length) return false;
    return new CloudProjects(db,tenant).exists(project);
}

type ResourceKind='datasources'|'connected-accounts'|'edge-resources';
function resourceFilter(kind:ResourceKind, prefix:string) {
    if (kind==='datasources') return '';
    return ' AND '+prefix+'kind '+(kind==='connected-accounts' ? "='provider'" : "IN ('engine','database','queue','cache','vector','gpu')");
}

export async function attachInviteProjects(db:DbRunner, invite:CommunityInvite, id:string) {
    if (!invite.projectIds?.length) return;
    const store=new CloudProjects(db,invite.tenantSlug);
    if (!invite.projectIds.includes(DEFAULT_PROJECT)) {
        if (!await store.assign(DEFAULT_PROJECT,id,'denied')) throw Error('Invalid project member');
    }
    for(const project of invite.projectIds) {
        if (!await store.exists(project) || !await store.assign(project,id,invite.role)) throw Error('Project unavailable');
    }
}

export class CloudProjects {
    constructor(private db: DbRunner, readonly tenant: string) {}

    async ensureDefault() {
        await this.db.exec(`INSERT INTO cloud_projects (tenant_slug,id,name,created_at)
            SELECT slug,'default',name,created_at FROM tenants WHERE slug=?
            ON CONFLICT(tenant_slug,id) DO NOTHING`, [this.tenant]);
    }

    async list(userId: string, role: string) {
        await this.ensureDefault();
        const rows = await this.db.query(`SELECT p.id,p.name,p.description,p.created_at,m.role AS assigned
            FROM cloud_projects p LEFT JOIN cloud_project_members m ON
            m.tenant_slug=p.tenant_slug AND m.project_id=p.id AND m.user_id=?
            WHERE p.tenant_slug=? AND p.archived_at IS NULL ORDER BY
            CASE WHEN p.id='default' THEN 0 ELSE 1 END,p.created_at,p.id`, [userId,this.tenant]);
        return rows.flatMap(({assigned,...row}) => {
            if(this.tenant==='_root' && row.id!==DEFAULT_PROJECT && !['master_admin','owner'].includes(role))return [];
            const actual = workspaceManager(role) ? role : assigned ?? (row.id===DEFAULT_PROJECT ? role : null);
            if (!actual || actual==='denied') return [];
            return [{...row,id:String(row.id),role:String(actual),is_default:row.id===DEFAULT_PROJECT,status:'active'}];
        });
    }

    async access(id: string, userId: string, role: string) {
        const [row] = await this.db.query(`SELECT p.id,m.role FROM cloud_projects p
            LEFT JOIN cloud_project_members m ON m.project_id=p.id AND m.tenant_slug=p.tenant_slug AND m.user_id=?
            WHERE p.tenant_slug=? AND p.id=? AND p.archived_at IS NULL`, [userId,this.tenant,id]);
        if (!row && id !== DEFAULT_PROJECT) return null;
        if (workspaceManager(role)) return role;
        return row?.role === 'denied' ? null : row?.role ?? (id === DEFAULT_PROJECT ? role : null);
    }

    async exists(id: string) {
        if (id===DEFAULT_PROJECT) await this.ensureDefault();
        return (await this.db.query('SELECT id FROM cloud_projects WHERE tenant_slug=? AND id=? AND archived_at IS NULL',
            [this.tenant,id])).length>0;
    }

    async create(name: string, description: string|null, cap: number, now: string) {
        await this.ensureDefault();
        const id = crypto.randomUUID();
        const written = await withTeamSeats(this.db,this.tenant,tx=>tx.exec(
            `INSERT INTO cloud_projects (tenant_slug,id,name,description,created_at)
             SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM tenants WHERE slug=?)
             AND (?=-1 OR (SELECT COUNT(*) FROM cloud_projects WHERE tenant_slug=? AND archived_at IS NULL) < ?)`,
            [this.tenant,id,name,description,now,this.tenant,cap,this.tenant,cap]));
        return written ? id : null;
    }

    async update(id: string, name?: string, description?: string|null) {
        const sets:string[] = [];
        const args:unknown[] = [];
        if (name !== undefined) { sets.push('name=?'); args.push(name); }
        if (description !== undefined) { sets.push('description=?'); args.push(description); }
        return this.db.exec('UPDATE cloud_projects SET '+sets.join(',')+' WHERE tenant_slug=? AND id=? AND archived_at IS NULL',
            [...args,this.tenant,id]);
    }

    async archive(id: string, now: string) {
        if (id===DEFAULT_PROJECT) return 0;
        return this.db.exec('UPDATE cloud_projects SET archived_at=? WHERE tenant_slug=? AND id=? AND archived_at IS NULL',
            [now,this.tenant,id]);
    }

    async members(id: string) {
        const rows = await this.db.query(`SELECT u.id AS user_id,u.email,u.role AS workspace_role,m.role AS assigned
            FROM users u LEFT JOIN cloud_project_members m ON u.tenant_slug=m.tenant_slug AND m.user_id=u.id AND m.project_id=?
            WHERE u.tenant_slug=? ORDER BY u.email`,[id,this.tenant]);
        const members = [], available = [];
        for (const {workspace_role,assigned,...user} of rows) {
            const implicit = workspaceManager(String(workspace_role));
            const role = implicit ? workspace_role : assigned ?? (id===DEFAULT_PROJECT ? workspace_role : null);
            if (!role || role==='denied') available.push(user);
            else members.push({...user,role,implicit});
        }
        return {members,available};
    }

    async assign(id: string, user: string, role: string) {
        return this.db.exec(`INSERT INTO cloud_project_members (tenant_slug,project_id,user_id,role)
            SELECT tenant_slug,?,id,? FROM users WHERE tenant_slug=? AND id=? AND role IN ('editor','viewer','member')
            ON CONFLICT(tenant_slug,project_id,user_id) DO UPDATE SET role=excluded.role`,
            [id,role,this.tenant,user]);
    }

    // Only reveal names and IDs to the workspace manager. A grant never
    // confers credential management or copies credentials into a project.
    async resources(id: string, kind: ResourceKind) {
        const table = kind==='datasources' ? 'datasources' : 'edge_resources';
        const where = resourceFilter(kind,'r.');
        const rows = await this.db.query(`SELECT r.id,r.name,r.kind,g.resource_id FROM ${table} r
            LEFT JOIN cloud_project_grants g ON g.tenant_slug=r.tenant_slug AND g.resource_id=r.id
            AND g.project_id=? AND g.kind=? WHERE r.tenant_slug=?${where} ORDER BY r.name`,[id,kind,this.tenant]);
        const granted: Record<string,unknown>[] = [], available: Record<string,unknown>[] = [];
        for(const {resource_id,...resource} of rows) (resource_id ? granted : available).push(resource);
        return {granted,available};
    }

    async grant(id: string, kind: ResourceKind, resource: string) {
        const table = kind==='datasources' ? 'datasources' : 'edge_resources';
        const where = resourceFilter(kind,'');
        return this.db.exec(`INSERT INTO cloud_project_grants (tenant_slug,project_id,kind,resource_id)
            SELECT tenant_slug,?,?,id FROM ${table} WHERE tenant_slug=? AND id=?${where}
            ON CONFLICT(tenant_slug,project_id,kind,resource_id) DO NOTHING`,[id,kind,this.tenant,resource]);
    }

    async revoke(id: string, kind: string, resource: string) {
        return this.db.exec(`DELETE FROM cloud_project_grants WHERE tenant_slug=? AND project_id=? AND kind=? AND resource_id=?`,
            [this.tenant,id,kind,resource]);
    }
}
