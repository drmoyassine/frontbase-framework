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
        pause(minutes = 15) {
            if (!session || expiresAt !== undefined) return;
            if (!Number.isInteger(minutes) || minutes <= 0) return close();
            const keep = Math.min(minutes * 60_000, localSessionRetentionMs);
            expiresAt = Date.now() + keep;
            timer = setTimeout(close, keep);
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
