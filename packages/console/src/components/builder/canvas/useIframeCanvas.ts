/**
 * useIframeCanvas — drives the eSSR re-render cycle for the iframe canvas.
 *
 * Subscribes to `page.layoutData`. On every change:
 *  - debounce ~120ms (coalesce rapid mutations: inline-edit typing, Phase C
 *    style-slider drags) so the worker isn't stampeded;
 *  - abort any in-flight request (the layout already superseded it);
 *  - render the page and store the returned HTML for the iframe's load event.
 *
 * PHASE E RENDER PATH (SW-first, network fallback):
 *  1. PRIMARY — POST the reserved same-origin path /__fb_builder_render__ with
 *     the `{ layout, pageData }` body. The builder-scoped Service Worker
 *     intercepts this WHEN it is the active controller and runs the SAME
 *     `renderDocument(renderPage(layout))` the worker uses (imported from
 *     @frontbase/edge-core), answering `{ html }` LOCALLY — no network
 *     round-trip, zero drift vs the worker.
 *  2. FALLBACK — if the primary fails for ANY reason (network error, non-2xx,
 *     the 404 the framework worker returns while the SW is not yet active, or
 *     the render threw), retry the SAME body via POST /builder/api/reRender and
 *     use its `{ html }`.
 *
 * The consumed response shape (`{ html }`) is identical on both paths, so
 * IframeCanvas is unchanged. The Phase D debounce / coalesce / AbortController
 * behavior is preserved across both paths.
 *
 * The iframe element itself (and its `load` handler) is owned by IframeCanvas;
 * this hook only owns the fetch lifecycle and the resulting HTML string.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Page } from '@/types/builder';
import { buildReRenderRequest } from '@/lib/builder/iframeBridge';
import { sitePageReferenceSchema, siteConfigurationDraftSchema, projectSharedDirectoryPreview } from '@frontbase/edge-core/directory/configuration';
import { useBuilderStore } from '@/stores/builder';
import { useAuthStore } from '@/stores/auth';
import { stripLayoutEnrichment } from '@frontbase/edge-core/layout-enrichment';
import { localeDirection, localeSchema } from '@frontbase/edge-core/localization';
import { loadDirectoryCanvas, selectedDirectoryCollection } from '../directory/loadDirectoryCanvas';
import {loadMenuCanvas} from './loadMenuCanvas';
import { rememberPreviewLocale, restoredPreviewLocale } from '@/lib/offline-builder/previewLocale';
import { isCloud } from '@/lib/edition';
import { localPagesActive } from '@/lib/offline-builder/drafts';
import { renderOfflineDraft } from '@/lib/offline-builder/render';
import {resolveBlockTree} from '@frontbase/edge-core/block-versions';
import {
    fetchBuilderRender,
    fetchReRender,
    type BuilderApiOptions,
} from '@/lib/builder/builderApi';

export type IframeStatus = 'idle' | 'rendering' | 'ready' | 'error';

export interface UseIframeCanvasResult {
    /** The full HTML document string to assign to iframe.srcdoc. */
    html: string;
    status: IframeStatus;
    error: string | null;
    /** Monotonically bumped after each successful render commit. */
}

const DEBOUNCE_MS = 120;

export function useIframeCanvas(page: Page, systemEdgeUrl?: string, defaultOnly = false,
    force?: Readonly<Record<string, string>>, previewPath?: string | null): UseIframeCanvasResult {
    // Carry only the resolved language across a disconnect, never projected records.
    const actor = useAuthStore(state => state.user?.id);
    const tenant = useAuthStore(state => state.tenant?.id ?? state.user?.tenant_slug);
    const workspace = useAuthStore(state => state.user?.tenant_slug);
    const impersonating = useAuthStore(state => state.isImpersonating);
    const scope = JSON.stringify([tenant, workspace, actor, impersonating, systemEdgeUrl, page.id, previewPath]);
    const resolved = useRef<{ scope: string; locale: string } | null>(null);
    // A cold local shell has no engine inventory. Its implicit engine is
    // same-origin, exactly as it is after online discovery.
    const route = JSON.stringify([systemEdgeUrl || location.origin, previewPath ?? null]);
    const persist = useCallback((locale: string) => {
        if (!isCloud() && !impersonating && actor && workspace) {
            // A quota or device failure must never block editing.
            void rememberPreviewLocale(page.id, route, locale, {user: actor, tenant: workspace}).catch(() => {});
        }
    }, [actor, workspace, impersonating, page.id, route]);
    useEffect(() => {
        const ready = () => {
            if (resolved.current?.scope === scope) persist(resolved.current.locale);
        };
        window.addEventListener('frontbase:workspace-prepared', ready);
        return () => window.removeEventListener('frontbase:workspace-prepared', ready);
    }, [scope, persist]);
    const selectedId=useBuilderStore(state=>state.selectedComponentId);
    const editingVersions=useBuilderStore(state=>state.editingVersions);
    const previewConditions=useBuilderStore(state=>state.previewVersionConditions);
    const previewCollection=selectedDirectoryCollection(page.layoutData,selectedId);
    const [html, setHtml] = useState('');
    const [status, setStatus] = useState<IframeStatus>('idle');
    const [error, setError] = useState<string | null>(null);
    const [focusRevision, setFocusRevision] = useState(0);
    useEffect(() => { const refresh = () => setFocusRevision(n => n + 1); window.addEventListener('focus', refresh); return () => window.removeEventListener('focus', refresh); }, []);

    // Re-render whenever the layout, page identity, or resolved origin changes.
    // `page.layoutData` is a new reference on every mutation (structural
    // sharing), so this effect re-runs exactly when the canvas should update.
    useEffect(() => {
        if (resolved.current?.scope !== scope) resolved.current = null;
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const controller = new AbortController();

        const issue = async () => {
            setStatus((prev) => (prev === 'ready' ? 'rendering' : prev));
            setError(null);

            const body = buildReRenderRequest(page);
            if (defaultOnly || !previewConditions) body.layout = { ...body.layout, content: resolveBlockTree(body.layout.content, () => undefined, defaultOnly ? (force ?? {}) : editingVersions) as typeof body.layout.content };
            const role = sitePageReferenceSchema.safeParse(page.layoutData?.root.siteConfiguration).data?.role;
            // Edit the underlying layout without injecting live-only record data offline.
            const local = localPagesActive();
            const root = body.layout.root;
            const authored = localeSchema.safeParse(root.localeNavigation?.locale ?? root.publicationRecordContext?.locale);
            let locale = local ? resolved.current?.locale : undefined;
            const liveRecord = !local && previewPath && (role === 'program' || role === 'institution' || role === 'article' || role === 'editorial');
            if (liveRecord) {
                try {
                    const response = await fetch('/api/frontend-edit/canvas-preview/', {
                        method: 'POST', credentials: 'same-origin', signal: controller.signal,
                        headers: { 'Content-Type': 'application/json', 'X-Frontbase-Editor': '1' },
                        // Strip read-time aliases on a copy, preserving editor state and undo history.
                        body: JSON.stringify({
                            pageId: page.id, path: previewPath,
                            layout: stripLayoutEnrichment(structuredClone(body.layout)),
                        }),
                    });
                    if (!response.ok) throw new Error('Record preview unavailable');
                    const result = await response.json();
                    body.layout = result.layout;
                    locale = localeSchema.parse(result.locale);
                } catch {
                    if (!cancelled && !controller.signal.aborted) {
                        setHtml(''); setStatus('error'); setError('This live record could not be loaded. Reopen Builder from its public page to try again.');
                    }
                    return;
                }
            } else if (!local && (page.layoutData?.root.siteConfiguration !== undefined || page.layoutData?.root.directoryLanding!==undefined)) {
                try {
                    if(page.layoutData.root.siteConfiguration!==undefined)sitePageReferenceSchema.parse(page.layoutData.root.siteConfiguration);
                    const response = await fetch('/api/project/site-configuration/', { credentials: 'include', signal: controller.signal });
                    if (!response.ok) throw new Error();
                    const saved = siteConfigurationDraftSchema.parse((await response.json()).draft);
                    locale = localeSchema.safeParse(saved.configuration.site.locale).data;
                    body.layout = projectSharedDirectoryPreview(body.layout, saved.configuration);
                    body.layout = await loadDirectoryCanvas(body.layout, saved, controller.signal,previewCollection);
                } catch {
                    if (!cancelled && !controller.signal.aborted) { setHtml(''); setStatus('error'); setError('Shared settings or directory data unavailable. Reload shared settings and check preview parameters.'); }
                    return;
                }
                if (cancelled) return;
            }
            if(!local&&!liveRecord)try{body.layout=await loadMenuCanvas(body.layout,page.id,page.isHomepage?'/':`/${page.slug.replace(/^\/+|\/+$/g,'')}/`,controller.signal);}catch{if(!cancelled&&!controller.signal.aborted){setHtml('');setStatus('error');setError('Shared menu references are unavailable. Reload their saved version in Page Settings.');}return;}
            if (cancelled) return;
            if (local && !locale && !impersonating && !isCloud() && (role || root.directoryLanding !== undefined)) {
                locale = await restoredPreviewLocale(page.id, route).catch(() => undefined);
                if (cancelled) return;
                if (locale) resolved.current = { scope, locale };
            }
            locale ??= authored.data;
            if (locale) {
                body.pageData.locale = locale;
                body.pageData.direction = localeDirection(locale);
            }
            const baseOpts: BuilderApiOptions = {
                systemEdgeUrl,
                signal: controller.signal,
            };

            // Helper: was this error a deliberate cancellation (not a failure)?
            const isAbort = (e: unknown) =>
                controller.signal.aborted ||
                (e instanceof DOMException && e.name === 'AbortError');

            // Commit a successful { html } from EITHER path identically.
            const commit = (html: string) => {
                if (cancelled) return;
                if (!local) {
                    if (locale && resolved.current?.locale !== locale && (role || root.directoryLanding !== undefined)) persist(locale);
                    resolved.current = locale ? { scope, locale } : null;
                }
                setHtml(html);
                setStatus('ready');
            };

            // Only attempt the SW primary path when a Service Worker is actually
            // CONTROLLING this page. On cold start (or if the SW failed to
            // register/activate) there is no controller, so the
            // /__fb_builder_render__ fetch would just 404 on the worker and
            // immediately fall back — a wasted round-trip that ALSO provokes
            // intermittent 503s from the rapid 404→fallback sequence. Going
            // straight to reRender when uncontrolled keeps the canvas clean.
            const swController =
                typeof navigator !== 'undefined' ? navigator.serviceWorker?.controller : null;

            if (local) {
                try { commit(await renderOfflineDraft(body, controller.signal)); }
                catch (err) {
                    if (cancelled || isAbort(err)) return;
                    setError('The offline renderer is unavailable. Prepare the workspace again while connected.');
                    setStatus('error');
                }
                return;
            }
            if (swController) {
                try {
                    // PRIMARY: builder-scoped Service Worker virtual fetch. When
                    // the SW is active it answers LOCALLY (zero drift, no
                    // round-trip).
                    const primary = await fetchBuilderRender(body, baseOpts);
                    commit(primary.html);
                    return;
                } catch (primaryErr: unknown) {
                    // Cancellation is not a failure — bail without surfacing error.
                    if (cancelled || isAbort(primaryErr)) return;
                    // Otherwise fall through to the network fallback below.
                }
            }

            // PRIMARY when no SW controls the page, or FALLBACK after a SW
            // failure: the worker's POST /builder/api/reRender. Same body, same
            // { html } response shape.
            try {
                const fallback = await fetchReRender(body, baseOpts);
                commit(fallback.html);
            } catch (fallbackErr: unknown) {
                if (cancelled || isAbort(fallbackErr)) return;
                const detail =
                    fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
                setError(detail);
                setStatus('error');
            }
        };

        // Trailing debounce: rapid mutations reset the timer; only the final
        // layout in the burst is actually rendered.
        timer = setTimeout(() => {
            timer = null;
            void issue();
        }, DEBOUNCE_MS);

        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
            // Abort an in-flight fetch so its stale result never lands.
            controller.abort();
        };
        // Deps mirror EXACTLY what buildReRenderRequest(page) consumes (layout
        // content/root via page.layoutData, plus pageData: title ?? name, slug,
        // description) plus the effect's own systemEdgeUrl input. page.id is
        // participates in shared menu reference validation.
    }, [
        scope,
        route,
        persist,
        defaultOnly,
        force,
        page.layoutData,
        page.id,
        page.isHomepage,
        focusRevision,
        previewCollection,
        previewPath,
        editingVersions,
        previewConditions,
        page.title,
        page.name,
        page.slug,
        page.description,
        systemEdgeUrl,
    ]);

    return { html, status, error };
}
