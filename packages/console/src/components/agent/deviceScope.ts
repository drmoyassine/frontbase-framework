// Runtime clients register when they are first imported. Signing out or switching
// workspace therefore revokes their handles synchronously without importing inference.
const listeners = new Set<(scope: string) => void>();

export function onDeviceScopeRevoked(listener: (scope: string) => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function revokeDeviceScope(scope: string) {
    for (const listener of listeners) listener(scope);
}
