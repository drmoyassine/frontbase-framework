/**
 * Page storage for /api/pages/*
 * surface (migration v9). Id-keyed (unlike the framework's slug-keyed
 * published_pages used by eSSR), with soft-delete + immutable version snapshots.
 *
 * Community "publish": the worker IS the engine, so publish = mark live (the
 * API publish-to-engine fan-out collapses to a single local activation;
 * deployments list reflects that). RULE 2: every read/write filtered by tenant.
 */
import { KeyValueStore } from './store.js';
import type { DbRunner } from '@frontbase/edge-infra';
import { hasSitePageReference } from '@frontbase/edge-core/directory/configuration';
import { stripLayoutEnrichment } from './enrichment.js';

export interface StoredPageRow {
    id: string; name: string; slug: string; title: string | null; description: string | null;
    keywords: string | null; is_public: number; is_homepage: number; is_published: number; layout_data: string;
    seo_data: string | null; deleted_at: string | null; content_hash: string | null;
    created_at: string; updated_at: string;
}
export interface StoredPageVersionRow {
    id: string; page_id: string; version_number: number; layout_data: string;
    content_hash: string | null; label: string | null; created_at: string;
}

/** SHA-256 hex via the Web Crypto SubtleCrypto API (Workers-safe; no node:crypto). */
const hash = async (layout: string): Promise<string> => {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(layout));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

/** Serialize a row to the PageOut shape. */
export function serializePage(r: StoredPageRow): Record<string, unknown> {
    let layout: unknown;
    try { layout = JSON.parse(r.layout_data); } catch { layout = { content: [], root: {} }; }
    return {
        id: r.id, name: r.name, slug: r.slug, title: r.title, description: r.description,
        keywords: r.keywords, isPublic: !!r.is_public, isHomepage: !!r.is_homepage,
        layoutData: layout, createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at,
        contentHash: r.content_hash, hasUnpublishedChanges: true, deployments: [],
    };
}

const installFree = `NOT EXISTS (SELECT 1 FROM settings WHERE tenant_slug=? AND key='template_install:booking-for-x:v1' AND value LIKE '%"phase":"applying"%')`;
const routeKey=(slug:string)=>slug.replace(/^\/+|\/+$/g,'').toLowerCase();
export class PageNamespaceConflict extends Error {}
export class PagesStore {
    constructor(private runner: DbRunner, private tenant: string, private cloud=false,private publishingDomain?:string) {}

    private async publishSnapshot(row:StoredPageRow,now:string) {
        // Separate from user-labelled version history. Never serve the mutable editor row.
        await new KeyValueStore(this.runner,':publication:'+this.tenant).setJson(row.id,{
            name:row.name,slug:row.slug,description:row.description,layout_data:row.layout_data,
            is_public:row.is_public,is_homepage:row.is_homepage,
        },now);
    }

    async list(includeDeleted = false): Promise<StoredPageRow[]> {
        return await this.runner.query(
            `SELECT id, name, slug, title, description, keywords, is_public, is_homepage, is_published, layout_data, seo_data, deleted_at, content_hash, created_at, updated_at FROM compat_pages WHERE tenant_slug = ? ${includeDeleted ? '' : 'AND deleted_at IS NULL'} ORDER BY created_at`,
            [this.tenant],
        ) as unknown as StoredPageRow[];
    }
    async get(id: string): Promise<StoredPageRow | null> {
        const rows = await this.runner.query(
            'SELECT id, name, slug, title, description, keywords, is_public, is_homepage, is_published, layout_data, seo_data, deleted_at, content_hash, created_at, updated_at FROM compat_pages WHERE tenant_slug = ? AND id = ?',
            [this.tenant, id],
        );
        return (rows[0] as unknown as StoredPageRow) ?? null;
    }
    async getBySlug(slug: string, includeDeleted = false): Promise<StoredPageRow | null> {
        const rows = await this.runner.query(
            `SELECT id, name, slug, title, description, keywords, is_public, is_homepage, is_published, layout_data, seo_data, deleted_at, content_hash, created_at, updated_at FROM compat_pages WHERE tenant_slug = ? AND slug = ? ${includeDeleted ? '' : 'AND deleted_at IS NULL'}`,
            [this.tenant, slug],
        );
        return (rows[0] as unknown as StoredPageRow) ?? null;
    }
    async homepage(): Promise<StoredPageRow | null> {
        const rows = await this.runner.query(
            'SELECT id, name, slug, title, description, keywords, is_public, is_homepage, is_published, layout_data, seo_data, deleted_at, content_hash, created_at, updated_at FROM compat_pages WHERE tenant_slug = ? AND is_homepage = 1 AND deleted_at IS NULL',
            [this.tenant],
        );
        return (rows[0] as unknown as StoredPageRow) ?? null;
    }

    async create(input: { name: string; slug: string; title?: string | null; description?: string | null; isPublic?: boolean; layout_data?: unknown }, id: string, now: string): Promise<StoredPageRow> {
        // Strip enrich-on-read artifacts (console reads bake proxy dataRequests
        // for the canvas; a client round-trip would otherwise persist them,
        // where a stale queryConfig could shadow later binding edits).
        const layout = JSON.stringify(stripLayoutEnrichment(input.layout_data ?? { content: [], root: {} }));
        const ch = await hash(layout);
        const visibility = input.isPublic === false ? 0 : 1;
        const changed=await this.runner.exec(
            `INSERT INTO compat_pages (id,tenant_slug,name,slug,title,description,keywords,is_public,is_homepage,layout_data,seo_data,deleted_at,content_hash,created_at,updated_at,namespace_key) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${installFree} AND NOT EXISTS(SELECT 1 FROM compat_pages WHERE tenant_slug=? AND LOWER(RTRIM(LTRIM(slug,'/'),'/'))=?)`,
            [id,this.tenant,input.name,input.slug,input.title??null,input.description??null,null,visibility,0,layout,null,null,ch,now,now,routeKey(input.slug),this.tenant,this.tenant,routeKey(input.slug)],
        );
        if(changed!==1)throw new PageNamespaceConflict('Page route is reserved or template installation is in progress.');
        return { id, name: input.name, slug: input.slug, title: input.title ?? null, description: input.description ?? null, keywords: null, is_public: visibility, is_homepage: 0, is_published: 0, layout_data: layout, seo_data: null, deleted_at: null, content_hash: ch, created_at: now, updated_at: now };
    }

    async update(id: string, patch: { name?: string; title?: string | null; description?: string | null; slug?: string; keywords?: string | null; isPublic?: boolean; isHomepage?: boolean; layoutData?: unknown; layout_data?: unknown }, now: string, expectedHash?: string, expectedUpdatedAt?: string): Promise<StoredPageRow | null> {
        const existing = await this.get(id);
        if (!existing || (expectedHash !== undefined && existing.content_hash !== expectedHash) ||
            (expectedUpdatedAt !== undefined && existing.updated_at !== expectedUpdatedAt)) return null;
        const merged = {
            name: patch.name ?? existing.name, slug: patch.slug ?? existing.slug,
            title: patch.title !== undefined ? patch.title : existing.title,
            description: patch.description !== undefined ? patch.description : existing.description,
            keywords: patch.keywords !== undefined ? patch.keywords : existing.keywords,
            is_public: patch.isPublic !== undefined ? (patch.isPublic ? 1 : 0) : existing.is_public,
            is_homepage: patch.isHomepage !== undefined ? (patch.isHomepage ? 1 : 0) : existing.is_homepage,
        };
        // The Save sends the FULL page via PUT /api/pages/{id}/, including
        // layoutData. Without this, update() persisted only metadata and silently
        // dropped the canvas — so a refresh re-fetched an empty layout (CF-22 bug).
        // The dedicated /layout/ route still calls setLayout directly.
        const layoutSource = patch.layoutData ?? patch.layout_data;
        let layout_data = existing.layout_data;
        let content_hash = existing.content_hash;
        if (layoutSource !== undefined) {
            // Strip enrich-on-read artifacts before persisting (see create).
            layout_data = typeof layoutSource === 'string'
                ? stripLayoutEnrichment(layoutSource) as string
                : JSON.stringify(stripLayoutEnrichment(layoutSource));
            content_hash = await hash(layout_data);
        }
        const changed = await this.runner.exec(
            'UPDATE compat_pages SET name=?, slug=?, title=?, description=?, keywords=?, is_public=?, is_homepage=?, layout_data=?, content_hash=?, updated_at=?,namespace_key=CASE WHEN slug=? THEN namespace_key ELSE ? END WHERE tenant_slug=? AND id=? AND (? = 0 OR is_published = 0) AND '+installFree+" AND (slug=? OR NOT EXISTS(SELECT 1 FROM compat_pages other WHERE other.tenant_slug=? AND other.id<>? AND LOWER(RTRIM(LTRIM(other.slug,'/'),'/'))=?))" + (expectedHash === undefined ? '' : ' AND deleted_at IS NULL AND content_hash=?') +
                (expectedUpdatedAt === undefined ? '' : ' AND updated_at=?'),
            [merged.name, merged.slug, merged.title, merged.description, merged.keywords, merged.is_public, merged.is_homepage, layout_data,content_hash,now,merged.slug,routeKey(merged.slug),this.tenant,id,hasSitePageReference(layout_data)?1:0,this.tenant,merged.slug,this.tenant,id,routeKey(merged.slug), ...(expectedHash === undefined ? [] : [expectedHash]), ...(expectedUpdatedAt === undefined ? [] : [expectedUpdatedAt])],
        );
        if (changed !== 1) return null;
        return { ...existing, ...merged, layout_data, content_hash, updated_at: now } as StoredPageRow;
    }

    async setLayout(id: string, layoutData: unknown, now: string, expectedLayout?: string): Promise<StoredPageRow | null> {
        const existing = await this.get(id);
        if (!existing || (expectedLayout !== undefined && existing.layout_data !== expectedLayout)) return null;
        // Strip enrich-on-read artifacts before persisting (see create).
        const layout = typeof layoutData === 'string'
            ? stripLayoutEnrichment(layoutData) as string
            : JSON.stringify(stripLayoutEnrichment(layoutData));
        const ch = await hash(layout);
        const changed = await this.runner.exec('UPDATE compat_pages SET layout_data=?, content_hash=?, updated_at=? WHERE tenant_slug=? AND id=? AND (? = 0 OR is_published = 0) AND '+installFree + (expectedLayout === undefined ? '' : ' AND deleted_at IS NULL AND layout_data=?'), [layout,ch,now,this.tenant,id,hasSitePageReference(layout)?1:0,this.tenant, ...(expectedLayout === undefined ? [] : [expectedLayout])]);
        if (changed !== 1) return null;
        return { ...existing, layout_data: layout, content_hash: ch, updated_at: now };
    }

    async softDelete(id: string, now: string): Promise<boolean> {
        await this.runner.exec('UPDATE compat_pages SET deleted_at=?, updated_at=? WHERE tenant_slug=? AND id=? AND deleted_at IS NULL AND '+installFree, [now,now,this.tenant,id,this.tenant]);
        return true;
    }
    async restore(id: string, now: string): Promise<StoredPageRow | null> {
        await this.runner.exec('UPDATE compat_pages SET deleted_at=NULL, updated_at=? WHERE tenant_slug=? AND id=? AND '+installFree, [now,this.tenant,id,this.tenant]);
        return this.get(id);
    }
    async permanentDelete(id: string): Promise<boolean> {
        await this.runner.exec('DELETE FROM compat_pages WHERE tenant_slug=? AND id=? AND '+installFree, [this.tenant,id,this.tenant]);
        await this.runner.exec('DELETE FROM compat_page_versions WHERE tenant_slug=? AND page_id=? AND '+installFree, [this.tenant,id,this.tenant]);
        return true;
    }

    // Community publish = mark live; returns a synthetic "deployment" result.
    async publish(id: string, _engineId: string, now: string): Promise<{ success: boolean; previewUrl: string | null; version: number; message: string } | { success: false; error: string }> {
        const p = await this.get(id);
        if (!p) return { success: false, error: 'Page not found' };
        // Mark the page live — the eSSR serves rows with is_published = 1.
        if (hasSitePageReference(p.layout_data)) return { success: false, error: 'Shared site publication is unavailable' };
        const activated = await this.runner.exec(
            'UPDATE compat_pages SET is_published = 1, updated_at = ? WHERE tenant_slug = ? AND id = ? AND layout_data = ? AND '+installFree,
            [now,this.tenant,id,p.layout_data,this.tenant],
        );
        if (activated !== 1) return { success: false, error: 'Page changed before publication' };
        // snapshot a version on publish
        await this.snapshot(id, p.layout_data, p.content_hash, `Published ${now}`, now);
        if(this.cloud)await this.publishSnapshot(p,now);
        const previewUrl=this.cloud && this.publishingDomain && /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(this.tenant)
            ? 'https://'+this.tenant+'.'+this.publishingDomain+'/'+(p.is_homepage?'':routeKey(p.slug).split('/').map(encodeURIComponent).join('/'))
            : null;
        return { success: true, previewUrl, version: 1, message: `Page '${p.name}' published` };
    }

    /** Take a page offline (unpublish). The eSSR stops serving it. */
    async unpublish(id: string, now: string): Promise<boolean> {
        await this.runner.exec(
            'UPDATE compat_pages SET is_published = 0, updated_at = ? WHERE tenant_slug = ? AND id = ? AND '+installFree,
            [now,this.tenant,id,this.tenant],
        );
        return true;
    }

    /**
     * Seed a default homepage template if no homepage exists (fresh deploy). The
     * page is a normal compat_pages row — published (live at `/`) and fully
     * editable/deletable in the console. Idempotent: only creates when no
     * is_homepage page exists. A stable tenant seed identity arbitrates concurrent
     * cold starts through the existing primary key; a deleted starter is not resurrected.
     */
    static welcomeLayout() { return {
            root: {},
            content: [
                { id: 'seed-h', type: 'Heading', props: { content: 'Welcome to your new site', level: 'h1' } },
                { id: 'seed-t', type: 'Text', props: { content: 'This is your homepage. Edit it in the admin console, then publish to make changes live.' } },
                { id: 'seed-l', type: 'Link', props: { text: 'Open the admin console →', href: '/frontbase-admin', color: '#4338ca', underline: true } },
            ],
        }; }
    static async welcomeId(tenant:string) { const seedHash=await hash('frontbase:default-homepage:v1:'+tenant);return `${seedHash.slice(0,8)}-${seedHash.slice(8,12)}-5${seedHash.slice(13,16)}-a${seedHash.slice(17,20)}-${seedHash.slice(20,32)}`; }

    async ensureHomepage(now: string): Promise<void> {
        const existing = await this.runner.query(
            'SELECT id FROM compat_pages WHERE tenant_slug = ? AND is_homepage = 1 AND deleted_at IS NULL LIMIT 1',
            [this.tenant],
        );
        if (existing.length > 0) return;
        const layout=JSON.stringify(PagesStore.welcomeLayout());
        const ch=await hash(layout);
        const seedId=await PagesStore.welcomeId(this.tenant);
        const seeded=await this.runner.exec(
            'INSERT INTO compat_pages (id, tenant_slug, name, slug, title, description, keywords, is_public, is_homepage, is_published, layout_data, seo_data, deleted_at, content_hash, created_at, updated_at,namespace_key) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE '+installFree+' AND NOT EXISTS (SELECT 1 FROM compat_pages WHERE tenant_slug = ? AND is_homepage = 1 AND deleted_at IS NULL) ON CONFLICT DO NOTHING',
            [seedId, this.tenant, 'Home', 'home', 'Home', null, null, 1, 1, 1, layout, null, null, ch,now,now,'home',this.tenant,this.tenant],
        );
        if(seeded===1 && this.cloud){const row=await this.get(seedId);if(row)await this.publishSnapshot({...row,layout_data:layout},now)}
    }

    /**
     * Bulk-fetch the latest published version's content_hash + created_at for
     * each page id. "Published" = a snapshot whose label starts with
     * `Published ` (the label `publish()` writes on every publish). Manual
     * snapshots (POST /versions/) are ignored, so a hand-snapshot taken after
     * an edit can't masquerade as a live publish. RULE 2: tenant-scoped. Single
     * query — no N+1. Returns `{ [pageId]: { contentHash, createdAt } }`.
     */
    async latestPublishedHashes(pageIds: string[]): Promise<Record<string, { contentHash: string | null; createdAt: string }>> {
        const out: Record<string, { contentHash: string | null; createdAt: string }> = {};
        if (pageIds.length === 0) return out;
        const placeholders = pageIds.map(() => '?').join(',');
        const rows = await this.runner.query(
            `SELECT page_id, content_hash, created_at FROM compat_page_versions
             WHERE tenant_slug = ? AND page_id IN (${placeholders}) AND label LIKE 'Published %'
             ORDER BY page_id, version_number DESC`,
            [this.tenant, ...pageIds],
        ) as unknown as Array<{ page_id: string; content_hash: string | null; created_at: string }>;
        // ORDER BY page_id, version_number DESC → first row per page_id is the newest publish.
        for (const r of rows) {
            if (out[r.page_id] === undefined) {
                out[r.page_id] = { contentHash: r.content_hash, createdAt: r.created_at };
            }
        }
        return out;
    }

    // ---- versions ----
    async listVersions(pageId: string): Promise<StoredPageVersionRow[]> {
        return await this.runner.query('SELECT id, page_id, version_number, layout_data, content_hash, label, created_at FROM compat_page_versions WHERE tenant_slug=? AND page_id=? ORDER BY version_number DESC', [this.tenant, pageId]) as unknown as StoredPageVersionRow[];
    }
    async getVersion(versionId: string): Promise<StoredPageVersionRow | null> {
        const rows = await this.runner.query('SELECT id, page_id, version_number, layout_data, content_hash, label, created_at FROM compat_page_versions WHERE tenant_slug=? AND id=?', [this.tenant, versionId]);
        return (rows[0] as unknown as StoredPageVersionRow) ?? null;
    }
    async snapshot(pageId: string, layout: string, contentHash: string | null, label: string | null, now: string): Promise<StoredPageVersionRow> {
        const max = await this.runner.query('SELECT MAX(version_number) AS m FROM compat_page_versions WHERE tenant_slug=? AND page_id=?', [this.tenant, pageId]);
        const next = (Number((max[0] as Record<string, unknown>)?.m ?? 0)) + 1;
        const id = crypto.randomUUID();
        const changed=await this.runner.exec('INSERT INTO compat_page_versions (id,page_id,tenant_slug,version_number,layout_data,content_hash,label,created_at) SELECT ?,?,?,?,?,?,?,? WHERE '+installFree,[id,pageId,this.tenant,next,layout,contentHash,label,now,this.tenant]);
        if(changed!==1)throw new PageNamespaceConflict('Template installation is in progress.');
        return { id, page_id: pageId, version_number: next, layout_data: layout, content_hash: contentHash, label, created_at: now };
    }
    async rollback(pageId: string, versionId: string, now: string): Promise<{ page: StoredPageRow; version: StoredPageVersionRow; preRollbackVersion: StoredPageVersionRow } | null> {
        const v = await this.getVersion(versionId);
        const page = await this.get(pageId);
        if (!v || !page) return null;
        // snapshot current before rolling back, then restore the target layout
        const preRollbackVersion = await this.snapshot(pageId, page.layout_data, page.content_hash, `Pre-rollback`, now);
        const changed = await this.runner.exec('UPDATE compat_pages SET layout_data=?, content_hash=?, updated_at=? WHERE tenant_slug=? AND id=? AND (? = 0 OR is_published = 0) AND '+installFree, [v.layout_data,v.content_hash,now,this.tenant,pageId,hasSitePageReference(v.layout_data)?1:0,this.tenant]);
        if (changed !== 1) return null;
        return {
            page: { ...page, layout_data: v.layout_data, content_hash: v.content_hash, updated_at: now },
            version: v,
            preRollbackVersion,
        };
    }
}
