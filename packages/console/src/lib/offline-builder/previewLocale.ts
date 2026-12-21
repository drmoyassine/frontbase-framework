import { localeSchema } from '@frontbase/edge-core/localization';
import { currentWorkspaceOffline } from '../../../../frontagent/src/offline/client';
import { preparedFor, type DraftIdentity } from './drafts';
import { offlineBuilderActive } from './mode';

// Device-only hints. All route identifiers live inside the encrypted value,
// never in device keys, layout JSON, the shared revision or a sync request.
type Hint = { route: string; locale: string };
const key = (id: string) => 'builder:preview-locales:v1:' + id;

export async function rememberPreviewLocale(id: string, route: string, locale: string, actor: DraftIdentity) {
    const store = currentWorkspaceOffline();
    if (!store || !preparedFor(store, actor) || !navigator.locks || route.length > 4096) return;
    await navigator.locks.request('frontbase-preview-' + store.scope, async () => {
        if (store !== currentWorkspaceOffline() || !preparedFor(store, actor)) return;
        const hints = await store.getLocal<Hint[]>(key(id)) ?? [];
        if (hints[0]?.route === route && hints[0].locale === locale) return;
        await store.putLocal(key(id), [{route, locale}, ...hints.filter(h => h.route !== route).slice(0, 15)]);
    });
}

export async function restoredPreviewLocale(id: string, route: string) {
    const store = currentWorkspaceOffline();
    if (!store || !offlineBuilderActive()) return;
    const hints = await store.getLocal<Hint[]>(key(id));
    if (store !== currentWorkspaceOffline() || !offlineBuilderActive()) return;
    return localeSchema.safeParse(hints?.find(h => h.route === route)?.locale).data;
}
