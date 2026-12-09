import { resolvePublishedProfile } from './published-profile';

export type VisitorProfile = { name: string; instructions: string; clock: boolean; runtime: 'browser' | 'docker' };

function isVisitorProfile(input: unknown): input is VisitorProfile {
    if (!input || typeof input !== 'object') return false;
    const profile = input as Partial<VisitorProfile>;
    return typeof profile.name === 'string' && typeof profile.instructions === 'string' &&
        typeof profile.clock === 'boolean' && (profile.runtime === 'browser' || profile.runtime === 'docker');
}

export async function resolveVisitorProfile(endpoint: URL) {
    const key = 'frontagent:published-visitor:v1:' + endpoint.pathname + endpoint.search;
    const { value, fromCache } = await resolvePublishedProfile(endpoint, {
        credentials: 'omit',
        validate: isVisitorProfile,
        cached: () => {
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
        },
    });
    return { value, fromCache };
}
