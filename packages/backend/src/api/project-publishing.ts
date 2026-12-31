import type { DbRunner } from '@frontbase/edge-infra';
import { projectNamespace } from '../db/cloud-projects.js';
import type { StoredPageRow } from './pages-store.js';

type Statement = {
    bind(...values: (string | number | null)[]): Statement;
    all(): Promise<{ results: Record<string, unknown>[] }>;
};
type Destination = {
    tenant: string; project: string; engine: string; host: string; worker: string;
    environment: 'staging' | 'production'; binding: string; reservedPaths?: string[];
};
export type ProjectHosting = {manifest: string; binding: (name:string) => unknown};
type Target = Destination & { store: {prepare(sql:string): Statement} };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const route = (page:StoredPageRow) => page.is_homepage ? '/' : '/'+page.slug.replace(/^\/+|\/+$/g,'');
export const deploymentKey = (tenant:string,id:string) => tenant+'|'+id;

// The operator wires the actual database and verifies the provider identity at adoption.
// Browser-supplied engine configuration, URLs and inventory grants never grant access.
export class ProjectPublishing {
    readonly targets = new Map<string,Target>();
    constructor(private db: DbRunner, hosting?: ProjectHosting) {
        if(!hosting) return;
        const entries:Destination[]=JSON.parse(hosting.manifest);
        if(!Array.isArray(entries)) throw Error('Invalid project targets');
        const unique=new Set<string>();
        for(const entry of entries){
            const {tenant,project,engine,host,environment,binding,worker}=entry;
            if((entry.reservedPaths!==undefined && (!Array.isArray(entry.reservedPaths)||entry.reservedPaths.some(p=>typeof p!=='string'||!p.startsWith('/'))))||
               ![tenant,project,engine,host,environment,binding,worker].every(v=>typeof v==='string') ||
               !uuid.test(project)||!uuid.test(engine)||!/^(_root|[a-z0-9][a-z0-9-]{1,48}[a-z0-9])$/.test(tenant) ||
               !/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$/.test(host)||new URL('https://'+host).hostname!==host||
               !['staging','production'].includes(environment)||!/^FB_PUBLISH_[A-Z0-9_]+$/.test(binding)||
               !/^[a-z0-9][a-z0-9-]{0,62}$/.test(worker)) throw Error('Invalid project target');
            const namespace=projectNamespace(tenant,project);
            for(const claim of ['host:'+host,'engine:'+engine,'binding:'+binding,'worker:'+worker,namespace+'|'+environment]){
                if(unique.has(claim)) throw Error('Ambiguous project target');
                unique.add(claim);
            }
            const store=hosting.binding(binding) as Target['store'];
            if(typeof store?.prepare!=='function') throw Error('Missing project storage');
            this.targets.set(deploymentKey(namespace,engine),{...entry,store});
        }
    }
    forProject(scope:string) {
        return [...this.targets.values()].filter(t=>projectNamespace(t.tenant,t.project)===scope);
    }
    get(scope:string,engine:string) { return this.targets.get(deploymentKey(scope,engine)); }

    async active(scope:string,engine:string){
        const t=this.get(scope,engine);
        if(!t) return;
        const [row]=await this.db.query(`SELECT e.id FROM edge_resources e JOIN cloud_projects p ON
            p.tenant_slug=? AND p.id=? AND p.archived_at IS NULL WHERE e.tenant_slug=? AND e.id=?
            AND e.kind='engine' AND e.provider='cloudflare' AND e.name=? AND e.status='active'`,
            [t.tenant,t.project,scope,engine,t.worker]);
        return row?t:undefined;
    }

    async badges(scope:string){
        const map=new Map<string,Record<string,unknown>[]>();
        for(const t of this.forProject(scope)){
            if(!await this.active(scope,t.engine)) continue;
            const rows=await t.store.prepare('SELECT page_id, path, hash, published_at FROM fb_public_pages WHERE engine=? AND host=? AND scope=?')
                .bind(t.engine,t.host,scope).all();
            for(const r of rows.results){
                const id=String(r.page_id), list=map.get(id)??[];
                list.push({engineId:t.engine,status:'published',contentHash:r.hash,publishedAt:r.published_at,
                    target:{name:t.worker,url:'https://'+t.host},previewUrl:'https://'+t.host+r.path});
                map.set(id,list);
            }
        }
        return map;
    }

    async write(scope:string,engine:string,page:StoredPageRow,now:string,withdraw=false) {
        const t=await this.active(scope,engine);
        if(!t)return null;
        const path=route(page);
        if(!withdraw&&(!page.is_public||page.deleted_at||t.reservedPaths?.includes(path)||(!page.is_homepage&&path==='/')||
            !/^\/(?:[\p{Letter}\p{Number}._~-]+(?:\/[\p{Letter}\p{Number}._~-]+)*)?$/u.test(path)||
            path.split('/').some(x=>x==='.'||x==='..')||/^\/(api|admin|frontbase-admin|builder|static|assets|react|_fb)(\/|$)/i.test(path))) return null;
        const gate='EXISTS (SELECT 1 FROM fb_project_target WHERE engine=? AND host=? AND scope=? AND environment=? AND worker=?)';
        const proof=[engine,t.host,scope,t.environment,t.worker];
        const change=withdraw
            ? t.store.prepare('DELETE FROM fb_public_pages WHERE engine=? AND host=? AND scope=? AND page_id=? AND '+gate+' RETURNING page_id')
                .bind(engine,t.host,scope,page.id,...proof)
            : t.store.prepare(`INSERT INTO fb_public_pages(engine,host,scope,page_id,path,document,hash,published_at)
                 SELECT ?,?,?,?,?,?,?,? WHERE ${gate}
                 AND NOT EXISTS(SELECT 1 FROM fb_public_pages WHERE path=? AND page_id<>?)
                 ON CONFLICT(page_id) DO UPDATE SET path=excluded.path,document=excluded.document,
                    hash=excluded.hash,published_at=excluded.published_at
                 WHERE engine=excluded.engine AND scope=excluded.scope AND host=excluded.host RETURNING page_id`)
                .bind(engine,t.host,scope,page.id,path,JSON.stringify({name:page.name,title:page.title,
                    description:page.description,layout:JSON.parse(page.layout_data)}),page.content_hash,now,...proof,path,page.id);
        // Verify the exact row instead of relying on a provider's trigger change count.
        const result=await change.all();
        if(result.results.length!==1 || result.results[0]?.page_id!==page.id)return null;
        return {success:true,previewUrl:'https://'+t.host+path,version:1,message:withdraw?'Page unpublished':'Page published'};
    }
}