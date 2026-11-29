/** Shared by the static compiler and the hydrated public site. */
export function startPageActions(): void {
    if (typeof document === 'undefined') return;
    const doc = document as Document & { __fbPageActions?: boolean };
    if (doc.__fbPageActions) return;
    doc.__fbPageActions = true;
    const key = () => 'frontbase:bookmark:' + window.location.pathname;
    const arabic = () => doc.documentElement.lang.split('-')[0] === 'ar';
    function sync() {
        const buttons = doc.querySelectorAll<HTMLButtonElement>('[data-fb-page-action="bookmark"]');
        if (!buttons.length) return;
        try {
            const pressed = localStorage.getItem(key()) !== null;
            buttons.forEach(button => {
                button.setAttribute('aria-pressed', String(pressed));
                button.querySelector('svg')?.setAttribute('fill', pressed ? 'currentColor' : 'none');
            });
        } catch { /* Storage can be unavailable in private browsing. */ }
    }
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', sync, { once: true });
    else sync();
    window.addEventListener('pageshow', sync);
    window.addEventListener('storage', event => { if (!event.key || event.key === key()) sync(); });
    window.addEventListener('frontbase:blocks-inserted', sync);
    doc.addEventListener('click', async event => {
        const button = event.target instanceof window.Element && event.target.closest<HTMLButtonElement>('button[data-fb-page-action]');
        if (!button || event.defaultPrevented) return;
        if (button.dataset.fbPageAction === 'bookmark') {
            try {
                if (localStorage.getItem(key()) === null) localStorage.setItem(key(), doc.title);
                else localStorage.removeItem(key());
                sync();
            } catch { window.alert(arabic() ? 'تعذّر حفظ الإشارة المرجعية في هذا المتصفح.' : 'This browser could not save the bookmark.'); }
            return;
        }
        const url = window.location.origin + window.location.pathname;
        if (window.navigator.share) {
            try { await window.navigator.share({ title: doc.title, url }); return; }
            catch (error) { if (error instanceof Error && error.name === 'AbortError') return; }
        }
        try {
            await window.navigator.clipboard.writeText(url);
            window.alert(arabic() ? 'تم نسخ رابط الصفحة.' : 'Page link copied.');
        } catch { window.prompt(arabic() ? 'انسخ رابط الصفحة' : 'Copy this page link', url); }
    });
}
