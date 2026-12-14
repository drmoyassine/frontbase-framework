import assert from 'node:assert/strict';
import { sqliteRunner } from '@frontbase/edge-infra';
import { createCmsEngine } from '../dist/worker.mjs';

const origin = 'https://workspace.example';
const path = '/api/provider-oauth/google-ads';
for (const enabled of [false, true]) {
    const db = sqliteRunner(':memory:');
    try {
        const host = await createCmsEngine({
            runner: db, sessionSecret: 'synthetic-google-ads-host-secret', publicOrigin: origin,
            providerOAuthEnv: enabled ? {
                FRONTBASE_GOOGLE_ADS_OAUTH_CLIENT_ID: 'host-example-client',
                FRONTBASE_GOOGLE_ADS_OAUTH_CLIENT_SECRET: 'host-example-secret',
            } : {},
        });
        const callback = await host.request(origin + path + '/callback?code=synthetic-code&state=synthetic-state');
        if (!enabled) {
            assert.ok(!callback.ok, 'unconfigured callback must be unavailable');
            continue;
        }
        assert.equal(callback.status, 200);
        assert.equal(callback.headers.get('referrer-policy'), 'no-referrer');
        assert.equal(callback.headers.get('cache-control'), 'no-store');
        const html = await callback.text();
        assert.match(html, /provider-oauth\/callback.js/);
        assert.doesNotMatch(html, /host-example|synthetic-code|synthetic-state/);
        const js = await host.request(origin + '/api/provider-oauth/callback.js');
        assert.equal(js.status, 200);
        assert.match(await js.text(), /history.replaceState/);
        const availability = await host.request(origin + path + '/available');
        assert.deepEqual(await availability.json(), { available: false });
        const response = await host.request(origin + path + '/start', {
            method: 'POST', headers: { origin, 'content-type': 'application/json' },
            body: JSON.stringify({ id: crypto.randomUUID() }),
        });
        assert.equal(response.status, 403);
        assert.doesNotMatch(await response.text(), /host-example/);
    } finally {
        await db.close();
    }
}
console.log('PASS Google Ads host wiring, callback privacy and anonymous refusal');
