/**
 * CF-22 P2 Wave 1b — the `pages` tag (17 ops): the Builder Studio surface.
 * API (id-keyed) via PagesStore (migration v9), with soft-delete,
 * immutable versions, restore/rollback, and community "publish" (the worker IS
 * the engine → publish = mark live + snapshot a version). Responses conform to
 * the vendored PageEnvelope / PageVersion / PublishResult shapes.
 *
 * Static routes (/homepage/, /public/{slug}/) registered before /{page_id}/.
 */
import type { Context, Hono } from 'hono';
import { workspaceManager } from '../../db/cloud-projects.js';
import type { DbRunner } from '@frontbase/edge-infra';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import { PagesStore, serializePage, type StoredPageRow, type StoredPageVersionRow } from '../pages-store.js';
import {frontendSourceLocale,projectSourceFrontendCopy} from './frontend-edit.js';
import {sourceCopyForList} from '../frontend-copy.js';
import type { PageLayoutData } from '@frontbase/edge-core';
import { isSystemEngine } from './edge-shapes.js';
import { validateDirectoryLayout } from '../directory-configuration.js';
import { hasSitePageReference } from '@frontbase/edge-core/directory/configuration';
import {
    deploysThisMonth, planLimitsForCaller, principalRole, privatePagesBlocked,
    publishGate, type PlanLimits,
} from '../plans/gates.js';

type App = Hono<{ Variables: ConsoleAuthVars }>;

// For prepared-device traffic only. The server still authorizes the request normally.
// A stale tab must not send a queued draft after another login replaced its cookie.
function matchesDraftAccount(c: Context<{ Variables: ConsoleAuthVars }>) {
    const expected = c.req.header('X-Frontbase-Draft-Account');
    if (expected === undefined) return true;
    const user = c.get('principal').user as { id?: string; sub?: string; role?: string } | null;
    const id = user?.id ?? user?.sub;
    return !!id && workspaceManager(user?.role) &&
        expected === encodeURIComponent(JSON.stringify([c.get('tenant'), id]));
}

const serializeVersion = (v: StoredPageVersionRow, withLayout = false): Record<string, unknown> => {
    const out: Record<string, unknown> = {
        id: v.id,
        pageId: v.page_id,
        versionNumber: v.version_number,
        contentHash: v.content_hash,
        label: v.label,
        layoutData: null,
        createdAt: v.created_at,
    };
    if (withLayout) { try { out.layoutData = JSON.parse(v.layout_data); } catch { out.layoutData = { content: [], root: {} }; } }
    return out;
};

/**
 * Compute the badge fields (`hasUnpublishedChanges`, `deployments`) that
 * `serializePage` hardcodes, and override them on the serialized envelope.
 *
 * `hasUnpublishedChanges`:
 *   - not live (is_published = 0) → true (draft / taken offline)
 *   - live + a Published snapshot exists → current content_hash !== snapshot hash
 *   - live + no Published snapshot (e.g. seeded homepage, or a page published
 *     before versions existed) → assume clean (false); we have no reference.
 *
 * `deployments`: the worker IS the engine, so a live page has one synthetic
 * deployment targeting the system edge. Shape mirrors the API
 * PageDeployment.
 */
const withBadge = (
    row: StoredPageRow,
    latest: { contentHash: string | null; createdAt: string } | undefined,
): Record<string, unknown> => {
    const out = serializePage(row);
    const live = !!row.is_published;
    let hasUnpublished: boolean;
    if (!live) hasUnpublished = true;
    else if (latest) hasUnpublished = (row.content_hash ?? null) !== (latest.contentHash ?? null);
    else hasUnpublished = false;
    out.hasUnpublishedChanges = hasUnpublished;
    // Deployments is always an empty array (no synthetic objects)
    out.deployments = [];
    return out;
};

/** Parse an auth_forms.config JSON blob into a plain object (never throws). */
function parseAuthFormConfig(value: unknown): Record<string, unknown> {
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
    if (typeof value !== 'string' || value.length === 0) return {};
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed as Record<string, unknown>
            : {};
    } catch {
        return {};
    }
}

/**
 * Bake the tenant's primary auth-form config onto a published page's
 * `primary_auth_form` column (migration v19).
 *   - only PRIVATE pages are stamped (a public page never shows the gate, so
 *     the API leaves primary_auth_form = None for public pages);
 *   - the baked shape is the AuthFormConfig the eSSR overlay reads —
 *     {type, title (the form's name), primaryColor, providers, magicLink,
 *     showLinks}.
 *
 * Resolution matches the framework's own /api/auth-forms/primary/ route: the
 * is_primary row, else the first active form, ordered by is_primary DESC,
 * created_at DESC. RULE 2: tenant-scoped lookup + update.
 *
 * NOTE: non-fatal — the caller has already marked the page live; a failure here
 * leaves primary_auth_form NULL and the overlay falls back to its defaults.
 */
async function stampPrimaryAuthForm(runner: DbRunner, tenant: string, page: StoredPageRow): Promise<void> {
    // Only private pages need the overlay config baked.
    if (page.is_public !== 0) return;
    const rows = await runner.query(
        'SELECT name, type, config FROM auth_forms WHERE tenant_slug = ? ORDER BY is_primary DESC, created_at DESC',
        [tenant],
    ) as Array<{ name: string; type: string; config: unknown }>;
    // Pick the is_primary row, else the first active form (is_active undefined → active).
    let chosen: { name: string; type: string; config: Record<string, unknown> } | null = null;
    for (const candidate of rows) {
        const cfg = parseAuthFormConfig(candidate.config);
        const active = cfg.is_active === undefined || Boolean(cfg.is_active);
        if (!chosen && active) chosen = { name: candidate.name, type: candidate.type, config: cfg };
        if (Boolean(cfg.is_primary)) { chosen = { name: candidate.name, type: candidate.type, config: cfg }; break; }
    }
    if (!chosen) return;
    const baked: Record<string, unknown> = {
        type: chosen.type === 'signup' || chosen.type === 'both' ? chosen.type : 'login',
        title: chosen.name,
        providers: Array.isArray(chosen.config.providers) ? chosen.config.providers : [],
        magicLink: Boolean(chosen.config.magicLink),
        showLinks: true,
    };
    if (typeof chosen.config.primaryColor === 'string') baked.primaryColor = chosen.config.primaryColor;
    await runner.exec(
        'UPDATE compat_pages SET primary_auth_form = ? WHERE tenant_slug = ? AND id = ?',
        [JSON.stringify(baked), tenant, page.id],
    );
}

export function registerPagesRoutes(
    app: App,
    storeFor: (t: string) => PagesStore,
    now: () => string,
    runner?: DbRunner,
    /**
     * Enrich a layout for DISPLAY (builder canvas data preview): bakes the
     * proxy dataRequest the client hydration runtime needs to fetch. Reads
     * only — every write path strips it back off via stripLayoutEnrichment so
     * nothing enriched ever persists into stored layouts.
     */
    enrichLayout?: (tenant: string, layout: unknown) => Promise<unknown>,
    /**
     * A-25 WA5: the tenant's effective plan limits (cloud wiring). Absent
     * (self-host / pure fixtures) ⇒ unlimited ⇒ every plan gate is inert.
     */
    planLimitsFor?: (tenant: string) => Promise<PlanLimits | null>,
    publishing?: import('../project-publishing.js').ProjectPublishing,
    enrichLayouts?: (tenant: string, layouts: unknown[]) => Promise<unknown[]>,
): void {
    /** The caller's effective limits — null when unbounded (no accessor wired,
     *  or the caller is the master admin, who bypasses every plan gate). */
    const callerLimits = async (c: {
        get(name: 'principal'): unknown;
        get(name: 'tenant'): string;
    }): Promise<PlanLimits | null> => {
        if (!planLimitsFor) return null;
        return await planLimitsForCaller(planLimitsFor, c.get('tenant'), principalRole(c));
    };
    /** Enrich a serialized envelope's layoutData in place (non-fatal). */
    const enrichData = async (tenant: string, data: Record<string, unknown> | null): Promise<Record<string, unknown> | null> => {
        if (!data || data.layoutData === undefined || data.layoutData === null) return data;
        try {
            if(enrichLayout)data.layoutData = await enrichLayout(tenant, data.layoutData);
        } catch { /* non-fatal — canvas falls back to "No data available" */ }
        if(runner&&typeof data.id==='string')data.layoutData=(await projectSourceFrontendCopy(runner,tenant,data.id,data.layoutData as import('@frontbase/edge-core').PageLayoutData)).layout;
        return data;
    };

    // GET /api/pages/
    app.get('/api/pages/', async (c) => {
        if (!matchesDraftAccount(c)) return c.json({ detail: 'Verify your workspace before syncing drafts.' }, 403);
        const store = storeFor(c.get('tenant'));
        const includeDeleted = c.req.query('includeDeleted') === 'true';
        const rows = await store.list(includeDeleted);
        const latest = await store.latestPublishedHashes(rows.map((r) => r.id));
        const tenant = c.get('tenant');
        const projectBadges = await publishing?.badges(tenant);
        const data = rows.map(r => {
            const item=withBadge(r,latest[r.id]);
            if(tenant.includes(':project:')) {
                const deployments=projectBadges?.get(r.id)??[];
                item.deployments=deployments;
                item.hasUnpublishedChanges=!deployments.length||deployments.some(d=>d.contentHash!==r.content_hash);
            }
            return item;
        });
        // Cloud opens Builder from list data. Avoid opening a set of database
        // connections per page just to obtain the same project-wide metadata.
        if (data.length && enrichLayouts && runner) {
            const layouts = await enrichLayouts(tenant, data.map(item => item.layoutData));
            if (layouts.length !== data.length) throw Error('page_layout_count_mismatch');
            const projectCopy = await sourceCopyForList(runner,tenant,()=>frontendSourceLocale(runner,tenant));
            for (const [i, item] of data.entries()) {
                const layout = layouts[i];
                item.layoutData = projectCopy && layout != null
                    ? (await projectCopy(rows[i]!.id, layout as PageLayoutData)).layout : layout;
            }
        } else {
            await Promise.all(data.map(item => enrichData(tenant,item)));
        }
        return c.json({ success: true, data, error: null });
    });
    // POST /api/pages/
    app.post('/api/pages/', async (c) => {
        if (!matchesDraftAccount(c)) return c.json({ detail: 'Verify your workspace before syncing drafts.' }, 403);
        const body = await c.req.json().catch(() => null) as { name?: string; slug?: string; title?: string; description?: string; isPublic?: unknown; is_public?: unknown; layoutData?: unknown; layout_data?: unknown } | null;
        if (!body?.name || !body.slug) return c.json({ success: false, error: 'name and slug are required' }, 422);
        // Enforce the existing plan gate before inserting a private draft.
        const privateDraft = body.isPublic === false || body.is_public === false;
        if (privateDraft) {
            if (privatePagesBlocked(await callerLimits(c))) {
                return c.json({ detail: 'Private pages are not available on your current plan' }, 403);
            }
        }
        const store = storeFor(c.get('tenant'));
        // Check for duplicate slug before creating (400 on conflict)
        const directoryError = await validateDirectoryLayout(body.layoutData ?? body.layout_data, c.get('tenant'), runner);
        if (directoryError) return c.json(directoryError.body, directoryError.status);
        const existing = await store.getBySlug(body.slug);
        if (existing) return c.json({ success: false, error: 'A page with this slug already exists' }, 400);
        const row = await store.create(
            { name: body.name, slug: body.slug, title: body.title, description: body.description, isPublic: !privateDraft, layout_data: body.layoutData ?? body.layout_data },
            crypto.randomUUID(), now(),
        );
        return c.json({ success: true, data: serializePage(row), message: null, error: null }, 201);
    });

    // Static routes before the {page_id} param route.
    // GET /api/pages/homepage/
    app.get('/api/pages/homepage/', async (c) => {
        const store = storeFor(c.get('tenant'));
        const row = await store.homepage();
        // Parity fix: return 404 if there's no real homepage (The API has no
        // homepage by default; framework may seed one at boot via ensureHomepage).
        // Detect the seed by its default name/slug — no need to validate content.
        if (!row) return c.json({ detail: 'No homepage configured' }, 404);
        const isAutoSeed = row.name === 'Home' && row.slug === 'home' && row.is_homepage === 1;
        if (isAutoSeed) {
            return c.json({ detail: 'No homepage configured' }, 404);
        }
        const latest = await store.latestPublishedHashes([row.id]);
        return c.json({ success: true, data: withBadge(row, latest[row.id]), message: null, error: null });
    });
    // GET /api/pages/public/{slug}/
    app.get('/api/pages/public/:slug/', async (c) => {
        const store = storeFor(c.get('tenant'));
        const row = await store.getBySlug(c.req.param('slug'));
        if (!row) return c.json({ detail: `Page not found: ${c.req.param('slug')}` }, 404);
        const latest = await store.latestPublishedHashes([row.id]);
        return c.json({ success: true, data: await enrichData(c.get('tenant'), withBadge(row, latest[row.id])), message: null, error: null });
    });

    // GET /api/pages/{page_id}/
    app.get('/api/pages/:page_id/', async (c) => {
        const store = storeFor(c.get('tenant'));
        const row = await store.get(c.req.param('page_id'));
        if (!row) return c.json({ success: false, error: 'Page not found' }, 404);
        const latest = await store.latestPublishedHashes([row.id]);
        return c.json({ success: true, data: await enrichData(c.get('tenant'), withBadge(row, latest[row.id])), message: null, error: null });
    });
    // PUT /api/pages/{page_id}/
    app.put('/api/pages/:page_id/', async (c) => {
        if (!matchesDraftAccount(c)) return c.json({ detail: 'Verify your workspace before syncing drafts.' }, 403);
        const body = await c.req.json().catch(() => ({}));
        const match = c.req.header('If-Match');
        const base = c.req.header('X-Frontbase-Draft-Updated');
        if (c.req.header('X-Frontbase-Draft-Account') !== undefined && (!match || !base))
            return c.json({ detail: 'Draft revision required.' }, 409);
        if (match && !/^"[a-f0-9]{64}"$/.test(match)) return c.json({ detail: 'Invalid draft revision' }, 400);
        const prior = await storeFor(c.get('tenant')).get(c.req.param('page_id'));
        if (prior?.is_published && hasSitePageReference(body.layoutData ?? body.layout_data ?? prior.layout_data)) return c.json({ detail: 'Unpublish this page before linking shared settings' }, 409);
        // A-25 WA5 plan gate: `private_pages` — the only write path that can
        // actually set privacy (store.update's isPublic patch field). Refuse
        // the flip BEFORE it lands; already-public pages are never unpubliced
        // retroactively by a plan change.
        const wantsPrivate = (body as { isPublic?: unknown; is_public?: unknown }).isPublic === false
            || (body as { is_public?: unknown }).is_public === false;
        if (wantsPrivate && prior && (await publishing?.badges(c.get('tenant')))?.has(prior.id))
            return c.json({ detail:'Unpublish this page from each destination before making it private.' },409);
        if (wantsPrivate && privatePagesBlocked(await callerLimits(c))) {
            return c.json({ detail: 'Private pages are not available on your current plan' }, 403);
        }
        const directoryError = await validateDirectoryLayout(body.layoutData ?? body.layout_data, c.get('tenant'), runner);
        if (directoryError) return c.json(directoryError.body, directoryError.status);
        const row = await storeFor(c.get('tenant')).update(c.req.param('page_id'), body, now(), match?.slice(1, -1), base);
        if (!row && match && prior) return c.json({ detail: 'The layout draft changed. Reload before saving.' }, 409);
        if (!row) return c.json({ success: false, error: 'Page not found' }, 404);
        return c.json({ success: true, data: serializePage(row), message: null, error: null });
    });
    // PUT /api/pages/{page_id}/layout/
    app.put('/api/pages/:page_id/layout/', async (c) => {
        const body = await c.req.json().catch(() => ({})) as { layoutData?: unknown };
        if (body.layoutData === undefined) {
            return c.json({ detail: 'layoutData is required' }, 400);
        }
        const prior = await storeFor(c.get('tenant')).get(c.req.param('page_id'));
        if (prior?.is_published && hasSitePageReference(body.layoutData)) return c.json({ detail: 'Unpublish this page before linking shared settings' }, 409);
        const directoryError = await validateDirectoryLayout(body.layoutData, c.get('tenant'), runner);
        if (directoryError) return c.json(directoryError.body, directoryError.status);
        const row = await storeFor(c.get('tenant')).setLayout(c.req.param('page_id'), body.layoutData, now());
        if (!row) return c.json({ success: false, error: 'Page not found' }, 404);
        return c.json({ success: true, data: serializePage(row), error: null });
    });
    // DELETE /api/pages/{page_id}/  (soft delete → trash)
    app.delete('/api/pages/:page_id/', async (c) => {
        const store = storeFor(c.get('tenant'));
        const existing = await store.get(c.req.param('page_id'));
        if (!existing) return c.json({ success: false, error: 'Page not found' }, 404);
        if ((await publishing?.badges(c.get('tenant')))?.has(existing.id))
            return c.json({detail:'Unpublish this page from each destination before deleting it.'},409);
        await store.softDelete(c.req.param('page_id'), now());
        return c.json({ success: true, data: null, message: 'Page moved to trash successfully', error: null });
    });
    // POST /api/pages/{page_id}/restore/
    app.post('/api/pages/:page_id/restore/', async (c) => {
        const row = await storeFor(c.get('tenant')).restore(c.req.param('page_id'), now());
        if (!row) return c.json({ success: false, error: 'Page not found' }, 404);
        return c.json({ success: true, data: serializePage(row), message: 'Page restored successfully', error: null });
    });
    // DELETE /api/pages/{page_id}/permanent/
    app.delete('/api/pages/:page_id/permanent/', async (c) => {
        const store = storeFor(c.get('tenant'));
        const existing = await store.get(c.req.param('page_id'));
        if (!existing) return c.json({ success: false, error: 'Page not found' }, 404);
        await store.permanentDelete(c.req.param('page_id'));
        return c.json({ success: true, data: null, message: 'Page permanently deleted', error: null });
    });

    // Publish (community: the worker is the engine).
    // POST /api/pages/{page_id}/publish/{engine_id}/
    app.post('/api/pages/:page_id/publish/:engine_id/', async (c) => {
        const tenant = c.get('tenant');
        const store = storeFor(tenant);
        const pageId = c.req.param('page_id');
        const page = await store.get(pageId);
        if (!page) {
            return c.json({ detail: `Page not found: ${pageId}` }, 404);
        }
        const engineId = c.req.param('engine_id');
        const directoryError = await validateDirectoryLayout(page.layout_data, tenant, runner, true);
        if (directoryError) return c.json(directoryError.body, directoryError.status);
        // The system edge (the worker itself) is the local publish target; keep
        // accepting the legacy 'local' id for back-compat.
        const project=tenant.includes(':project:');
        if (project ? !publishing?.get(tenant,engineId) : (engineId !== 'local' && !isSystemEngine(engineId))) {
            return c.json({ detail: `Engine not found: ${engineId}` }, 404);
        }
        // A-25 WA5 plan gates at publish: `pages` (over-cap footprint cannot go
        // further live) + `deploys_monthly` (calendar-month publish budget).
        // Counted only when the caller is actually gated (limits non-null).
        if (planLimitsFor) {
            const limits = await planLimitsForCaller(planLimitsFor, tenant, principalRole(c));
            const pageCount = (await store.list(false)).length;
            const deploys = runner ? await deploysThisMonth(runner, tenant, now()) : 0;
            const blocked = publishGate(limits, pageCount, deploys);
            if (blocked) return c.json(blocked, 402);
        }
        if (project) {
            if(hasSitePageReference(page.layout_data)) return c.json({detail:'Publish standalone layouts only.'},409);
            const timestamp=now();
            const result=await publishing!.write(tenant,engineId,page,timestamp);
            if(!result)return c.json({success:false,error:'Check the public page, route and bound engine.'},409);
            await store.snapshot(pageId,page.layout_data,page.content_hash,'Published '+timestamp,timestamp);
            return c.json(result);
        }
        const res = await store.publish(pageId, engineId, now());
        if (!res.success) return c.json(res, 404);
        // Bake the tenant's primary auth-form config onto the page so the
        // private-page gating overlay skins from real config. See
        // stampPrimaryAuthForm for the field-for-field API mapping.
        //
        // SEAM: registerPagesRoutes does not receive `runner` today — app.ts
        // calls it as (app, pagesFor, now) — so `runner` is undefined and this
        // is a no-op until the one-line activation in createApiApp:
        //     registerPagesRoutes(app, pagesFor, now, runner);
        // The column (migration v19) + the worker SELECT already honor any row
        // with primary_auth_form set, so this stamp is the last wiring step.
        // Non-fatal: publish already succeeded; on failure the overlay simply
        // falls back to its built-in defaults.
        if (runner) {
            try {
                await stampPrimaryAuthForm(runner, tenant, page);
            } catch (e) {
                console.error('[pages.publish] stampPrimaryAuthForm failed:', (e as Error)?.message ?? e);
            }
        }
        return c.json(res);
    });
    // POST /api/pages/{page_id}/publish-batch/  (single local engine)
    app.post('/api/pages/:page_id/publish-batch/', async (c) => {
        const ok = true;
        return c.json({
            success: ok,
            message: null,
            results: [],
            error: null,
        });
    });
    // POST /api/pages/{page_id}/unpublish/{engine_id}/
    app.post('/api/pages/:page_id/unpublish/:engine_id/', async (c) => {
        const row = await storeFor(c.get('tenant')).get(c.req.param('page_id'));
        if (!row) return c.json({ success: false, error: 'Page not found' }, 404);
        const engineId = c.req.param('engine_id');
        if(c.get('tenant').includes(':project:')){
            const result=await publishing?.write(c.get('tenant'),engineId,row,now(),true);
            return result?c.json(result):c.json({success:false,error:'No matching project deployment'},409);
        }
        if (engineId !== 'local' && !isSystemEngine(engineId)) {
            return c.json({
                success: false,
                data: null,
                message: null,
                error: `Edge engine not found: ${engineId}`,
            });
        }
        await storeFor(c.get('tenant')).unpublish(c.req.param('page_id'), now());
        return c.json({ success: true, data: null, message: 'Page unpublished', error: null });
    });

    // Versions.
    // GET /api/pages/{page_id}/versions/
    app.get('/api/pages/:page_id/versions/', async (c) => {
        const store = storeFor(c.get('tenant'));
        if (!await store.get(c.req.param('page_id'))) {
            return c.json({ detail: 'Page not found' }, 404);
        }
        const rows = await store.listVersions(c.req.param('page_id'));
        return c.json({ success: true, data: rows.map((v) => serializeVersion(v)), error: null });
    });
    // POST /api/pages/{page_id}/versions/
    app.post('/api/pages/:page_id/versions/', async (c) => {
        const store = storeFor(c.get('tenant'));
        const page = await store.get(c.req.param('page_id'));
        if (!page) return c.json({ success: false, error: 'Page not found' }, 404);
        const body = await c.req.json().catch(() => ({}));
        const v = await store.snapshot(c.req.param('page_id'), page.layout_data, page.content_hash, (body as { label?: string }).label ?? null, now());
        return c.json({ success: true, data: serializeVersion(v), message: null, error: null });
    });
    // GET /api/pages/{page_id}/versions/{version_id}/
    app.get('/api/pages/:page_id/versions/:version_id/', async (c) => {
        const v = await storeFor(c.get('tenant')).getVersion(c.req.param('version_id'));
        if (!v) return c.json({ success: false, error: 'Version not found' }, 404);
        return c.json({ success: true, data: await enrichData(c.get('tenant'), serializeVersion(v, true)), message: null, error: null });
    });
    // POST /api/pages/{page_id}/rollback/
    app.post('/api/pages/:page_id/rollback/', async (c) => {
        const body = await c.req.json().catch(() => ({}));
        const targetVersionId = (body as { version_id?: string }).version_id;
        if (!targetVersionId) return c.json({ success: false, error: 'version_id is required' }, 422);
        const store = storeFor(c.get('tenant'));
        if (!await store.get(c.req.param('page_id'))) {
            return c.json({ detail: 'Page not found' }, 404);
        }
        const targetVersion = await store.getVersion(targetVersionId);
        if (!targetVersion) {
            return c.json({ detail: 'Target version not found' }, 404);
        }
        const current = await store.get(c.req.param('page_id'));
        if (current?.is_published && hasSitePageReference(targetVersion.layout_data)) return c.json({ detail: 'Unpublish this page before restoring shared settings' }, 409);
        const directoryError = await validateDirectoryLayout(targetVersion.layout_data, c.get('tenant'), runner);
        if (directoryError) return c.json(directoryError.body, directoryError.status);
        const res = await store.rollback(c.req.param('page_id'), targetVersionId, now());
        if (!res) return c.json({ detail: 'Target version not found' }, 404);
        return c.json({
            success: true,
            message: `Rolled back to version ${res.version.version_number}`,
            data: {
                preRollbackVersionId: res.preRollbackVersion.id,
                restoredVersionNumber: res.version.version_number,
            },
            error: null,
        });
    });
}
