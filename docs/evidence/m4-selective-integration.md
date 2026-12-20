# M4 selective integration · 2026-12-20

The local branch `codex/m4-selective-integration` starts at the verified remote main `c3405c00`. The planning commits `e3b9f856` and `8e71bf92` were pushed to `codex/framework-cleanup-plan`. The runtime candidate ends at `fc666b62`. Tests in `9fd070b1` and `84b0bca7` and the evidence commit are separate from product code. No merge, live deployment, DNS change, registry publication or customer data access.

## Scope

| Group | Planning sources in order | Applied commits in the same order |
| --- | --- | --- |
| Query ownership, directory schema, row copies, publication errors | `61dcdbb0`, `764c338f`, `0891f553`, `8e7151b8` | `42272e52`, `41856146`, `4ad8f7b7`, `1c9d6110` |
| Descriptors, data preview and offline authority | `2cf6a8e3`, `8dbae72e`, `72a0e663`, `44e740ae` | `2323277b`, `d37f01b7`, `f0bc4f6e`, `561aea83` |
| Package budget, SDK, Docker installs and pruning, targets, ONNX | `a3765baf`, `2d47f9ff`, `55593826`, `52c12eab`, `d2028fe5`, `c430e96c` | `f073d0e9`, `7d7b48b7`, `08cf08be`, `7a980ba4`, `0d973a02`, `fc666b62` |

Applied in order with `git cherry-pick -x`. All 14 patches applied cleanly. Compared file headers and added/removed lines with each source using zero-context diffs. Checked nine paths against main for the held incremental publisher (`e3094651`), request-scoped Saved View reuse (`c09017b0`) and optional edit index (`0f4c84e6`). Those implementations stay out. The separate Card assertion covers an existing contract without changing editable traversal. The generated Vercel staging file was checked against the built entry and returned to the tracked main version.

## The overlap with main

Run `node --test docs/evidence/m4-sync-control.mjs` after installing dependencies. For the control set `M4_STORE_CONTROL=main`. This substitutes the exact original store in the same harness, with the same dependencies. This is a focused comparison. No per-group wall time or whole-main speed claim follows.

| Controlled case | Original main store | Combined store |
| --- | --- | --- |
| Manual sync succeeds while a later edit schedules another sync | Pass | Pass |
| Failed exchange leaves one retry scheduled | Pass | Pass |
| Revocation while waiting for a lock | Early close | Pass, no exchange and lock reusable |
| Change of identity during query or batch preparation | Early close in both | Both passed with no outgoing batch |

The first failure on main was the order of closing storage. The control stopped at that assertion and cannot establish that an unauthorized write occurred. The integration keeps the successful-sync timer fix from `7707726f` and closes storage after pending work releases it.

## Local verification

Node 22.23.5 and pnpm 10.15.1 on Windows, with Linux Docker and disposable loopback fixtures. The combined branch was checked as one unit.

- Frozen offline install, `pnpm -r build`, `pnpm -r check`, OpenAPI consistency and deployment gates passed. All 11 packed and unpacked archive budgets passed via `pnpm quality:packages`. Builder measured 93,591 packed and 517,926 unpacked bytes against limits of 103,493 and 543,548. Inventory reported 245 declarations and 166 unique names.
- SDK handoff, Builder registry, panel, canvas and no-leak checks, edge-core suite, 446 LiteParse tests and 48 targeted backend, adapter and agent commands passed. Those commands include nested row isolation, tenant safety, authorization, live reads, record localization, retry, publication and rollback. The publication fixture exercised 10,049 programs and offset 10,032. Compatibility measured 252 conforming operations, zero violations, 31 externally disabled, 50 expected refusals and one blocked fixture. Tenant isolation passed 175/175 across 39 tables.
- The [workspace integration harness](../../scripts/research/frontagent-workspace/integration.mjs) passed 1,282 cases across 22 groups with zero wrong selections using synthetic provider responses. The agent acceptance runner passed 33 checks. Real model response quality remains separate.
- Disposable browser fixtures exercised a 12-card and 12-row layout in English and Arabic. Role revocation, account and project switching, and an offline Chrome restart recovered the original draft with one authorized save per run. Arabic account recovery had one transient row assertion during redraw, then passed on the unchanged fixture. Both restart cases passed after resolving the local helper path. The offline replication and service worker gates passed. The first offline app run timed out during a restore under load. The low-memory retry stopped at the fixture’s memory guard. The original runner subsequently passed all nine scenarios with unchanged timeouts, including both conflict choices, session denial, peer isolation and clean-client recovery.
- The full Console run passed 1,332 of 1,335 tests. The three stale assertions also existed on main. The affected files now check source-only numeric fields separately from translations, hidden-field exclusion, profile name validation before saving a draft, and the current primary key message. The three revised files then passed 22/22 together using one Vitest worker. The notebook test waits for the filename before checking the unique accessible button. The other 172 files were unchanged and passed in the original run. This records a split verification, without claiming a single clean full-suite rerun.
- Session recovery caught seven simulated faults. The edge scope harness detected both removed protections. Network-disabled Linux mutation steps detected both filter faults, Saved View narrowing and coercion faults, 12/12 publication integration faults, 2/2 D1 REST count faults, five HTTP connector faults, 17/17 directory binding faults and all three public form draft faults. Restored gates passed.
- Docker, Cloudflare, Vercel and Deno target selection passed locally. After the edge mutation harness restored its sources, a fresh full example build, Vercel staging check, Worker and host smoke tests and the Docker artifact gate all passed again. Docker built from a clean archive of `fc666b62` and measured 729,127,077 bytes. The [browser inference probe](m4-onnx-probe.mjs) verified 384-dimensional MiniLM retrieval, LiteParse OCR and English speech online and after a disconnected restart, then reconnected to the local image.

## Decision

Local integration checks passed after test-only corrections. Review the isolated branch and run clean CI before merging.

Before further optimization, refresh paired main and candidate build and browser measurements. Retain the edit-index hold. M5 still owns hosted qualification, independent rollback checks and earlier Worker CPU terminations. This pass did not repeat physical touch, hosted providers, real customer workflows, all repository mutations or a live crawl.
