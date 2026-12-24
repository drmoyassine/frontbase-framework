import { fingerprint, verifyRestored } from './mutation-output.mjs';
import { buildPackage } from '../mutation-lib.mjs';
import { lookupMerge } from './verified-merge.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, readdirSync, lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32e6 });
const json = path => JSON.parse(readFileSync(path, 'utf8'));

// Jobs have independent checkouts. Scripts in a job always run serially:
// several change the same compiler/backend sources and dist trees.
const backend = names => names.split(' ').map(n => 'backend/' + n);
const publication = 'backend/site-publication-mutation';
export const groups = {
    memory: backend('agent-memory-mutation workspace-review-fields-mutation'),
    security: backend('mutation auth-form-primary-mutation external-request-mutation'),
    editing: backend('sdk-http-mutation site-configuration-mutation site-page-reference-mutation directory-preview-mutation directory-layout-mutation editorial-mutation editorial-approval-mutation'),
    publication: [publication+'#first', 'backend/landing-publication-mutation'],
    controls: backend('site-publication-seo-mutation site-publication-controls-mutation site-publication-chunks-mutation'),
    manifest: backend('site-publication-manifest-mutation site-publication-chunk-integration-mutation'),
    preflight: backend('page-changes-mutation template-preflight-mutation'),
    templates: [publication+'#second', ...backend('template-artifact-mutation translation-storage-mutation translation-generation-mutation translation-live-list-mutation translation-locale-d1-prefix-mutation')],
    runtime: [
        'admin-console/mutation',
        'translation/localization-mutation', 'translation/revisions-mutation', 'translation/jobs-mutation',
        'translation/postgrest-mutation', 'translation/accounting-mutation', 'translation/accounting-http-mutation',
        'edge-core/mutation', 'edge-core/directory-bindings-mutation', 'edge-core/public-form-draft-mutation',
        'edge-core/template-landing-mutation', 'edge-core/direction-mutation', 'edge-core/localization-mutation',
        'edge-core/patterns-mutation', 'edge-core/deployment-mutation',
        'compiler/mutation', 'edge-infra/mutation', 'edge-infra/d1-rest-count-mutation',
    ],
};

export function inventory() {
    const expected = [];
    // Mirror pnpm-workspace.yaml. Fail closed if its package globs change.
    const globs = readFileSync('pnpm-workspace.yaml','utf8').split(/\r?\n/)
        .map(line => line.trim()).filter(line => line && !line.startsWith('#'));
    assert.deepEqual(globs, ['packages:', '- packages/*', '- examples/*']);
    for (const dir of ['packages','examples']) {
        for (const pkg of readdirSync(dir)) {
            const path = dir + '/' + pkg + '/package.json';
            if (!existsSync(path)) continue;
            const scripts = json(path).scripts ?? {};
            assert.ok(!scripts['pretest:mutation'] && !scripts['posttest:mutation'], path);
            if (!Object.hasOwn(scripts, 'test:mutation')) continue;
            assert.equal(dir, 'packages', 'Update mutation runner for ' + path);
            for (const cmd of scripts['test:mutation'].split(/\s*&&\s*/)) {
                const match = /^node test\/([\w-]+)\.mjs$/.exec(cmd);
                assert.ok(match && existsSync(dir+'/'+pkg+'/test/'+match[1]+'.mjs'), 'Unsupported mutation command: '+cmd);
                expected.push(pkg+'/'+match[1]);
            }
        }
    }
    return expected;
}

export function verify(plan = groups, expected = inventory()) {
    const all = Object.values(plan).flat();
    assert.ok(all.length && Object.values(plan).every(batch => batch.length));
    assert.equal(new Set(all).size, all.length, 'Duplicate mutation assignment');
    for (const part of ['first','second']) assert.ok(all.includes(publication+'#'+part), 'Missing publication partition');
    const logical = all.filter(item => item !== publication+'#second')
        .map(item => item === publication+'#first' ? publication : item);
    assert.deepEqual(logical.sort(), [...expected].sort(), 'Mutation assignments must cover every workspace command');
    return logical.length;
}

// Deployment-dependent README content has additional gates below.
// Other docs include fixtures consumed by conformance and deployment tests.
export function prose(path) {
    return path === 'README.md' || path === 'docs/README.md' || /^docs\/(history|evidence|guides)\/(?:[\w.-]+\/)*[\w.-]+\.md$/.test(path)
        || /^docs\/evidence\/(dependency-staging-followup|npm-050-preview)\.json$/.test(path);
}

export function changed(base, head = 'HEAD') {
    if (!/^[a-f0-9]{40}$/.test(base ?? '') || /^0+$/.test(base)) return [];
    try {
        // PR checkout is GitHub's merge commit. Compare its tree to its base.
        return git('diff','--no-renames','--name-only','-z',base,head,'--').split('\0').filter(Boolean);
    } catch {
        // A multi-commit push can exceed checkout depth. Never skip on uncertainty.
        return [];
    }
}

export function docsOnly(paths) {
    return paths.length > 0 && paths.every(prose);
}

async function classify() {
    const base = process.env.DIFF_BASE;
    const paths = changed(base);
    const docs = process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' && docsOnly(paths) && paths.every(p => existsSync(p) && lstatSync(p).isFile());
    if (docs) {
        git('diff','--check',base,'HEAD','--');
        for (const p of paths) {
            if (p === 'README.md') {
                for (const script of ['test-deployment-buttons', 'test-native-build-metadata']) {
                    execFileSync(process.execPath, ['scripts/'+script+'.mjs'], {stdio:'inherit'});
                }
            }
            assert.ok(readFileSync(p,'utf8').trim(), 'Empty document: '+p);
            if (p.endsWith('.json')) assert.ok(json(p) instanceof Object);
        }
    }
    const count = verify();
    const reused = docs ? undefined : await lookupMerge(git, Object.keys(groups));
    const mode = docs ? 'docs' : reused ? 'verified' : 'full';
    const tree = git('rev-parse', 'HEAD^{tree}').trim();
    const shards = JSON.stringify(Object.keys(groups));
    const message = docs ? 'Validated '+paths.length+' documentation files.'
        : reused ? 'Identical merge verified in [PR run '+reused+'](https://github.com/'+process.env.GITHUB_REPOSITORY+'/actions/runs/'+reused+').'
        : 'Full verification. '+count+' mutation scripts in '+Object.keys(groups).length+' isolated jobs.';
    console.log(message);
    appendFileSync(process.env.GITHUB_OUTPUT, 'docs='+docs+'\nmode='+mode+'\ntree='+tree+'\nshards='+shards+'\n');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, message+'\n');
}

export function passed({plan, mode, build, checks, api, mutations}) {
    if (plan !== 'success' || !['docs','verified','full'].includes(mode)) return false;
    const required = mode === 'full' ? 'success' : 'skipped';
    return build === required && checks === required && api === required && mutations === required;
}

// On Linux the workspace install can set the executable bit on a linked CLI.
// Check tracked contents against HEAD and preserve the exact post-build modes.
function checkoutState() {
    const paths = ['HEAD', '--', 'packages', 'scripts'];
    assert.equal(git('-c', 'core.filemode=false', 'diff', '--name-only', ...paths), '',
        'Tracked package or script contents diverged from HEAD');
    return git('diff', '--summary', ...paths);
}

function run(group) {
    verify();
    assert.ok(Object.hasOwn(groups, group));
    const before = checkoutState();
    const outputs = process.env.FRONTBASE_CI_INCREMENTAL === '1'
        ? ['backend','compiler'].map(pkg => {
            const path = 'packages/'+pkg+'/dist';
            return {pkg, path, baseline:fingerprint(path)};
        }) : [];
    if (before) console.log('Post-build file modes:', before);
    for (const item of groups[group]) {
        const [name, part] = item.split('#');
        const [pkg, script] = name.split('/');
        const start = Date.now();
        console.log('::group::'+item);
        const result = spawnSync(process.execPath, ['test/'+script+'.mjs', ...(part ? [part] : [])], {cwd:'packages/'+pkg, stdio:'inherit'});
        console.log('::endgroup::');
        const seconds = ((Date.now()-start)/1000).toFixed(1);
        console.log('mutation timing', item, seconds, result.status);
        if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
            '- '+item+' — '+seconds+'s, exit '+result.status+'\n');
        if (result.error) throw result.error;
        assert.equal(result.status, 0, item+' failed');
    }
    assert.equal(checkoutState(), before, 'Mutation changed file modes');
    for (const {pkg,path,baseline} of outputs) {
        verifyRestored(path, baseline, () => {
            console.log('Checking canonical declarations for '+pkg);
            assert.ok(buildPackage('@frontbase/'+pkg, {incremental:false}), 'Canonical build failed');
        });
        console.log('Restored byte-identical build:', pkg);
    }
    assert.equal(checkoutState(), before, 'Final build changed file modes');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const [, , action, group] = process.argv;
    if (action === 'plan') await classify();
    else if (action === 'run') run(group);
    else if (action === 'finish') {
        const {PLAN:plan,MODE:mode,BUILD:build,CHECKS:checks,API:api,MUTATIONS:mutations}=process.env;
        console.log({plan,mode,build,checks,api,mutations});
        assert.ok(passed({plan,mode,build,checks,api,mutations}), 'Missing or unsuccessful required jobs');
    } else throw Error('Expected plan, run <group>, or finish');
}
