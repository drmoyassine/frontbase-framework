# Frontbase refactoring and optimization handoff

2026-12-22 · Resume from codex/m6-resource-inspector. The last tested revision is f910d29c. ca0abb6f records rollback evidence. Subsequent handoff edits are documentation only. Fetch current main before assessing integration. Do not assume merge readiness.

## Read in order

1. Read the root AGENTS.md and its governance documents. Check Git status and claim the next task in the release audit. Work from a clean worktree. The older study-usa-native-forms checkout contains separate unfinished changes.
2. [Original cleanup plan](framework-cleanup-and-optimization.md) and [integrated roadmap](framework-architecture-performance.md). Preserve the original P0–P14 work. M1–M4 covered ownership, dependency boundaries, publication and serving, browser parity and distribution. Selective integration and P13 landed through PRs #83 and #84. Review cleanup phases 9–11 against remaining concrete risks. Keep phase 12 ongoing.
3. [M5 evidence](../../evidence/m5-final-qualification.md). The owner accepted a partial crawl with two CPU failures and stopped further probes. Hosted Vercel and Deno remain paused. Do not restart the crawl or describe it as fully green.
4. [M6 sync plan](framework-local-first-sync.md), [compatibility matrix](../../evidence/m6-sync-compatibility.md), [recovery](../../evidence/m6-p21-recovery.md) and [HTTP rollback](../../evidence/m6-p21-http-rollback.md). P15–P20 have evidence. P21 remains partial.

## Finish in this order

1. Investigate the intermittent closed-channel warning during deployment replacement. Start with examples/cf-full/test/offline-checkpoints.mjs and offline-resilience.mjs. Reproduce on a disposable profile with two tabs in EN and AR. Record the warning stack, tab, deployment generation and ordering of cancellation, database shutdown, writes and retry. Distinguish a test teardown race from lost work. Avoid suppressing exceptions. If reproducible, add a failing regression and fix the responsible boundary.
2. Verify a stale tab cannot commit after replacement, a cancelled refresh leaves the previous checkpoint and data together, retry converges across tabs and a new tenant never inherits prior records. Verify language isolation, permission withdrawal, expiry, offline restart and rollback. If the warning does not reproduce, record the number of attempts and residual uncertainty. Bound the investigation before expanding scope.
3. From a built checkout start with the commands below. Run the focused suites in the recovery evidence and the relevant mutation and no-leak gates after changes. Compare the branch against freshly fetched main, resolve overlap in isolation, update evidence, audit and milestones, and report pass, deferred or blocked for each P21 criterion. Obtain review before merge or deployment.

~~~powershell
git fetch origin
git log --oneline origin/main..HEAD
git diff --stat origin/main...HEAD
pnpm -r check
pnpm -r build
node scripts/ci/vercel-snapshot.mjs
$env:P21_ENGINE = 'chrome'
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs --resilience
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs --protocol --d1
$env:P21_ENGINE = 'webkit'
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs
~~~

## Scope and side investigations

- Keep one PGlite implementation, ten-minute query freshness and consistent invalidation. Persist only viewed authorized public rows by default. Larger pinned sets require explicit bounded approval. Keep private sync, multi-tenant Cloud replication and write replay disabled. Lost-device and revocation policy must precede expansion.
- Docker and isolated hosted Cloudflare each passed 18/18 final EN/AR HTTP checks through baseline, upgrade and restore. The hosted run used a SQLite Durable Object and a service-bound synthetic provider. The direct URL setup returned 503. Native hosted D1 lacked a free slot. Temporary services were removed. Do not delete existing databases or imply native D1 parity. Physical mobile tests are deferred by owner. Windows touch remains unverified.
- Preserve publish-time compilation, live scoped records and requested-language translations, existing approvals and bindings. The uncached 8 ms p95 target guides engineering. Require comparable baselines, separate cold and warm results, account for failures and stop for review when gains flatten. Keep incremental publication, request reuse, chart splitting and other held experiments separate pending evidence.
- Archive references preserve historical commits only. Do not merge them wholesale. Compare patch equivalence against main first. codex/archive/repeater-c210bad6 contains Repeater and form CPU experiments. codex/archive/translation-389ad326 contains older translation read experiments. codex/archive/p13-d2fcf171 retains the earlier Vercel artifact work already addressed by P13 integration.
- Keep production, DNS, billing and live CRM data unchanged. No new release claims. Return a short closure matrix, remaining risks and exact branch tips.
