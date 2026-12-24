# FrontAgent recovery checkpoint

Resume from `codex/frontagent-antigravity-recovery` in a fresh worktree. The base is `a6f608a4938c253b5f093a6e34508dfbfb1f97f2` (PR #87). Fetch the recovery branch explicitly. Do not start from the old foundation branch.

```sh
git fetch origin codex/frontagent-antigravity-recovery
git worktree add -b frontagent-resume ../frontagent-resume origin/codex/frontagent-antigravity-recovery
cd ../frontagent-resume
git status -sb
git merge-base --is-ancestor e51d7a20 HEAD
pnpm install --frozen-lockfile
pnpm -r --workspace-concurrency=1 build
pnpm -r --workspace-concurrency=1 check
```

## What survived

`e51d7a20` preserves a file snapshot. Antigravity's cloud branch `codex/frontagent-final-release` recorded seven unpushed commits in order, `3335208`, `fd6bcf2`, `623f220`, `a1034d5`, `0cdf117`, `5db4c73` and `5b624e5ab82a47c545944608dfa360582c29da56`. Their objects were unavailable. If the original branch resurfaces, compare trees before importing anything.

All 25 paths in the original Review were exported from the resumed workspace, plus the evidence manifest and ten data files. The later two-file edit is included. The package-size JSON was downloaded and the matching README paragraph reconstructed from Review. The CLI executable bit was restored from the commit description. Counts in Review can differ from downloaded files, including 626 lines in the scheduling script versus 628 reported additions. The later gap document edits are present. `14c39f8f` removes six trailing blank lines. No private Docker state, model binaries or live credentials are included.

## Verification

All ten [benchmark artifacts](benchmarks/frontagent-f61/README.md) matched the original manifest. Regeneration with seed 20261222 yielded the same 700 cases and 16 denials. The deterministic file matches the recorded generator hash. The archived JSON has one extra final LF. Re-scoring the stored checked outputs reproduced the entire saved score report, including 675/700 full passes, 25 withheld and zero competing values delivered. No new inference was needed. Denial execution was not repeated.

On Windows with Node 26.7.0 and pnpm 10.15.1, the frozen install, serial recursive build and check, agent package tests, Module 4 policy probes, graph browser test, and syntax checks for the browser and scheduler harnesses passed. All 11 package dry-run size checks passed, including 6,173 packed and 17,181 unpacked bytes for UI components. The CF example specifies Node 22. Recheck on CI.

The focused console run passed 148/149 on first attempt (WorkspaceView, FrontAgentSettings, WorkspaceHistory, screenCheck, WorkspaceHandoff, WorkspaceGraph, workspaceTestTrace). The legacy prompt reorder test timed out at five seconds. The entire FrontAgentSettings file then passed 7/7 alone using the unchanged timeout. No test thresholds changed.

## Next work

1. Review [scoped implementations](frontagent-scoped-implementations.md) against the frozen requirements. Distinguish the recovered agent's status claims from the checks above. Record any missing implementation and repair it within the agreed boundaries.
2. Start with the **post-fix** Docker run in the [release handoff](../plans/frontagent-release-handoff.md#2-real-elapsed-time-on-docker). Use an isolated disposable Compose project, private env file outside the checkout, and a unique output file. Run `node scripts/research/frontagent-runtimes/schedule-wallclock.mjs --env-file /path/to/disposable/.env --project frontagent-item2 --out /path/to/private/results.json --phase setup` after preparing the stack. Continue with slot1, conditionals, interrupt, revoke, slot2 and expiry using those same paths. Preserve the private state between phases. Never publish it. Verify actual elapsed time and expiry when the next slot falls after the deadline. The archived S2 receipts predate the fix.
3. Continue items 3–6 in that handoff. Run integrated regression, offline recovery, PostgreSQL, permission and identity checks with disposable accounts. Use serial runs and at least 2 GiB available RAM. Keep 95% per category directional and require zero wrong-source selections and unauthorized disclosures. Verify model hashes before inference. Weights and images must be obtained separately.
4. Treat CI, release, rollout and publishing as outstanding for this branch. Follow the owner's approval boundaries. Keep the source branch and any follow-up corrections reviewable. Do not silently import personal data, credentials or machine-specific paths.
