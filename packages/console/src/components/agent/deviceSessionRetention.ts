import type { DeviceSession } from './deviceRuntimeSessions';

export const localSessionRetentionMs = 15 * 60 * 1000;

export function createDeviceSessionRetention() {
    let session: Promise<DeviceSession> | undefined;
    let expiresAt: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function clearDeadline() {
        clearTimeout(timer);
        timer = undefined;
        expiresAt = undefined;
    }

    function close() {
        clearDeadline();
        const retained = session;
        session = undefined;
        void retained?.then(value => value.close()).catch(() => {});
    }

    function resume() {
        // A suspended tab can resume before its overdue timeout runs.
        if (expiresAt !== undefined && Date.now() >= expiresAt) close();
        else clearDeadline();
    }

    return {
        pause() {
            if (!session || expiresAt !== undefined) return;
            expiresAt = Date.now() + localSessionRetentionMs;
            timer = setTimeout(close, localSessionRetentionMs);
        },
        resume,
        get(create: () => Promise<DeviceSession>) {
            resume();
            if (session) return session;
            const pending = create();
            session = pending;
            void pending.catch(() => {
                if (session === pending) close();
            });
            return pending;
        },
        close,
    };
}
