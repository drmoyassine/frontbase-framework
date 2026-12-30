import { initializeFormDraft } from './form-drafts';

interface Turnstile {
    render(container: HTMLElement, options: Record<string, unknown>): string;
    remove(id: string): void;
}

let config: Promise<string | null> | undefined;
let loader: Promise<Turnstile> | undefined;
const turnstile = () => (window as Window & { turnstile?: Turnstile }).turnstile;

function loadTurnstile(): Promise<Turnstile> {
    if (!loader) {
        loader = new Promise<Turnstile>((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
            script.async = true;
            script.onload = () => {
                const api = turnstile();
                if (api) resolve(api);
                else reject(Error('turnstile_unavailable'));
            };
            script.onerror = () => reject(Error('turnstile_unavailable'));
            document.head.append(script);
            AbortSignal.timeout(12_000).addEventListener('abort', () => reject(Error('turnstile_unavailable')), { once: true });
        }).catch(error => {
            loader = undefined;
            throw error;
        });
    }
    return loader;
}

export async function formChallenge(form: HTMLFormElement): Promise<string | null> {
    config ??= fetch('/api/public/inquiries/protection', { cache: 'no-store', signal: AbortSignal.timeout(6000) }).then(async response => {
        if (!response.ok) throw Error('turnstile_unavailable');
        const { siteKey } = await response.json();
        if (siteKey !== null && (typeof siteKey !== 'string' || !siteKey)) throw Error('turnstile_unavailable');
        return siteKey;
    }).catch(error => {
        config = undefined;
        throw error;
    });
    const sitekey = await config;
    if (!sitekey) return null;

    const api = await loadTurnstile();
    const container = document.createElement('div');
    const arabic = document.documentElement.lang.startsWith('ar');
    form.querySelector('[data-form-submit]')!.before(container);
    let widget: string | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
        return await new Promise<string>((resolve, reject) => {
            const failed = () => reject(Error('turnstile_challenge_failed'));
            timeout = setTimeout(failed, 150_000);
            widget = api.render(container, {
                sitekey, action: 'frontbase_form', language: arabic ? 'ar' : 'en', size: 'flexible',
                appearance: 'interaction-only', 'response-field': false, retry: 'never',
                callback: resolve, 'error-callback': failed, 'expired-callback': failed, 'timeout-callback': failed,
            });
        });
    } finally {
        clearTimeout(timeout);
        if (widget !== undefined) api.remove(widget);
        container.remove();
    }
}

export async function submitForm(form: HTMLFormElement, token: string | null): Promise<Response> {
    const data = new FormData(form);
    if (token) data.set('cf-turnstile-response', token);
    const body = form.enctype === 'multipart/form-data' ? data : new URLSearchParams(Array.from(data, ([key, value]) => [key, String(value)]));
    const response=await fetch(form.action, { method: 'POST', body, headers: { Accept: 'text/plain' } });
    // Count only confirmed same-origin receipts. Never read form fields for analytics.
    if(response.ok && !response.redirected && response.url===location.origin+'/api/public/inquiries'){
        const outcome=response.headers.get('X-Frontbase-Outcome');
        if(outcome)window.dispatchEvent(new CustomEvent('frontbase:receipt:v1',{detail:outcome}));
    }
    return response;
}

export function showFormSubmitError(status: HTMLElement, error: unknown) {
    const arabic = document.documentElement.lang.startsWith('ar');
    const verification = error instanceof Error && error.message.startsWith('turnstile_');
    status.textContent = verification
        ? (arabic ? 'تعذّر إكمال التحقق الأمني. حاول مرة أخرى.' : 'The security check could not finish. Try again.')
        : (arabic ? 'تعذر تأكيد الإرسال. حاول مرة أخرى.' : 'Submission could not be confirmed. Try again.');
}

export function initializeSimpleFormProtection(root: ParentNode) {
    for (const form of root.querySelectorAll<HTMLFormElement>('form.fb-form-shell:not(:has([data-form-step]))')) {
        if (form.dataset.formProtectionReady) continue;
        form.dataset.formProtectionReady = 'true';
        if (form.hasAttribute('data-offline-inquiry')) {
            form.addEventListener('submit', event => event.preventDefault());
            initializeFormDraft(form);
            continue;
        }
        initializeFormDraft(form);
        const status = form.querySelector<HTMLElement>('[data-form-status]')!;
        const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (submit.disabled) return;
            submit.disabled = true;
            status.textContent = '';
            let recorded = false;
            try {
                const token = await formChallenge(form);
                if (!token) {
                    HTMLFormElement.prototype.submit.call(form);
                    return;
                }
                const response = await submitForm(form, token);
                status.textContent = await response.text();
                recorded = response.ok;
                if (recorded) {
                    for (const section of form.querySelectorAll<HTMLElement>('.fb-form-grid,[data-form-submit],[data-draft-profile]')) section.hidden = true;
                    status.tabIndex = -1;
                    status.focus();
                }
            } catch (error) {
                showFormSubmitError(status, error);
            } finally {
                submit.disabled = recorded;
            }
        });
    }
}
