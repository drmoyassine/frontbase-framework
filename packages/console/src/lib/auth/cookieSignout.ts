// An HttpOnly cookie change does not notify the other open dashboards. Carry the
// real account ID only, and fence any older /me response for that account.
const eventKey = 'frontbase:cookie-signout';
const lastSignout = new Map<string, number>();
let revision = 0;

export const cookieSessionRevision = () => revision;
export const didCookieSignoutSince = (id: string, started: number) => (lastSignout.get(id) ?? 0) > started;

function record(id: string) {
    lastSignout.set(id, ++revision);
}

function openChannel() {
    try { return new window.BroadcastChannel(eventKey); }
    catch { return undefined; }
}

export function publishCookieSignout(id: string) {
    record(id);
    try {
        window.localStorage.setItem(eventKey, id);
        window.localStorage.removeItem(eventKey);
    } catch {
        // Full or disabled storage can still permit a same-origin notification.
        const channel = openChannel();
        try { channel?.postMessage(id); }
        finally { channel?.close(); }
    }
}

export function subscribeCookieSignouts(current: () => string | undefined, clear: () => void) {
    function receive(id: unknown) {
        if (typeof id !== 'string' || !id) return;
        record(id);
        if (id === current()) clear();
    }
    function storage(event: StorageEvent) {
        if (event.key === eventKey && event.storageArea === window.localStorage) receive(event.newValue);
    }
    const channel = openChannel();
    if (channel) channel.onmessage = event => receive(event.data);
    window.addEventListener('storage', storage);
    return () => {
        channel?.close();
        window.removeEventListener('storage', storage);
    };
}
