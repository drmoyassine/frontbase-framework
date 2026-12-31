// The public zone is separate from the console's cookie and tenant zone.
// Bundle the same grammar and reserved names used by /api/auth/signup.
import { slugValid } from '../../packages/backend/src/tenancy/host.ts';

const blocked = /^\/(?:admin|api|console|builder|frontbase-admin|frontbase-setup|setup|health|__.*)(?:\/|$)/i;
const missing = () => new Response('Not found', {status: 404, headers:{'cache-control':'no-store'}});
const unavailable = () => new Response('Site temporarily unavailable', {status:503, headers:{'cache-control':'no-store'}});
const signup = 'https://app.frontbase.dev/admin/signup';

function publicPath(url) {
    let path;
    try { path = decodeURIComponent(url.pathname); } catch { return false; }
    return !blocked.test(path) && !/[\\%\x00-\x1f\x7f]/.test(path)
        && !path.includes('//') && path.split('/').length === url.pathname.split('/').length;
}

export function publishedRequest(request) {
    const url = new URL(request.url);
    if (url.protocol !== 'https:' || url.port || !['GET','HEAD'].includes(request.method)) return;
    const slug = /^([^.]+)\.frontbase\.app$/.exec(url.hostname)?.[1];
    if (!slug || !slugValid(slug) || !publicPath(url)) return;

    // A service binding does not synthesize Host for a constructed Request.
    // The bound renderer uses Host to select and authorize the active tenant.
    // This URL is used only with the binding, never with a network fetch.
    url.hostname = slug + '.frontbase.dev';
    url.search = '';
    url.hash = '';
    return new Request(url, {
        // The renderer annotates published GETs only. Drop the body for HEAD below.
        method: 'GET', redirect: 'manual',
        headers: {host: url.hostname, accept: request.headers.get('accept') ?? '*/*'},
    });
}

export async function serve(request, origin, Rewriter = globalThis.HTMLRewriter) {
    const url = new URL(request.url);
    if (url.protocol !== 'https:' || url.port || !['GET','HEAD'].includes(request.method)) return missing();
    if (url.hostname === 'frontbase.app' || url.hostname === 'www.frontbase.app') {
        if (!['/', '/signup', '/signup/'].includes(url.pathname)) return missing();
        return new Response(null, {status:302, headers:{location:signup,'cache-control':'no-store'}});
    }
    const clean = publishedRequest(request);
    if (!clean) return missing();
    try {
        const result = await origin.fetch(clean);
        if (result.status === 404) return missing();
        if (result.status >= 500) return unavailable();
        // The generic engine can fall back to a bundled demo after unpublish.
        // Only the renderer can attest that an HTML response is a public page.
        const html = /^(?:text\/html|application\/xhtml\+xml)\b/i.test(result.headers.get('content-type') ?? '');
        if (result.ok && html && result.headers.get('x-frontbase-published-page') !== 'public') return missing();
        const headers = new Headers(result.headers);
        headers.delete('set-cookie');
        headers.set('cache-control','private, no-store');
        headers.set('x-content-type-options','nosniff');
        headers.set('origin-agent-cluster','?1');
        if (headers.has('location')) {
            const target = new URL(headers.get('location'), clean.url);
            if (target.origin !== new URL(clean.url).origin || target.username || target.password || !publicPath(target)) return missing();
            target.hostname = url.hostname;
            headers.set('location', target.href);
        }
        if (html) {
            headers.delete('content-length');
            headers.delete('etag');
        }
        const response = new Response(request.method === 'HEAD' ? null : result.body, {status:result.status,headers});
        if (!html || !result.ok || request.method === 'HEAD') return response;
        // Only the console can edit. Do not open API access on visitor hosts.
        return new Rewriter()
            .on('script[src="/api/frontend-edit/script.js"]', {element(el) { el.remove(); }})
            .on('a[href="/frontbase-admin"]', {element(el) {
                el.setAttribute('href','https://app.frontbase.dev/admin');
            }})
            .transform(response);
    } catch {
        return unavailable();
    }
}

export default {fetch: (request, env) => serve(request, env.PUBLISHED)};
