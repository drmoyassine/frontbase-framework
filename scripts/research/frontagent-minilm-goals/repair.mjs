// Post-score correction, in a separate directory. Never overwrite the primary lock or tune again.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { format } from './data.mjs';

const inLab = name => new URL(name, import.meta.url);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const lock = JSON.parse(readFileSync(inLab('frozen.json')));
const replacements = {};
for (const name of ['trial', 'donor']) {
    const read = key => {
        const raw = readFileSync(inLab(key + '.json'));
        assert.equal(sha(raw), lock.hashes[key]);
        return JSON.parse(raw);
    };
    const input = read(name);
    const keys = read(name + '-keys');
    let changed = 0;
    const data = keys.map(({ id, text, value, key, source }, i) => {
        if (Math.floor(i * 100 / keys.length) === 85) {
            const [, each, removed] = text.match(/\d+/g).map(Number);
            assert(removed < each && key === 'unknown' && source === '');
            assert(text.endsWith('How many containers are now empty?'));
            text = text.replace('How many containers are now empty?', 'How many people packed the containers?');
            changed++;
        }
        return [id, text, value, key, source];
    });
    assert.equal(changed, name === 'trial' ? 4 : 1);
    const revised = format(data);
    const blind = revised.map(({ q, source, labels }) => ({ q, source, labels }));
    for (const [i, r] of revised.entries()) {
        assert.deepEqual(r.labels, input[i].labels);
        assert.equal(r.source, input[i].source);
        assert.equal(r.key, keys[i].key);
        if (Math.floor(i * 100 / keys.length) !== 85) {
            assert.deepEqual(r, keys[i]);
            assert.deepEqual(blind[i], input[i]);
        }
    }
    replacements[name] = JSON.stringify(blind);
    replacements[name + '-keys'] = JSON.stringify(revised);
}
mkdirSync(inLab('corrected/'));
mkdirSync(inLab('corrected/cache/'));
for (const [name, data] of Object.entries(replacements)) {
    lock.hashes[name] = sha(data);
    writeFileSync(inLab('corrected/' + name + '.json'), data);
}
writeFileSync(inLab('corrected/frozen.json'), JSON.stringify(lock, null, 2) + '\n');
for (const name of ['development-stock.csv', 'development-edited.csv', 'edits.csv',
    'cache/dev-stock.npy', 'cache/dev-amplify.npy', 'cache/dev-suppress.npy']) {
    copyFileSync(inLab(name), inLab('corrected/' + name));
}
console.log('Preserved original bank and model settings. Revised hashes', lock.hashes);
