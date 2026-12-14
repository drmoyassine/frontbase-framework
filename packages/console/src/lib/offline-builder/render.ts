// Use the installed renderer directly even when a client-side route change leaves
// a parent-scope service worker in control. No layout is sent to a remote host.
export async function renderOfflineDraft(body: unknown, signal: AbortSignal): Promise<string> {
    const scope = new URL(import.meta.env.BASE_URL + 'builder/', location.origin);
    const registration = await navigator.serviceWorker.getRegistration(scope.href);
    const worker = registration?.active;
    if (!worker || registration.scope !== scope.href ||
        worker.scriptURL !== new URL('../builder-sw.js', scope).href) throw Error('Install the offline renderer.');
    signal.throwIfAborted();
    const {port1, port2} = new MessageChannel();
    return new Promise<string>((resolve, reject) => {
        const cancel = () => { done(); reject(signal.reason ?? Error('Renderer timed out.')); };
        const timeout = setTimeout(cancel, 10000);
        function done() {
            clearTimeout(timeout);
            signal.removeEventListener('abort', cancel);
            port1.close();
        }
        signal.addEventListener('abort', cancel, {once:true});
        port1.onmessage = event => {
            done();
            if (typeof event.data?.html === 'string') resolve(event.data.html);
            else reject(Error('Draft render failed.'));
        };
        try { worker.postMessage({ kind:'frontbase:render-draft', body }, [port2]); }
        catch (error) { done(); reject(error); }
    });
}
