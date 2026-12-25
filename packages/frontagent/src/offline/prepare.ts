/** Install only build-manifest assets and explicit anonymous public pages.
 * Private data belongs to the user's isolated store, never Cache Storage. */
type Surface = 'workspace' | 'visitor' | 'records';
type Options = { surface: Surface; assets: string[] };

function adminBase() {
    const base = location.pathname.match(/^\/(?:admin|frontbase-admin)\//)?.[0];
    // Public routes can opt in via the same-origin FrontAgent SDK.
    return base ?? '/frontbase-admin/';
}

async function activate() {
    if (!isSecureContext || !('serviceWorker' in navigator) || !('caches' in window))
        throw Error('Offline access needs a secure site and browser storage.');
    if (!navigator.onLine) {
        const active = (await navigator.serviceWorker.getRegistration('/'))?.active;
        if (active?.state === 'activated') return;
        // Loopback and LAN servers can be reachable without an internet connection.
        // On first use, let registration test the actual origin.
    }
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    const worker = registration.installing ?? registration.waiting ?? registration.active;
    if (!worker) throw Error('Offline worker unavailable.');
    if (worker.state === 'activated') return;
    await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => finish(false), 30000);
        function finish(ok: boolean) {
            clearTimeout(timeout);
            worker!.removeEventListener('statechange', change);
            if (ok) resolve();
            else reject(Error('Offline worker activation failed.'));
        }
        function change() {
            if (worker!.state === 'activated') finish(true);
            if (worker!.state === 'redundant') finish(false);
        }
        worker!.addEventListener('statechange', change);
        change();
    });
}

async function readPublic(path: string, snapshot?: Cache): Promise<Response> {
    // Bound stalled bodies as well as headers. A timeout does not revoke
    // the last complete snapshot. The workspace retries with backoff.
    const res = await fetch(path, {
        signal: AbortSignal.timeout(90000),
        credentials: 'omit', redirect: 'manual', mode: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { 'X-Frontbase-Offline': snapshot ? 'snapshot-v1' : 'asset-v1' },
    });
    if (res.status !== 200 || res.redirected || /\b(?:private|no-store)\b/i.test(res.headers.get('cache-control') || '')) {
        await res.body?.cancel();
        // Explicit denials (including redirects and private 200 responses) revoke
        // an old snapshot. Preserve working copies on temporary server failures.
        if (snapshot && (res.ok || res.type === 'opaqueredirect' || [401,403,404,410].includes(res.status)))
            await snapshot.delete(path);
        throw Error('This resource cannot be saved offline.');
    }
    return res;
}

const fileType = /\.(?:js|mjs|wasm|css|data|tar\.gz|json|png|ico|svg|webp|avif|jpe?g|gif|woff2?|ttf|otf)$/i;
function assetPath(raw: unknown, base: string): string {
    if (typeof raw !== 'string' || !raw || raw.includes('\\')) throw Error('Invalid offline asset.');
    const url = new URL(raw, location.origin + base);
    const path = url.pathname;
    if (url.origin !== location.origin || url.username || url.password || url.search || url.hash
        || !path.startsWith(base) || !/^\/[\w./-]+$/.test(path)
        || !(fileType.test(path) || path === adminBase() + 'device-inference.html' || path === adminBase() + 'frontagent/visitor.html' || path === adminBase() + 'frontagent/records.html'))
        throw Error('Unknown file in offline asset list.');
    return path;
}

async function buildFiles(base: string) {
    const res = await readPublic(base + 'offline-assets.json');
    const manifest: unknown = await res.json();
    if (!manifest || typeof manifest !== 'object' || !('assets' in manifest)
        || !('version' in manifest) || typeof manifest.version !== 'string' || !/^[\w.-]{1,128}$/.test(manifest.version)
        || !Array.isArray(manifest.assets) || !manifest.assets.length || manifest.assets.length > 2048)
        throw Error('Invalid offline build manifest.');
    return { version: manifest.version, assets: manifest.assets.map(item => assetPath(item, base)) };
}

async function readAsset(path: string) {
    const res = await readPublic(path);
    const html = res.headers.get('content-type')?.includes('text/html');
    const shell = path.endsWith('/') || path.endsWith('.html');
    if (!!html !== shell) { await res.body?.cancel(); throw Error('An offline asset is unavailable.'); }
    return res;
}

// Chromium can fail to pipe a large WASM response directly into Cache Storage
// even with ample quota. Retry once with a fresh public response and a bounded
// copy. Never buffer model weights, retry quota failures or reuse a partial body.
async function stage(cache: Cache, path: string) {
    const res = await readAsset(path);
    try {
        await cache.put(path, res);
    } catch (error) {
        if (!(error instanceof DOMException && error.name === 'NetworkError') || !path.endsWith('.wasm')) throw error;
        const retry = await readAsset(path);
        const length = Number(retry.headers.get('content-length'));
        if (!retry.body || retry.headers.get('content-encoding') || !Number.isSafeInteger(length)
            || length <= 0 || length > 16 * 1024 * 1024) {
            await retry.body?.cancel();
            throw error;
        }
        const reader = retry.body.getReader();
        const bytes = new Uint8Array(length);
        let offset = 0;
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                if (offset + value.length > length) {
                    await reader.cancel();
                    throw error;
                }
                bytes.set(value, offset);
                offset += value.length;
            }
        } finally { reader.releaseLock(); }
        if (offset !== length) throw error;
        await cache.put(path, new Response(bytes, {headers: retry.headers}));
    }
}

const pending = new Map<string, { promise: Promise<void>; refresh: boolean; extras: string[] }>();

/** Explicit refresh still rebuilds the bundle, even on the same release. */
export function prepareOfflineShell(options: Options): Promise<void> {
    return requestShell(options, true);
}

/** Automatic preparation reuses a completed installation of both manifests.
 * Never download the visitor runtime or WASM database just to read a page. */
export function ensureOfflineShell(options: Options): Promise<void> {
    return requestShell(options, false);
}

async function requestShell(options: Options, refresh: boolean): Promise<void> {
    const base = adminBase();
    const pointer = base + '.offline-' + options.surface;
    const extras = options.assets.map(path => assetPath(path, options.surface === 'workspace' ? base : base + 'frontagent/'));
    const active = pending.get(pointer);
    if (active) {
        if ((!refresh || active.refresh) && extras.every(path => active.extras.includes(path))) return active.promise;
        await active.promise.catch(() => undefined);
        return requestShell(options, refresh);
    }
    const install = () => installShell(options.surface, base, pointer, extras, refresh);
    // Serialize the cache pointer swap across tabs and separately bundled SDKs.
    const task = navigator.locks?.request('frontbase-shell:' + pointer, install) ?? install();
    const promise = task.then(() => undefined).finally(() => pending.delete(pointer));
    pending.set(pointer, { promise, refresh, extras });
    return promise;
}

async function installShell(surface: Surface, base: string, pointer: string, extras: string[], refresh: boolean) {
    const visitor = base + 'frontagent/';
    await activate();
    const index = await caches.open('frontbase-offline-index-v1');
    const marker = await index.match(pointer);
    const previous = await marker?.text();
    const installed = previous && previous.startsWith('frontbase-offline-v1-' + surface + '-') &&
        /^frontbase-offline-v1-(workspace|visitor|records)-[a-f0-9-]{36}$/.test(previous) ? previous : undefined;
    const files = new Set([...extras, visitor + (surface === 'records' ? 'records.html' : 'visitor.html')]);
    if (surface === 'workspace') files.add(base);
    let existing: Set<string> | undefined;
    if (!refresh && installed && await caches.has(installed)) {
        const keys = await (await caches.open(installed)).keys();
        if (keys.length && keys.length === Number(marker?.headers.get('X-Frontbase-File-Count'))) {
            existing = new Set(keys.map(key => key.url));
        }
    }
    const complete = () => existing && [...files].every(path => existing!.has(location.origin + path));
    if (!navigator.onLine && complete()) return;
    let agent: Awaited<ReturnType<typeof buildFiles>>;
    let workspace: typeof agent | undefined;
    try {
        agent = await buildFiles(visitor);
        workspace = surface === 'workspace' ? await buildFiles(base) : undefined;
    } catch (error) {
        // A LAN can remain connected while the origin is unreachable.
        if ((error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')) && complete()) return;
        throw error;
    }
    const version = JSON.stringify([agent.version, workspace?.version]);
    for (const path of agent.assets) if(surface!=='records'||path.startsWith(visitor+'offline-db/'))files.add(path);
    for (const path of workspace?.assets ?? []) files.add(path);
    if (complete() && version === marker?.headers.get('X-Frontbase-Build')) return;
    // Never discard a working installation due to a partial download or quota error.
    const name = 'frontbase-offline-v1-' + surface + '-' + crypto.randomUUID();
    const cache = await caches.open(name);
    try {
        const remaining = [...files];
        async function download() {
            let path;
            try {
                while ((path = remaining.pop())) await stage(cache, path);
            } catch (error) {
                remaining.length = 0;
                throw error;
            }
        }
        const results = await Promise.allSettled([download(), download()]);
        for (const result of results) if (result.status === 'rejected') throw result.reason;
        await index.put(pointer, new Response(name, { headers: {
            'X-Frontbase-Build': version, 'X-Frontbase-File-Count': String(files.size),
        } }));
        if (installed) await caches.delete(installed).catch(() => false);
    } catch (e) {
        await caches.delete(name).catch(() => false);
        throw e;
    }
}

function publicPath(raw: string, base: string): string | undefined {
    if (!raw || raw.includes('\\') || raw.startsWith('//')) return;
    const url = new URL(raw, base);
    if (url.origin !== location.origin || url.username || url.password || url.search || url.hash ||
        url.pathname.startsWith('//') || /%2f|%5c|%00/i.test(url.pathname) ||
        /^\/(?:api|admin|frontbase-admin|frontbase-setup|setup|builder|console|static|_frontbase|\.well-known|sw\.js)(?:\/|$)/i.test(url.pathname)) return;
    return url.pathname;
}

/** Offers page-only installation through /frontbase-admin/frontagent/visitor.html#page=/my-page
 * or from the embedded visitor agent. Site authors may nominate additional public
 * links with data-frontbase-offline. All pages require independent server approval. */
export async function preparePublicPage(raw: string, includeLinked = true): Promise<number> {
    const first = publicPath(raw, location.origin + '/');
    if (!first) throw Error('Choose a same-site public page without query parameters.');
    return savePublicPages(first, includeLinked);
}

/** Normal navigation only. Never install a shell, follow links or read
 * authenticated HTML for this background task. Unsupported devices skip it. */
export async function prepareVisitedPage(): Promise<number> {
    if (typeof window === 'undefined' || !globalThis.isSecureContext || window.top !== window ||
        !navigator.onLine || !navigator.serviceWorker || !window.caches || location.search || location.hash ||
        !document.head.querySelector('meta[name="frontbase-offline"][content="public-v1"]') ||
        document.querySelector('meta[name="frontbase-offline"][content="off"]')) return 0;
    try {
        if (localStorage.getItem('fb.offline.v1.public.disabled') === '1') return 0;
    } catch { return 0; }
    const path = publicPath(location.pathname, location.origin + '/');
    return path ? savePublicPages(path, false) : 0;
}

async function savePublicPages(first: string, includeLinks: boolean) {
    await activate();
    const storage = await caches.open('frontbase-offline-public-v1');
    const pages = new Set([first]);
    const assets = new Set<string>();
    let saved = 0;
    for (const path of pages) {
        const response = await readPublic(path, storage);
        if (response.headers.get('X-Frontbase-Offline') !== 'public-v1'
            || response.headers.get('X-Frontbase-Published-Page') !== 'public'
            || !response.headers.get('content-type')?.includes('text/html')) {
            await response.body?.cancel();
            await storage.delete(path);
            throw Error('Only explicitly public pages can be saved offline.');
        }
        const html = await response.text();
        // Use an inert template. Never read the signed-in DOM, its form values or its scripts.
        const snippet = document.createElement('template');
        snippet.innerHTML = html;
        const content = snippet.content;
        if (content.querySelector('input[type="password"],input[autocomplete="one-time-code"],input[type="hidden"][value],meta[name="frontbase-offline"][content="off"]')) {
            await storage.delete(path);
            throw Error('This page contains a private form or disables offline access.');
        }
        if (includeLinks && path === first) {
            for (const link of content.querySelectorAll('a[data-frontbase-offline][href]')) {
                const linked = publicPath(link.getAttribute('href')!, location.origin + path);
                if (linked && pages.size < 32) pages.add(linked);
            }
        }
        for (const node of content.querySelectorAll('script[src],img[src],link[href]')) {
            const input = node.getAttribute('src') ?? node.getAttribute('href');
            if (!input) continue;
            const url = new URL(input, location.origin + path);
            if (url.origin !== location.origin || url.username || url.password || url.hash) continue;
            const key = url.pathname + url.search;
            if (!/^\/static\/(?:react\/hydrate\.js(?:\?v=[\w.-]+)?|assets\/[\w.-]+)$/.test(key) || assets.has(key)) continue;
            if (assets.size >= 128) throw Error('Too many static files for offline storage.');
            await stage(storage, key);
            assets.add(key);
        }
        const marked = html.replace(/<script src="\/api\/frontend-edit\/script\.js" defer><\/script>/g, '')
            .replace(/<body([^>]*)>/i, '$&<aside role="status">Offline copy. Some actions require a connection.</aside>');
        const headers = new Headers(response.headers);
        for (const key of ['content-encoding','content-length','etag']) headers.delete(key);
        headers.set('X-Frontbase-Offline-Saved', new Date().toISOString());
        await storage.put(path, new Response(marked, { headers }));
        saved++;
    }
    return saved;
}
