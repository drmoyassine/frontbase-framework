import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createCmsEngine } from '../dist/worker.mjs';

const db = sqliteRunner(':memory:');
try {
    const host = await createCmsEngine({
        runner: db,
        sessionSecret: 'synthetic-host-form-secret',
        formSecurity: { turnstile: { siteKey: 'synthetic-host-site-key', secret: 'synthetic-provider-secret' } },
    });
    const response = await host.request('https://forms.example/api/public/inquiries/protection');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await response.json(), { siteKey: 'synthetic-host-site-key' });
} finally {
    await db.close();
}
console.log('PASS full-host form protection wiring and public key-only response');
