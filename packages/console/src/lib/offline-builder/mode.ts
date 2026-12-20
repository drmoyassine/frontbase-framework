// This flag selects the local UI only. It must never be used as authorization.
let active = false;
export const offlineBuilderActive = () => active;
export const setOfflineBuilderActive = (value: boolean) => { active = value; };

// A storage notification can invalidate a cold unlock, never grant access.
export function offlineAuthChanged(event: Pick<StorageEvent, 'key' | 'oldValue' | 'newValue'>) {
    if (event.key !== 'frontbase-auth') return false;
    try {
        const previous = JSON.parse(event.oldValue ?? 'null')?.state;
        const next = JSON.parse(event.newValue ?? 'null')?.state;
        return !previous || !next || !!next.isImpersonating ||
            previous.isAuthenticated !== next.isAuthenticated || mustLockWorkspace(next, previous);
    } catch { return true; }
}

type Identity = { isAuthenticated:boolean; isImpersonating:boolean; user?:{id:string;tenant_slug?:string;role?:string}|null };
export function mustLockWorkspace(next:Identity, previous:Identity) {
    return previous.isAuthenticated && (!next.isAuthenticated || next.user?.id !== previous.user?.id ||
        next.user?.tenant_slug !== previous.user?.tenant_slug || next.user?.role !== previous.user?.role ||
        next.isImpersonating !== previous.isImpersonating);
}
