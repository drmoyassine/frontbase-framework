# Phase 5 verification

[PR #50](https://github.com/drmoyassine/frontbase-framework/pull/50) changes CI and test tooling only. Use the run on the current PR revision for the final result. The [previous workflow](ci-phase1.md) is the comparison point.

| Full run | Elapsed | Sum of job durations |
|---|---:|---:|
| [PR #49](https://github.com/drmoyassine/frontbase-framework/actions/runs/49001387399) | 16m 25s | 107m 02s |
| [Merge of #49, same tree](https://github.com/drmoyassine/frontbase-framework/actions/runs/49003233359) | 20m 34s | 111m 25s |
| [First Phase 5 benchmark](https://github.com/drmoyassine/frontbase-framework/actions/runs/49010156725) | 9m 45s | 46m 58s |

The first benchmark saved 6m 40s of elapsed time and 60m 04s of summed job time against PR #49. The 30 publication cases ran in two isolated groups of 15. The scripts took 162.3 and 160.0 seconds, including their independent setup and restoration checks. The previous single invocation took 832.9 seconds. All 42 logical scripts matched the workspace inventory. Queueing, runner speed and cache warmth vary. Summed job time does not account for billing adjustments or storage.

## Safeguards

- A single frozen build produces a short-lived archive of runtime outputs. Jobs check out the same revision, install frozen dependencies separately, verify the archive checksum and extract their own copies. The npm staging directory is built but excluded from transfer. If the artifact has expired, rerun the entire workflow.
- Only plain backend and compiler TypeScript builds inside mutation jobs use incremental compilation. Every script owns a temporary compiler cache. Local commands keep their normal build behavior. A failed child process cannot count as a successful negative test.
- On Windows the four publication chunk faults failed as intended. After recovery the executable output matched but 11 inferred declaration files had different ordering. The follow-up adds an executable hash check before any rebuild, followed by a canonical build when declarations differ. All 837 backend outputs matched the original after a canonical build. The existing Windows chunk fixture requires a temp path without a literal hash character. The second benchmark also separates API checks from host and browser checks.
- Only known prose paths and two existing receipts qualify for documentation routing. Root README edits run both deployment-button checks. Package READMEs, executable files, fixtures, deletions and uncertain comparisons require full verification.
- Reuse applies only to a two-parent merge on main within 24 hours of a full successful same-repository PR run. Both parents, repository, PR, workflow, tree, exact jobs, attempt and successful final step must agree. The plan still verifies routing and the mutation inventory. Missing evidence, a changed tree or base, an unavailable API, squash and rebase merges fall back to full verification. Manual dispatch always runs all jobs. The automatic post-merge path requires an actual merge to observe in production.

## Reproduce or revert

Run `node --test scripts/ci/*.test.mjs`, `node scripts/test-deployment-buttons.mjs` and `node scripts/test-native-build-metadata.mjs`. Run the contracts workflow on the branch to measure a clean build. Compare the mutation timing entries with the workspace inventory. Count the two disjoint publication partitions as one logical script. The final contracts job requires all expected jobs to succeed or all of them to have been intentionally skipped.

Reverting the Phase 5 commits in reverse order restores the prior isolated workflow. There are no application, schema or package changes.
