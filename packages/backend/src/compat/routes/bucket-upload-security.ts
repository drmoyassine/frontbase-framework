import type { Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import type { BucketUploadSecurity } from '../bucket-upload-security.js';
import type { AttachmentStorage } from '../inquiry-attachments.js';
import { consoleDataAdministrator } from '../published-live-access.js';
import { sameAppOrigin } from './app-users.js';

type Env = { Variables: ConsoleAuthVars };
const key = z.string().min(1).max(256).refine(value => !/[\u0000-\u001f]/.test(value));
const update = z.object({ scannerAccountId: key }).strict();
const path = '/api/storage/buckets/:bucket_id/upload-security';

export function registerBucketUploadSecurityRoutes(app: Hono<Env>, policy: BucketUploadSecurity, storage: AttachmentStorage) {
    async function privateBucket(c: Context<Env>) {
        const provider = key.safeParse(c.req.query('provider_id'));
        const bucket = key.safeParse(c.req.param('bucket_id'));
        if (!provider.success || !bucket.success) return null;
        const tenant = c.get('tenant');
        try {
            const client = await storage(tenant, provider.data, c.req.raw);
            if ((await client.getBucket?.(bucket.data))?.public !== false) return null;
            if (!(await client.listBuckets?.())?.some(row => row.id === bucket.data && row.public === false)) return null;
        } catch {
            return null;
        }
        return { tenant, provider: provider.data, bucket: bucket.data };
    }
    app.get(path, async c => {
        c.header('Cache-Control', 'no-store');
        if (!consoleDataAdministrator(c.get('principal'))) return c.json({ detail: 'Administrator access required.' }, 403);
        const target = await privateBucket(c);
        if (!target) return c.json({ detail: 'Choose an available private bucket.' }, 404);
        return c.json(await policy.status(target.tenant, target.provider, target.bucket));
    });
    app.put(path, bodyLimit({ maxSize: 4096 }), async c => {
        c.header('Cache-Control', 'no-store');
        if (!consoleDataAdministrator(c.get('principal')) || !sameAppOrigin(c.req.raw)) return c.json({ detail: 'Administrator access required.' }, 403);
        const target = await privateBucket(c);
        if (!target) return c.json({ detail: 'Choose an available private bucket.' }, 404);
        const input = update.safeParse(await c.req.json().catch(() => null));
        if (!input.success) return c.json({ detail: 'Choose a connected malware scanner.' }, 422);
        try {
            await policy.assign(target.tenant, target.provider, target.bucket, input.data.scannerAccountId);
            return c.json(await policy.status(target.tenant, target.provider, target.bucket));
        } catch {
            return c.json({ detail: 'The scanner could not clear a test file. Check the account in Connected Accounts and try again.' }, 422);
        }
    });
}
