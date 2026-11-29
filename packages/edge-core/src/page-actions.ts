export function updateLocalTabs(name: string, value: unknown): void {
    for (const group of document.querySelectorAll<HTMLElement>('[data-fb-tab-state]')) {
        if (group.dataset.fbTabState !== name) continue;
        const panels = [...group.querySelectorAll<HTMLElement>('[data-fb-tab-key]')].filter(p => p.closest('[data-fb-tab-state]') === group);
        if (!panels.some(p => p.dataset.fbTabKey === value)) continue;
        for (const panel of panels) panel.hidden = panel.dataset.fbTabKey !== value;
        for (const tab of group.querySelectorAll<HTMLElement>('[role=tab]')) {
            if (tab.closest('[data-fb-tab-state]') !== group) continue;
            const selected = tab.dataset.actionSetVarValue === value;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
        }
    }
}

export function scrollAfterAction(button: Element): void {
    const anchor = button.getAttribute('data-action-scroll-after');
    if (!anchor) return;
    const destination = document.getElementById(anchor.replace(/^#/, ''));
    destination?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus({preventScroll:true});
    destination?.scrollIntoView({block:'start'});
}

/** Shared by the static compiler and the hydrated public site. */
export function startPageActions(): void {
    if (typeof document === 'undefined') return;
    const doc = document as Document & { __fbPageActions?: boolean };
    if (doc.__fbPageActions) return;
    doc.__fbPageActions = true;
    doc.addEventListener('click', event => {
        const trigger = event.target instanceof window.Element && event.target.closest('[data-fb-expand-embed]');
        if (!trigger) return;
        const dialog = trigger.nextElementSibling;
        if (!(dialog instanceof HTMLDialogElement)) return;
        const template = dialog.querySelector('template');
        if (template && !dialog.querySelector('iframe')) dialog.append(template.content.cloneNode(true));
        dialog.showModal();
    });
    doc.addEventListener('keydown', event => {
        const tab = event.target instanceof window.Element && event.target.closest<HTMLElement>('[role=tab]');
        if (!tab || !tab.closest('[data-fb-tab-state]')) return;
        const list = tab.closest('[role=tablist]');
        if (!list) return;
        const tabs = [...list.querySelectorAll<HTMLButtonElement>('button[role=tab]:enabled')];
        const at = tabs.findIndex(t => t === tab);
        const dir = getComputedStyle(list).direction === 'rtl' ? -1 : 1;
        const delta = event.key === 'ArrowRight' ? dir : event.key === 'ArrowLeft' ? -dir : 0;
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length-1 : delta ? (at+delta+tabs.length)%tabs.length : -1;
        if (index < 0 || !tabs[index]) return;
        event.preventDefault(); tabs[index]!.focus(); tabs[index]!.click();
    });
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
