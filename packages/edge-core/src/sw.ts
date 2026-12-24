/** Network first except for installed, content-addressed database files. Only the offline
 * installer can populate a bundle. A network denial is never a cache miss. */
import type { Hono } from 'hono';
import type { SiteManifest } from './manifest.js';

interface SWFetchEvent {
    readonly request: Request;
    respondWith(response: Response | Promise<Response>): void;
}
interface SWGlobal {
    location: { origin: string };
    skipWaiting(): Promise<void>;
    clients: { claim(): Promise<unknown> };
    addEventListener(type: 'install' | 'activate', listener: (event: { waitUntil(p: Promise<unknown>): void }) => void): void;
    addEventListener(type: 'fetch', listener: (event: SWFetchEvent) => void): void;
}

const indexName = 'frontbase-offline-index-v1';
const publicName = 'frontbase-offline-public-v1';
const reserved = /^\/(?:api|admin|frontbase-admin|frontbase-setup|setup|builder|console|static|_frontbase|\.well-known|sw\.js)(?:\/|$)/i;
const staticFile = /^\/(?:admin|frontbase-admin)\/(?:[\w.-]+\/)*[\w.-]+\.(?:js|mjs|wasm|css|data|tar\.gz|json|png|ico|svg|webp|avif|jpe?g|gif|woff2?|ttf|otf)$/i;

/** Exact keys only. Never treat an unknown API or resource as an SPA route. */
function target(req: Pick<Request, 'mode'>, url: URL) {
    const path = url.pathname;
    if (path.startsWith('//') || /%2f|%5c|%00/i.test(path) || url.username || url.password) return;
    const admin = /^\/(frontbase-admin|admin)(?:\/|$)/.exec(path);
    if (admin) {
        const base = '/' + admin[1] + '/';
        if (staticFile.test(path) || path === base + 'device-inference.html' || path === base + 'frontagent/visitor.html' || path === base + 'frontagent/records.html') {
            if (url.search) return;
            return { kind: 'bundle', key: url.href, base, visitor: path.startsWith(base + 'frontagent/') };
        }
        if (req.mode === 'navigate' && /^\/(?:frontbase-admin|admin)(?:\/(?:dashboard|pages|builder|settings)(?:\/[\w-]+)*)?\/?$/.test(path)) {
            return { kind: 'bundle', key: url.origin + base, base, visitor: false };
        }
        return;
    }
    if (/^\/static\/react\/hydrate\.js(?:\?v=[\w.-]+)?$/.test(path + url.search)
        || (!url.search && /^\/static\/assets\/[\w.-]+$/.test(path))) return { kind: 'static', key: url.href };
    if (req.mode === 'navigate' && !url.search && !reserved.test(path)) return { kind: 'public', key: url.href };
}

async function lookup(origin: string, match: NonNullable<ReturnType<typeof target>>) {
    if (match.kind !== 'bundle') {
        const item = await caches.match(match.key, { cacheName: publicName });
        if (!item || item.status !== 200 || item.redirected ||
            /\b(?:private|no-store)\b/i.test(item.headers.get('cache-control') ?? '')) return;
        if (match.kind === 'public' && (item.headers.get('X-Frontbase-Offline') !== 'public-v1'
            || item.headers.get('X-Frontbase-Published-Page') !== 'public'
            || !item.headers.get('Content-Type')?.startsWith('text/html'))) return;
        return item;
    }
    // The builder also uses the visitor bundle's database worker and extensions.
    for (const surface of match.visitor ? ['visitor', 'workspace', 'records'] : ['workspace']) {
        const marker = await caches.match(origin + match.base + '.offline-' + surface, { cacheName: indexName });
        const name = await marker?.text();
        if (name && /^frontbase-offline-v1-(workspace|visitor|records)-[a-f0-9-]{36}$/.test(name)) {
            const asset = await caches.match(match.key, { cacheName: name });
            if (asset) return asset;
        }
    }
}

/** Check the same entries as the worker without making a network request. */
export async function cachedOfflineResource(url: URL, mode: RequestMode) {
    if (typeof caches === 'undefined' || url.origin !== location.origin) return;
    const match = target({mode}, url);
    if (match) return lookup(url.origin, match);
}

/** Shared with the builder-scoped worker which supersedes /sw.js on deep links. */
export function offlineFallback(request: Request, origin: string): Promise<Response> | undefined {
    if (typeof caches === 'undefined' || request.method !== 'GET' || request.headers.has('Authorization')
        || request.headers.has('Range') || request.headers.has('X-Frontbase-List') || request.headers.has('X-Project-Id')
        || request.headers.has('X-Frontbase-Offline') || request.cache === 'only-if-cached') return;
    const url = new URL(request.url);
    if (url.origin !== origin) return;
    const match = target(request, url);
    if (!match) return;
    // Only generated public database dependencies have immutable URLs. A
    // changed build requests a different directory. Never use this path for
    // entry scripts, manifests, data endpoints or installer requests.
    if (match.kind === 'bundle' && match.visitor && !url.search &&
        /^\/(?:frontbase-admin|admin)\/frontagent\/offline-db\/runtime-[a-f0-9]{32}\/(?:[\w.-]+\/)*[\w.-]+\.(?:js|wasm|data|tar\.gz)$/.test(url.pathname)) {
        return lookup(origin, match).catch(() => undefined).then(asset => {
            if (asset?.status === 200 && !asset.redirected &&
                !/\b(?:private|no-store)\b/i.test(asset.headers.get('cache-control') ?? '')) return asset;
            return fetch(request);
        });
    }
    return fetch(request).then(async response => {
        // Never turn an online error, redirect, or access change into stale content.
        if (match.kind === 'public') {
            try {
                const previous = await lookup(origin, match);
                if (previous && (response.type === 'opaqueredirect' || response.redirected
                    || [401, 403, 404, 410].includes(response.status)
                    || (response.ok && ['X-Frontbase-Published-Page', 'X-Site-Version', 'X-Site-Generation', 'X-Copy-Version', 'X-Translation-Version']
                        .some(key => previous.headers.get(key) !== response.headers.get(key))))) {
                    await (await caches.open(publicName)).delete(match.key);
                }
            } catch { /* Cache access must never break online navigation. */ }
        }
        return response;
    }, async error => {
        if (request.signal.aborted) throw error;
        const offline = await lookup(origin, match);
        if (!offline) throw error;
        return offline;
    });
}

export function attachServiceWorker(self: SWGlobal, _engine?: Hono, _manifest?: SiteManifest): void {
    self.addEventListener('install', () => { void self.skipWaiting(); });
    self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
    self.addEventListener('fetch', event => {
        const reply = offlineFallback(event.request, self.location.origin);
        if (reply) event.respondWith(reply);
    });
}
