import { isVisitorPolicy, type VisitorPolicy } from '@frontbase/agent/control-plane';
import { resolvePublishedProfile } from './published-profile';
import { isBrowserModelId, type BrowserModel } from '@frontbase/agent/browser-models';

export type VisitorProfile = { policy?: VisitorPolicy; name: string; instructions: string; clock: boolean; views?: true; runtime: 'browser' | 'docker'; localMedia?: true; browserModel?: BrowserModel['id'] };

function isVisitorProfile(input: unknown): input is VisitorProfile {
    if (!input || typeof input !== 'object') return false;
    const profile = input as Partial<VisitorProfile>;
    return typeof profile.name === 'string' && typeof profile.instructions === 'string' &&
        (profile.localMedia === undefined || (profile.localMedia === true && profile.runtime === 'browser')) &&
        (profile.browserModel === undefined || isBrowserModelId(profile.browserModel)) &&
        (profile.policy === undefined || isVisitorPolicy(profile.policy)) &&
        (profile.views === undefined || profile.views === true) &&
        typeof profile.clock === 'boolean' && (profile.runtime === 'browser' || profile.runtime === 'docker');
}

export async function resolveVisitorProfile(endpoint: URL, device?: import('./offline/client').OfflineStore | null) {
    const key = 'frontagent:published-visitor:v1:' + endpoint.pathname + endpoint.search;
    const storedKey = 'published:' + endpoint.href;
    const durable = await device?.getLocal<unknown>(storedKey).catch(() => undefined);
    let saving: Promise<void> | undefined;
    try {
        return await resolvePublishedProfile(endpoint, {
            credentials: 'omit',
            validate: isVisitorProfile,
            cached: () => {
                if (isVisitorProfile(durable) && durable.runtime === 'browser') return durable;
                try {
                    const profile: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null');
                    return isVisitorProfile(profile) && profile.runtime === 'browser' ? profile : undefined;
                } catch { return undefined; }
            },
            store: profile => {
                try {
                    if (profile?.runtime === 'browser') sessionStorage.setItem(key, JSON.stringify(profile));
                    else sessionStorage.removeItem(key);
                } catch { /* Some embed contexts deny storage. The live profile still works. */ }
                if (device) saving = profile?.runtime === 'browser'
                    ? device.putLocal(storedKey, profile) : device.removeLocal(storedKey);
            },
        });
    } finally {
        await saving;
    }
}
