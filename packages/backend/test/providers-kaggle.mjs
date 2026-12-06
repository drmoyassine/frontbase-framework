import assert from 'node:assert/strict';
import { initStrategies, testProvider } from '../dist/compat/routes/edge-providers/strategies/index.js';

const token = 'test-only-kaggle-token';
let count = 0;
let active = true;
initStrategies(async (input, init) => {
    const request = new Request(input, init);
    count++;
    assert.equal(request.url, 'https://www.kaggle.com/api/v1/oauth2/introspect');
    assert.equal(request.method, 'POST');
    assert.equal(request.redirect, 'manual');
    assert.deepEqual(await request.json(), { token });
    return Response.json({ active, username: 'private-account' });
});
assert.equal((await testProvider('kaggle', {})).success, false);
assert.equal(count, 0);
for (active of [true, false]) {
    const result = await testProvider('kaggle', { api_token: token, base_url: 'http://127.0.0.1' });
    assert.equal(result.success, active);
    assert.doesNotMatch(JSON.stringify(result), /private-account|test-only-kaggle-token/);
}
assert.equal(count, 2);
console.log('Kaggle credential verification passed');
