import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createCompatApp, migrateUp } from '@frontbase/backend';
import { sqliteRunner } from '@frontbase/edge-infra';

const bundle = new URL('./.garage-storage-' + randomUUID() + '.mjs', import.meta.url);
try {
    await build({ entryPoints: [fileURLToPath(new URL('../src/garage-storage.ts', import.meta.url))],
        outfile: fileURLToPath(bundle), bundle: true, platform: 'node', format: 'esm', packages: 'external' });
    const { createGarageStorage } = await import(bundle);
    const db = sqliteRunner(':memory:');
    await migrateUp(db);
    const objects = new Map();
    const origin = 'https://frontbase.test';
    const garage = createGarageStorage(db, 'fixture-key', 'fixture-secret', async (input, init) => {
        const url = new URL(input);
        assert.equal(url.origin, 'http://s3-garage:3900');
        assert.equal(init.redirect, 'error');
        const headers = new Headers(init.headers);
        assert.ok(headers.has('authorization') || url.searchParams.has('X-Amz-Signature'));
        const key = decodeURIComponent(url.pathname.slice('/frontbase/'.length));
        if (url.searchParams.get('list-type') === '2') {
            const prefix = url.searchParams.get('prefix');
            const records = [...objects.keys()].filter(name => name.startsWith(prefix));
            return new Response('<ListBucketResult><IsTruncated>false</IsTruncated>' +
                records.map(name => '<Contents><Key>' + name + '</Key><Size>4</Size></Contents>').join('') + '</ListBucketResult>');
        }
        if (init.method === 'PUT') {
            objects.set(key, { bytes: init.body, type: headers.get('content-type') });
            return new Response(null, { status: 200 });
        }
        if (init.method === 'DELETE') {
            objects.delete(key);
            return new Response(null, { status: 204 });
        }
        const found = objects.get(key);
        return found ? new Response(found.bytes, { headers: { 'Content-Type': found.type } }) : new Response(null, { status: 404 });
    });
    const app = await createCompatApp({
        makeRunner: async () => db, sessionSecret: 'trusted-garage-storage-fixture-012345',
        storageProviderFor: garage.providerFor,
        resolvePrincipal: async req => {
            const role = req.headers.get('test-role');
            return { user: role && { id: role, role }, tenant: req.headers.get('test-tenant') ?? '_root' };
        },
    });
    const provider = garage.providerFor('_root');
    const providerParam = '?provider_id=' + garage.providerFor.deploymentBinding.id;
    const buckets = '/api/storage/buckets';
    async function api(path, method = 'GET', data, role = 'owner') {
        return app.fetch(new Request(origin + path + providerParam, {
            method, headers: { 'Content-Type': 'application/json', 'test-role': role },
            body: data === undefined ? undefined : JSON.stringify(data),
        }));
    }
    const guest = (path, init) => garage.access(new Request(new URL(path, origin), init));
    const put = (bucket, key, contentType = 'text/plain') => provider.put({ bucket, key, bytes: new TextEncoder().encode('test'), contentType });

    const defaults = await (await api(buckets)).json();
    assert.deepEqual(defaults.buckets.map(bucket => [bucket.name, bucket.public, bucket.deployment_managed]),
        [['files', false, true], ['public', true, true]]);
    const discovery = await app.fetch(new Request(origin + '/api/storage/providers/', { headers: { 'test-role': 'master_admin' } }));
    assert.equal(discovery.status, 200, await discovery.clone().text());
    assert.equal((await discovery.json()).find(item => item.id === garage.providerFor.deploymentBinding.id).supports_bucket_management, true);
    assert.equal((await api(buckets, 'POST', { name: 'custom', public: false }, 'viewer')).status, 403);
    const created = await api(buckets, 'POST', { name: 'custom', public: false, file_size_limit: 4, allowed_mime_types: ['text/plain'] }, 'master_admin');
    assert.equal(created.status, 200, await created.clone().text());
    assert.equal((await api(buckets, 'POST', { name: 'custom', public: false })).status, 409);
    assert.equal((await api(buckets + '/files', 'DELETE')).status, 409);
    assert.equal((await api(buckets + '/custom', 'PUT', { public: true }, 'viewer')).status, 403);

    await put('files', 'legacy.txt');
    const signed = await provider.signedUrl('files', 'legacy.txt');
    assert.match(signed, /^\/api\/storage\/objects\/signed\//);
    assert.equal(await (await guest(signed)).text(), 'test');
    assert.equal((await guest(signed.split('?')[0])).status, 404);
    assert.equal(await (await guest(signed.replace('/api/storage/objects/signed', '/_frontbase/garage'))).text(), 'test');
    await put('public', 'picture.jpg', 'image/jpeg');
    const publicUrl = await provider.publicUrl('public', 'picture.jpg');
    const image = await guest(publicUrl);
    assert.equal(await image.text(), 'test');
    assert.equal(image.headers.has('content-disposition'), false);
    await put('public', 'active.html', 'text/html');
    const html = await guest(await provider.publicUrl('public', 'active.html'));
    assert.equal(html.headers.get('content-disposition'), 'attachment');
    assert.match(html.headers.get('content-security-policy'), /sandbox/);
    assert.equal((await guest(publicUrl.replace('ZG9ja2VyLXB1YmxpYw', 'ZG9ja2Vy'))).status, 404);
    assert.equal((await guest(publicUrl, { method: 'PUT', body: 'no' })).status, 404);

    await put('custom', 'notes.txt');
    assert.match(await provider.publicUrl('custom', 'notes.txt'), /\/signed\//);
    assert.equal((await api(buckets + '/custom', 'PUT', { public: true })).status, 409);
    const disclosed = await api(buckets + '/custom', 'PUT', { public: true, confirm_public: true, file_size_limit: 4, allowed_mime_types: ['text/plain'] });
    assert.equal(disclosed.status, 200, await disclosed.clone().text());
    const customUrl = await provider.publicUrl('custom', 'notes.txt');
    assert.equal(await (await guest(customUrl)).text(), 'test');
    const otherTenantUrl = customUrl.replace('/X3Jvb3Q/', '/b3RoZXI/');
    assert.equal((await guest(otherTenantUrl)).status, 404);
    const signedUpload = await provider.signedUploadUrl('custom', 'late.txt', 'text/plain');
    assert.equal((await guest(signedUpload, { method: 'PUT', body: '12345' })).status, 413);
    assert.equal((await api(buckets + '/custom', 'DELETE')).status, 409);
    assert.equal((await api(buckets + '/custom', 'PUT', { public: false })).status, 200);
    assert.equal((await guest(customUrl)).status, 404);
    await provider.delete('custom', 'notes.txt');
    assert.equal((await api(buckets + '/custom', 'DELETE')).status, 200);
    assert.equal((await guest(signedUpload, { method: 'PUT', body: 'data' })).status, 404);
    await provider.createBucket({ name: 'custom', isPublic: true });
    await put('custom', 'notes.txt');
    assert.equal((await guest(customUrl)).status, 404);
    assert.equal((await guest(signedUpload, { method: 'PUT', body: 'data' })).status, 404);
    console.log('PASS Garage defaults, administrator CRUD, signed compatibility, public delivery, visibility revocation, and bucket generation isolation');
} finally {
    await unlink(bundle).catch(() => {});
}
