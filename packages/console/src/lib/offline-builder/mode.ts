// This flag selects the local UI only. It must never be used as authorization.
let active = false;
export const offlineBuilderActive = () => active;
export const setOfflineBuilderActive = (value: boolean) => { active = value; };

type Identity = { isAuthenticated:boolean; isImpersonating:boolean; user?:{id:string;tenant_slug?:string;role?:string}|null };
export function mustLockWorkspace(next:Identity, previous:Identity) {
    return previous.isAuthenticated && (!next.isAuthenticated || next.user?.id !== previous.user?.id ||
        next.user?.tenant_slug !== previous.user?.tenant_slug || next.user?.role !== previous.user?.role ||
        next.isImpersonating !== previous.isImpersonating);
}
