import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { blocked, blockedFixture, checkExpectations, expectsRefusal, matchesRefusal } from './community-refusals.mjs';

const rules = JSON.parse(readFileSync(new URL('./fixtures/community-refusals.json', import.meta.url)));
const labels = Object.keys(rules);

test('only the reviewed route, status and error detail match', () => {
    assert.equal(labels.length, 50);
    checkExpectations([...labels, blocked]);
    assert.throws(() => checkExpectations(labels));
    assert.throws(() => checkExpectations([...labels.slice(1), blocked]));
    for (const [label, [status, detail]] of Object.entries(rules)) {
        assert.ok(expectsRefusal(label));
        assert.ok(matchesRefusal(label, status, {detail}));
        for (const other of [200, 401, 403, 500, 503]) {
            assert.equal(matchesRefusal(label, other, {detail}), false);
        }
        assert.equal(matchesRefusal(label, status, {detail:'wrong error'}), false);
        assert.equal(matchesRefusal(label, status, null), false);
        assert.equal(matchesRefusal(label+'/extra', status, {detail}), false);
    }
});

test('invite validation checks the field and error without recording user input', () => {
    const label = 'POST /api/auth/accept-invite';
    const issue = {type:'missing', loc:['body','token'], msg:'Field required', input:{password:'example'}};
    assert.ok(matchesRefusal(label, 422, {detail:[issue]}));
    assert.equal(matchesRefusal(label, 422, {detail:[{...issue, loc:['body','email']}]}), false);
});

test('only the exact missing prerequisite before dispatch can block a fixture', () => {
    const error = new Error('fixture /api/storage/move-cross returned 400');
    assert.ok(blockedFixture(blocked, error, false));
    assert.equal(blockedFixture(blocked, error, true), false);
    assert.equal(blockedFixture(blocked, new Error('fixture /api/storage/move-cross returned 500'), false), false);
    assert.equal(blockedFixture('GET /api/storage/buckets', error, false), false);
    assert.equal(matchesRefusal(blocked, 400, {detail:'bad input'}), false);
});
