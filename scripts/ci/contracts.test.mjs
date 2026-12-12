import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fingerprint, verifyRestored } from './mutation-output.mjs';
import { publicationCases } from '../../packages/backend/test/site-publication-cases.mjs';
import { changed, docsOnly, groups, inventory, passed, verify } from './contracts.mjs';

test('every workspace mutation is scheduled once', () => {
    const expected = inventory();
    assert.equal(verify(), expected.length);
    assert.throws(() => verify({...groups, duplicate: [expected[0]]}));
    assert.throws(() => verify(groups, [...expected, 'backend/future']));
    assert.throws(() => verify({...groups, runtime: []}));
});

test('publication partitions cover every unique case exactly once', () => {
    const all = publicationCases();
    const split = ['first','second'].map(publicationCases);
    assert.ok(split.every(part => part.length > 0));
    assert.deepEqual(split.flat(), all);
    assert.equal(new Set(all.map(([label]) => label)).size, all.length);
    assert.ok(all.length >= 30);
    assert.throws(() => publicationCases('third'));
    assert.throws(() => verify({...groups, templates: groups.templates.slice(1)}));
    assert.throws(() => verify({...groups, extra: ['backend/site-publication-mutation']}));
});

test('uncertain diffs, mixed changes and active fixtures require full checks', () => {
    const doc = 'docs/history/PUBLIC-RELEASE-AUDIT.md';
    assert.ok(docsOnly([doc, 'docs/evidence/npm-050-preview.json']));
    for (const base of [undefined, '', '0'.repeat(40), 'HEAD~1', '--stat']) {
        assert.equal(docsOnly(changed(base)), false);
    }
    assert.ok(docsOnly(['README.md','docs/README.md','docs/guides/console-and-deploy.md']));
    for (const file of ['pnpm-lock.yaml', 'packages/frontbase/README.md', 'docs/guides/test.json', 'docs/reports/contract-fixture.json',
        'packages/backend/test/fixtures/community-refusals.json', 'golden-corpus/manifest.json',
        'docs/evidence/unknown.json', 'docs/evidence/release-050-baseline.json', 'packages/backend/test/a.mjs',
        '.github/workflows/contracts.yml', 'docs/history/file.md\nx']) {
        assert.equal(docsOnly([doc, file]), false);
    }
});

test('only intentional skips can pass the aggregate check', () => {
    const results = ['success','failure','skipped','cancelled'];
    for (const plan of results) for (const mode of ['docs','verified','full','invalid','']) {
        for (const build of results) for (const checks of results) for (const api of results) for (const mutations of results) {
            const valid = plan === 'success' && (
                (['docs','verified'].includes(mode) && build === 'skipped' && checks === 'skipped' && api === 'skipped' && mutations === 'skipped') ||
                (mode === 'full' && build === 'success' && checks === 'success' && api === 'success' && mutations === 'success'));
            assert.equal(passed({plan,mode,build,checks,api,mutations}),valid);
        }
    }
});

test('never mask changed runtime bytes and require exact restored declarations', t => {
    const dir = mkdtempSync(join(tmpdir(),'contracts-dist-'));
    t.after(() => rmSync(dir, {recursive:true,force:true}));
    const js = join(dir,'build.js'), types = join(dir,'build.d.ts');
    writeFileSync(js,'clean');
    writeFileSync(types,'original');
    const baseline = fingerprint(dir);
    writeFileSync(js,'changed');
    assert.throws(()=>verifyRestored(dir, baseline, ()=>writeFileSync(js,'clean')), /runtime output/);
    assert.equal(readFileSync(js,'utf8'),'changed');
    writeFileSync(js,'clean');
    writeFileSync(types,'reordered');
    assert.throws(()=>verifyRestored(dir, baseline, ()=>{}), /different build/);
    verifyRestored(dir, baseline, ()=>writeFileSync(types,'original'));
    verifyRestored(dir, baseline, ()=>assert.fail('unnecessary rebuild'));
});

test('real Git diffs handle a docs edit, a rename, deletion, invalid receipts and a missing parent', async t => {
    const cwd = mkdtempSync(join(tmpdir(), 'contracts-'));
    t.after(() => rmSync(cwd, {recursive:true, force:true}));
    const git = (...args) => execFileSync('git', args, {cwd,encoding:'utf8'}).trim();
    const commit = () => {
        git('add','-A');
        git('-c','user.name=ci','-c','user.email=ci@example.test','-c','commit.gpgsign=false','commit','-qm','fixture');
        return git('rev-parse','HEAD');
    };
    const route = base => {
        const output = join(cwd,'.git','outputs');
        writeFileSync(output, '');
        const result = spawnSync(process.execPath, [resolve('scripts/ci/contracts.mjs'), 'plan'], {
            cwd, encoding:'utf8', env: {...process.env, GITHUB_EVENT_NAME:'pull_request', GH_TOKEN:'', DIFF_BASE:base, GITHUB_OUTPUT:output,
                GITHUB_STEP_SUMMARY: join(cwd,'.git','summary')},
        });
        if (result.status !== 0) return 'error';
        return readFileSync(output,'utf8').split('\n')[0];
    };
    git('init','-q');
    for (const dir of ['docs/evidence', 'examples']) mkdirSync(join(cwd,dir), {recursive:true});
    writeFileSync(join(cwd,'pnpm-workspace.yaml'),readFileSync('pnpm-workspace.yaml'));
    for (const item of inventory()) {
        const [pkg,name] = item.split('/');
        const dir = join(cwd,'packages',pkg);
        mkdirSync(join(dir,'test'), {recursive:true});
        writeFileSync(join(dir,'package.json'), readFileSync('packages/'+pkg+'/package.json'));
        writeFileSync(join(dir,'test',name+'.mjs'), '');
    }
    writeFileSync(join(cwd,'source.js'), 'test\n');
    const initial = commit();
    writeFileSync(join(cwd,'docs/evidence/record.md'), 'text\n');
    const doc = commit();
    assert.equal(route(initial), 'docs=true');
    assert.equal(route(doc), 'docs=false');
    assert.equal(route('a'.repeat(40)), 'docs=false');
    mkdirSync(join(cwd,'docs/guides'), {recursive:true});
    writeFileSync(join(cwd,'docs/guides/use.md'), 'notes\n');
    commit();
    assert.equal(route(doc), 'docs=true');
    git('mv','source.js','docs/evidence/moved.md');
    const moved = commit();
    assert.equal(route(doc), 'docs=false');
    git('rm','docs/evidence/moved.md');
    const deleted = commit();
    assert.equal(route(moved), 'docs=false');
    writeFileSync(join(cwd,'docs/evidence/npm-050-preview.json'), '{');
    commit();
    assert.equal(route(deleted), 'error');

    await t.test('accept installed CLI permissions and reject unrestored mutations', () => {
        const cli = join(cwd, 'packages/backend/cli.mjs');
        writeFileSync(cli, 'export default 0;\n', {mode:0o644});
        writeFileSync(join(cwd, 'packages/backend/test/site-publication-mutation.mjs'), [
            "import { chmodSync, writeFileSync } from 'node:fs';",
            "if (process.env.LEAK === 'mode') chmodSync('cli.mjs', 0o644);",
            "if (process.env.LEAK === 'edit') writeFileSync('cli.mjs', 'modified');",
        ].join('\n'));
        commit();
        const run = leak => spawnSync(process.execPath, [resolve('scripts/ci/contracts.mjs'), 'run', 'publication'], {
            cwd, encoding:'utf8', env:{ ...process.env, LEAK:leak, GITHUB_STEP_SUMMARY:'' },
        });
        if (process.platform !== 'win32') chmodSync(cli, 0o755);
        assert.equal(run('').status, 0);
        if (process.platform !== 'win32') assert.match(run('mode').stderr, /Mutation changed file modes/);
        assert.match(run('edit').stderr, /contents diverged from HEAD/);
    });
});
