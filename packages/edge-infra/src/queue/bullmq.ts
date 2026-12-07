/**
 * BullMQ driver — Node-only TCP Redis queue (the worker bundle stubs 'bullmq';
 * the dynamic import throws there and the resolver downgrades with a warning).
 *
 * The long-running consumer (`start`) loops the job back to the engine's own
 * receive endpoint over HTTP, so redelivery auth and idempotency live in ONE
 * code path regardless of provider — BullMQ and QStash deliveries hit the
 * same route with the same verification. The handler given here is that
 * loop-back POST (wired by the Node host), not the execution logic itself.
 *
 * RULE 1: server-only. Operator-env trust class: the Redis endpoint is
 * deployment infrastructure, not tenant input.
 */
export interface BullmqDriver {
    /** Enqueue one job; false on any transport failure (never throws). */
    publish(job: unknown): Promise<boolean>;
    /** Start the long-running consumer (idempotent — one worker per driver). */
    start(handler: (job: unknown) => Promise<void>): Promise<void>;
    /** Stop the worker and the queue connection (best-effort). */
    close(): Promise<void>;
}

export interface BullmqDriverOpts {
    redisUrl: string;
    queueName?: string;
}

/** Build a driver. Dynamic-imports 'bullmq' — throws where it is absent
 *  (Cloudflare), which the resolver catches and downgrades. */
export async function bullmqDriver(opts: BullmqDriverOpts): Promise<BullmqDriver> {
    const mq = await import('bullmq');
    const name = opts.queueName ?? 'frontbase';
    const url = new URL(opts.redisUrl);
    if (!['redis:', 'rediss:'].includes(url.protocol)) throw new Error('invalid_bullmq_redis_url');
    const db = Number(url.pathname.slice(1) || '0');
    if (!Number.isSafeInteger(db) || db < 0) throw new Error('invalid_bullmq_redis_db');
    const connection = {
        host: url.hostname.replace(/^\[|\]$/g, ''),
        port: Number(url.port || 6379),
        username: decodeURIComponent(url.username) || undefined,
        password: decodeURIComponent(url.password) || undefined,
        db,
        ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    };
    const queue = new mq.Queue(name, { connection });
    queue.on('error', () => console.warn('[frontbase] BullMQ queue connection error'));
    let worker: { close(): Promise<void> } | null = null;
    return {
        async publish(job) {
            try {
                await queue.add('job', job, {
                    attempts: 3, backoff: { type: 'exponential', delay: 1000 },
                    removeOnComplete: 100, removeOnFail: 100,
                });
                return true;
            } catch {
                return false;
            }
        },
        async start(handler) {
            if (worker) return;
            const w = new mq.Worker(name, async (job: { data: unknown }) => {
                await handler(job.data);
            }, { connection });
            w.on('error', () => console.warn('[frontbase] BullMQ worker connection error'));
            worker = w;
        },
        async close() {
            try { await worker?.close(); } catch { /* best-effort */ }
            try { await queue.close(); } catch { /* best-effort */ }
        },
    };
}
