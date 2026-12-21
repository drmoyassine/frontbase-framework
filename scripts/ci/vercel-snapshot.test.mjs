import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyVercelSnapshot } from './vercel-snapshot.mjs';

test('regenerating both working files cannot conceal a stale Git upload', t => {
    const root = mkdtempSync(join(tmpdir(), 'vercel snapshot '));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: root });
    const write = (dir, file, value) => {
        const folder = join(root, 'examples/cf-full', dir);
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, file), value);
    };
    const commit = () => git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
        'commit', '--quiet', '--no-gpg-sign', '-m', 'snapshot');
    git('init', '--quiet');
    write('api', 'cms.mjs', 'previous');
    git('add', '-f', 'examples/cf-full/api/cms.mjs');
    commit();
    write('api', 'cms.mjs', 'current');
    write('dist', 'vercel.mjs', 'current');
    git('add', '-u');
    assert.throws(() => verifyVercelSnapshot(root), /Stale Vercel snapshot/);
    commit();
    verifyVercelSnapshot(root);
    write('api', 'cms.mjs', 'current\n');
    assert.throws(() => verifyVercelSnapshot(root), /staging failed/);
});
