import { cachedOfflineResource } from '@frontbase/edge-core/browser/service-worker';

// The normal submit handler remains the sole owner of the signed workflow.
// The visitor SDK is same-origin and loaded only after an explicit draft action.
const sdkURL = '/frontbase-admin/frontagent/frontagent.js';
type Draft = {
    inbox(form:HTMLFormElement,action:'inbox'|'receipt'|'next'):Promise<'ready'|'missing'|'pending'|'synced'|'conflict'>;
    save(form: HTMLFormElement): Promise<void>;
    restore(form: HTMLFormElement): Promise<boolean>;
    clear(): Promise<void>;
    sync(): Promise<void>;
    pending(): Promise<boolean>;
    conflicts(): Promise<{op:string}[]>;
    resolve(id:string, choice:'keep-local'|'keep-server'): Promise<void>;
};

// Saving private data succeeds independently of public offline eligibility.
async function canReopen(formId: string, profile: string, fields: string[]) {
    try {
        if (location.search || location.hash || window !== window.top ||
            (await navigator.serviceWorker.getRegistration('/'))?.active?.state !== 'activated') return false;
        const snapshot = await cachedOfflineResource(new URL(location.href), 'navigate');
        if (!snapshot) return false;
        const template = document.createElement('template');
        template.innerHTML = await snapshot.text();
        const editor = template.content.querySelector('form[data-offline-inquiry]');
        const saved = editor?.querySelector<HTMLElement>('fieldset[data-draft-profile]');
        const script = template.content.querySelector('script[type="module"][src]')?.getAttribute('src');
        if (editor?.getAttribute('id') !== formId || saved?.dataset.draftProfile !== profile ||
            saved.dataset.draftFields !== fields.join(',') || !script?.startsWith('/static/react/hydrate.js?')) return false;
        return !!(await cachedOfflineResource(new URL(script, location.origin), 'cors')) &&
            !!(await cachedOfflineResource(new URL(sdkURL, location.origin), 'cors'));
    } catch { return false; }
}

export function initializeFormDraft(form: HTMLFormElement) {
    const box = form.querySelector<HTMLFieldSetElement>('fieldset[data-draft-profile]');
    // A form control named "id" can shadow form.id in the browser.
    const formId = Element.prototype.getAttribute.call(form, 'id');
    const profile = box?.dataset.draftProfile;
    const names = box?.dataset.draftFields?.split(',');
    if (!box || !formId || !profile || !names?.length || !crypto.subtle) return;
    const say = (en:string, ar:string) => box.lang === 'ar' ? ar : en;
    const status = box.querySelector<HTMLElement>('[data-draft-status]')!;
    const conflict = box.querySelector<HTMLElement>('[data-draft-conflict]')!;
    const page = location.pathname;
    const session = 'fb.offline.v1.visitorSession';
    let identity: string|null;
    try { identity = localStorage.getItem(session); } catch { return; }
    const current = () => {
        if (!form.isConnected || location.pathname !== page || identity !== localStorage.getItem(session))
            throw Error('Page or identity changed');
    };
    let pending = false;
    let conflictId: string | undefined;
    const refresh = async (draft:Draft) => {
        const [row] = await draft.conflicts();
        conflictId = row?.op;
        conflict.hidden = !row;
        if (row) status.textContent = say('Another device changed this draft. Choose the copy to keep.', 'تغيّرت المسودة على جهاز آخر. اختر نسخة للاحتفاظ بها.');
        return !!row;
    };
    box.hidden = false;
    box.addEventListener('click', async event => {
        const action = (event.target as Element).closest<HTMLButtonElement>('button[data-draft-action]')?.dataset.draftAction;
        if (!action || pending) return;
        if (action === 'clear' && !window.confirm(say('Delete the saved draft from this device and synced copies?', 'حذف المسودة من هذا الجهاز والنسخ المتزامنة؟'))) return;
        if (action === 'inbox' && !HTMLFormElement.prototype.reportValidity.call(form)) return;
        if (action === 'next' && !window.confirm(say('Start a separate copy? Your previous inbox copy will remain saved.', 'بدء نسخة جديدة مع الاحتفاظ بالنسخة السابقة؟'))) return;
        pending = true;
        box.disabled = true;
        status.textContent = say('Opening draft…','جارٍ فتح المسودة…');
        let guidance = '';
        try {
            current();
            const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([page,formId])));
            const key = 'inquiry-' + Array.from(new Uint8Array(hash), n=>n.toString(16).padStart(2,'0')).join('');
            const sdk = await import(/* @vite-ignore */ sdkURL);
            current();
            const draft:Draft = await sdk.openOfflineForm(profile,key,names);
            current();
            if (action === 'inbox' || action === 'receipt' || action === 'next') {
                let result = await draft.inbox(form,action);
                current();
                if (result === 'pending' && navigator.onLine) {
                    try { await draft.sync(); } catch { /* Keep the pending receipt visible. */ }
                    current();
                    result = await draft.inbox(form,'receipt');
                    current();
                }
                status.textContent = {
                    missing:say('No inbox receipt on this device.', 'لا يوجد إيصال على هذا الجهاز.'),
                    pending:say('Saved on this device. Sync pending. Check receipt when connected.', 'حُفظ على الجهاز. تحقق من المزامنة عند الاتصال.'),
                    synced:say('Synced to your personal inbox. Choose Start another copy to save different answers.', 'تمت المزامنة مع صندوقك الخاص. لنسخة مختلفة اختر بدء نسخة جديدة.'),
                    ready:say('Ready for a new copy. Review your answers before saving.', 'يمكنك حفظ نسخة جديدة. راجع إجاباتك أولاً.'),
                    conflict:say('Receipt conflict. Check your synced copy before continuing.', 'يوجد تعارض. تحقق من النسخة المتزامنة.'),
                }[result];
                return;
            }
            if (action === 'keep-local' || action === 'keep-server') {
                if (!conflictId) return;
                await draft.resolve(conflictId,action);
                conflict.hidden = true;
                status.textContent = say('Choice saved. Restore to load the selected draft.', 'تم حفظ الاختيار. استعد المسودة لعرضها.');
            } else {
                if (action === 'restore' && navigator.onLine) await draft.sync().catch(()=>{});
                if (await refresh(draft)) return;
                current();
                if (action === 'restore') {
                    if (names.some(name=>{
                        const field = form.elements.namedItem(name);
                        return field && 'value' in field && field.value;
                    }) && !window.confirm(say('Replace the selected fields with the saved draft?', 'استبدال الحقول المحددة بالمسودة المحفوظة؟'))) {
                        status.textContent = say('Fields unchanged.','لم تتغير الحقول.');
                        return;
                    }
                    status.textContent = await draft.restore(form)
                        ? say('Draft restored. Review before submitting.', 'تمت استعادة المسودة. راجعها قبل الإرسال.')
                        : say('No draft on this device.', 'لا توجد مسودة على هذا الجهاز.');
                    return;
                }
                if (action === 'save') {
                    await draft.save(form);
                    guidance = await canReopen(formId, profile, names)
                        ? say(' Reopen this page offline and choose Restore draft.', ' أعد فتح الصفحة دون اتصال واختر استعادة المسودة.')
                        : say(' Keep this tab open to edit offline.', ' أبقِ علامة التبويب مفتوحة للتعديل دون اتصال.');
                    current();
                } else if (action === 'clear') await draft.clear();
                else return;
                status.textContent = action === 'save'
                    ? say('Saved on this device. Sync pending.', 'حُفظت على الجهاز. المزامنة معلقة.') + guidance
                    : say('Deleted on this device. Sync pending.', 'حُذفت على الجهاز. المزامنة معلقة.');
            }
            if (!navigator.onLine) return;
            try { await draft.sync(); } catch { return; }
            if (await refresh(draft)) return;
            if (await draft.pending()) return;
            current();
            if (!action.startsWith('keep-')) status.textContent = action === 'save'
                ? say('Draft saved and synced.', 'حُفظت المسودة وتمت مزامنتها.') + guidance
                : say('Draft deleted and synced.', 'حُذفت المسودة وتمت المزامنة.');
        } catch {
            if (action==='inbox'||action==='receipt'||action==='next') {
                status.textContent=say('Could not confirm the copy. Check receipt before retrying. For different answers, start another copy after sync.', 'تعذّر تأكيد النسخة. تحقق من الإيصال قبل المحاولة مجدداً.');
                return;
            }
            status.textContent = say('Draft unavailable. Check your connection, profile and device saving settings. Your inquiry was not submitted.', 'المسودة غير متاحة. تحقق من الاتصال وإعدادات الحفظ. لم يُرسل الطلب.');
        } finally {
            pending = false;
            box.disabled = false;
        }
    });
}
