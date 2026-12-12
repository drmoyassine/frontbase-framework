# Independence phase 1 verification

2026-12-12 UTC. The branch `codex/ci-isolated-mutations` builds on the [phase 0 baseline](independence-baseline.md) at `8d760ffc`. No changes to application code, package manifests, lockfile, migrations or production workflows from `14df66e7`.

| GitHub Actions run | Elapsed | Sum of job durations |
| --- | ---: | ---: |
| [Release PR, 62c46757](https://github.com/drmoyassine/frontbase-framework/actions/runs/48978887986) | 76m 07s | 76m 04s |
| [Corrected workflow, 29f9994e](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904) | 15m 59s | 97m 52s |

The PR head and merge commit `14df66e7` share tree `0371dbffaf05cf0d0fb6e1e5583245eea2408dcf`. The comparison uses the completed PR run and one successful manual dispatch from 14:59:14 to 15:15:13 UTC. Elapsed time uses GitHub's creation and final update timestamps. Job time sums each job's start-to-completion interval before billing adjustments. The change saved **60m 08s (79.0%)** of elapsed time and added **21m 48s (28.7%)** of job time. Eight extra builds accounted for 8m 04s. Machine speed, concurrency and queue time vary.

| Successful job | Elapsed | Workspace scripts |
| --- | ---: | ---: |
| [plan](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150677795978) | 0m 07s | — |
| [checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150677848645) | 6m 55s | — |
| [mutations (preflight)](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150677848672) | 8m 09s | 2 |
| [mutations (editing)](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150677848712) | 15m 36s | 7 |
| [mutations (templates)](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150677848717) | 7m 57s | 6 |
| [mutations (manifest)](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150677848722) | 13m 17s | 2 |
| [mutations (publication)](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150677848728) | 13m 16s | 1 |
| [mutations (controls)](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150677848729) | 13m 48s | 3 |
| [mutations (runtime)](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150677848732) | 7m 41s | 18 |
| [mutations (security)](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150677848909) | 11m 00s | 3 |
| [contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/48988619904/job/150682869362) | 0m 06s | — |

Editing was the slowest group. The single longest script was site-publication-mutation at 711.9s. The [first diagnostic run](https://github.com/drmoyassine/frontbase-framework/actions/runs/48987657420) failed after 15m 35s and used a separate 96m 31s of job time. All 42 scripts returned zero but the post-run comparison saw the executable bit added to the compiler CLI during Linux setup. The aggregate check blocked the run. The correction compares tracked contents with HEAD and file modes with their actual pre-mutation state. The Linux fixture proves a leftover edit or mode change fails. The corrected benchmark reran every job.

## Coverage and routing

- The ordinary checks retain all pre-mutation workflow steps, including provider, setup and state-db security tests, browser acceptance, cloud journey, deployment and host smokes, client regeneration and schema synchronization. The [0.5.0 reference](independence-baseline.md) is an additional gate. The two pre-existing historical comparison failures remain open.
- The [runner](../../scripts/ci/contracts.mjs) rejects missing, repeated or unsupported mutation commands. Each job has an independent runner, frozen install and build. Scripts in each checkout run serially. The logs matched all 42 manifest commands exactly once with exit status zero.
- PRs compare the tested merge tree to its base. Main compares to the previous push SHA. Only regular Markdown files in docs/history and docs/evidence, plus two named JSON receipts, qualify for the short path. Check whitespace, require content and parse JSON. Missing or unknown bases, mixed changes, deletions and other fixtures require full checks. Manual dispatch always runs the full suite. Only superseded PR runs qualify for cancellation. The final contracts job requires a successful plan and either two intentional skips for documentation or two successful job groups.
- Local replay classified `88458feb..eeb09b1f` as documentation only. Release metadata, baseline and workflow changes each required full checks. The [five routing and restoration tests](../../scripts/ci/contracts.test.mjs) passed locally and on Linux. A live docs-only PR and simultaneous PR pushes were not exercised. No hosted short-path timing is claimed.
- Local `pnpm -r check` and `pnpm -r build` passed. Changing GET / from 200 to 599 in a disposable report failed the new replay as expected. The unmodified report passed. The 55 full-only operations have contract coverage only. No hosted application was changed.

## Reversal and next decision

Review job-time cost and historical comparison failures before changing framework architecture. If integrated, revert the evidence update followed by `29f9994e` and `9fd09801` to restore the previous workflow. Revert `8d760ffc` separately only if withdrawing the regression reference. No database rollback is needed.
