// Only a same-repository PR, a two-parent merge and a successful full run
// for its precise base, head and checked-out tree may replace a second run.
const sha = value => /^[0-9a-f]{40}$/.test(value ?? '');
const workflow = '.github/workflows/contracts.yml';

export async function verifiedMerge({repository, event, ref, commit, before, tree, parents, shards, get, now = Date.now()}) {
    if (event !== 'push' || ref !== 'refs/heads/main' || !repository ||
        ![commit, before, tree].every(sha) || parents.length !== 2 ||
        parents[0] !== before || !sha(parents[1])) return;
    const head = parents[1];
    const pulls = await get('/commits/' + commit + '/pulls');
    const pr = pulls.find(p => p.merged_at && p.merge_commit_sha === commit &&
        p.base?.repo?.full_name === repository && p.head?.repo?.full_name === repository &&
        p.base.ref === 'main' && p.base.sha === before && p.head.sha === head);
    if (!pr || !Number.isSafeInteger(pr.number)) return;

    const {workflow_runs:runs} = await get('/actions/workflows/contracts.yml/runs?event=pull_request&head_sha=' + head + '&per_page=1');
    const run = runs[0];
    if (!run || run.event !== 'pull_request' || run.path !== workflow ||
        run.repository?.full_name !== repository || run.head_repository?.full_name !== repository ||
        run.head_sha !== head || run.conclusion !== 'success' || run.status !== 'completed' ||
        !Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt)) return;
    const age = now - Date.parse(run.updated_at);
    if (!Number.isFinite(age) || age < 0 || age > 24 * 60 * 60 * 1000) return;

    const {jobs, total_count} = await get('/actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
    if (jobs.length !== total_count || jobs.some(j => j.conclusion !== 'success')) return;
    if (!shards?.length || jobs.length !== 5 + shards.length) return;
    const names = ['plan','build','checks','api','contracts', ...shards.map(shard => 'mutations ('+shard+')')];
    if (!names.every(name => jobs.some(j => j.name === name))) return;
    const expected = ['Full verification', pr.number, before, head, tree].join(' ');
    if (jobs.find(j => j.name === 'contracts')?.steps?.some(s => s.name === expected && s.conclusion === 'success')) {
        return run.id;
    }
}

export async function lookupMerge(git, shards) {
    const {GITHUB_EVENT_NAME:event, GITHUB_REF:ref, GITHUB_REPOSITORY:repository,
        GITHUB_SHA:commit, DIFF_BASE:before, GH_TOKEN:token} = process.env;
    if (event !== 'push' || !token || !repository || ref !== 'refs/heads/main') return;
    try {
        if (git('rev-parse','HEAD').trim() !== commit) return;
        return await verifiedMerge({event, ref, repository, commit, before, shards,
            tree: git('rev-parse','HEAD^{tree}').trim(),
            parents: git('show','-s','--format=%P','HEAD').trim().split(' '),
            get: async path => {
                const response = await fetch('https://api.github.com/repos/' + repository + path, {
                    headers: {Authorization: 'Bearer ' + token, Accept:'application/vnd.github+json'},
                    signal: AbortSignal.timeout(8000), redirect:'error',
                });
                if (!response.ok) throw Error('GitHub returned ' + response.status);
                return response.json();
            }});
    } catch {
        console.log('Unable to verify previous run. Running every check.');
    }
}
