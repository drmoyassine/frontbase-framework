import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupMerge, verifiedMerge } from './verified-merge.mjs';

function fixture() {
    const [before,head,tree,commit] = ['1','2','3','4'].map(c => c.repeat(40));
    const repository = 'owner/repo';
    const now = Date.now();
    const repo = {full_name:repository};
    const pr = {number:49, merged_at:'2026-12-12T00:00:00Z',merge_commit_sha:commit,
        base:{repo,ref:'main',sha:before},head:{repo,sha:head}};
    const run = {id:20,run_attempt:2,path:'.github/workflows/contracts.yml', event:'pull_request',
        head_repository:repo, repository:repo, head_sha:head, conclusion:'success',
        status:'completed',updated_at:new Date(now).toISOString()};
    const receipt = {name:['Full verification',49,before,head,tree].join(' '),conclusion:'success'};
    const jobs = ['plan','build','checks','api','mutations (publication)','contracts']
        .map(name=>({name,conclusion:'success',steps:name==='contracts'?[receipt]:[]}));
    const responses = new Map([
        ['/commits/'+commit+'/pulls',[pr]],
        ['/actions/workflows/contracts.yml/runs?event=pull_request&head_sha='+head+'&per_page=1',{workflow_runs:[run]}],
        ['/actions/runs/20/attempts/2/jobs?per_page=100',{jobs,total_count:jobs.length}],
    ]);
    const input = {repository,event:'push',ref:'refs/heads/main',commit,before,tree,
        parents:[before,head],shards:['publication'],now,get:async path=>{assert.ok(responses.has(path));return responses.get(path);}};
    return {input,pr,run,jobs,receipt};
}

test('accept the tested tree only for a matching two-parent merge', async () => {
    assert.equal(await verifiedMerge(fixture().input),20);
    for (const alter of [
        f=>f.input.event='workflow_dispatch', f=>f.input.ref='refs/heads/other',
        f=>f.input.tree='5'.repeat(40), f=>f.input.parents.pop(), f=>f.input.shards.push('security'),
        f=>f.input.before='6'.repeat(40), f=>f.pr.base.sha='other',
        f=>f.pr.head.repo={full_name:'fork/repo'}, f=>f.pr.merged_at=null,
        f=>f.pr.number=50, f=>f.pr.merge_commit_sha='other',
        f=>f.run.event='push', f=>f.run.head_sha='other', f=>f.run.status='queued',
        f=>f.run.path='other.yml', f=>f.run.head_repository={full_name:'other'},
        f=>f.run.conclusion='failure', f=>f.run.updated_at='invalid',
        f=>f.input.now+=86400001, f=>f.jobs[1].conclusion='skipped', f=>f.jobs.pop(),
        f=>f.jobs[4].name='unknown', f=>f.receipt.conclusion='skipped', f=>f.receipt.name='wrong',
    ]) {
        const f=fixture();
        alter(f);
        assert.equal(await verifiedMerge(f.input),undefined,String(alter));
    }
});

test('missing Git context or token never grants reuse', async () => {
    assert.equal(await lookupMerge(()=>{throw Error('no checkout');}),undefined);
});
