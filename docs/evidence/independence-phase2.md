# Framework-owned regression checks

2026-12-12 · `codex/independence-framework-gates` builds on the [0.5.0 reference](independence-baseline.md) and [parallel CI](ci-phase1.md). No public release or live deployment is part of this work.

## API checks

The community probe previously accepted errors by operation ID using a historical report. It now runs from the checked-in framework contract, real handlers and isolated request fixtures. The report and its 577 comparison cases are [archived in Git](../history/reports/CF22_A3_differential_parity_run.md). They were inputs to the previous classification, not a suite of 577 live requests. Their removal from the current tree saves 236,327 bytes before the 4,157-byte [expectation file](../../packages/backend/test/fixtures/community-refusals.json). These are repository figures only.

| Community probe outcome | Count |
| --- | ---: |
| Successful responses validated against the contract | 252 |
| Explicitly unavailable integrations or capabilities | 31 |
| Expected 400, 404 or 422 with matching error detail | 50 |
| Move status blocked by a missing cross-provider job | 1 |
| Unexpected refusal, violation, missing schema or stub | 0 |

The [rules](../../packages/backend/test/community-refusals.mjs) check method, route, status and error details. The invite test omits submitted input from expectations. Only the exact failed move prerequisite before dispatch qualifies as blocked. The [snapshot reader](../../packages/backend/test/release-050.mjs) translates the original category name for comparison. The snapshot, contracts, generated client and lockfile are unchanged.

All 334 HTTP observations and diagnostic outcomes matched the saved baseline run in this worktree. The cache list read gained one SQL observation because the fixture now seeds an existing cache. All four execution orders agreed. The 55 extra full-edition operations have static contract coverage only. Response conformance cannot establish every business effect. The conservative diagnostics still classify 229 effects as inconclusive.

The old collision mutation silently succeeded after database isolation because the cache table started empty. The cache list fixture now seeds the existing URL locally. The [four fault injections](../../packages/backend/test/conformance-fixture-mutation.mjs) require precise errors for duplicate cache URLs, missing storage providers, invalid datasource type and an empty search. All four failed as intended, recovered independently and left the original source hash intact.

## Rendering and console

All 15 previous HTML comparisons failed before this phase. A complete tag and text comparison found 15 page badge attributes, 29 social link labels, 29 decorative SVG attribute changes and 58 whitespace differences. See [badge positioning](https://github.com/drmoyassine/frontbase-framework/commit/09ae1f41) and [social icon rendering](https://github.com/drmoyassine/frontbase-framework/commit/9188c80a). Every regenerated body matches the independent 0.5.0 SHA-256 exactly. The two regeneration commands now share one implementation and record UTF-8 byte counts. The renderer and compiler migration tests now run in CI.

The console checks its offline filters against the actual framework registry. The slash test accepts the exact registered account route and rejects unknown subpaths. All 21 focused console checks, account security tests, 15 body comparisons, compiler migration checks, 21 service-worker parity checks, two-tenant upgrade, migration concurrency, private pages, administrator no-leak, deployment seed, vector and external HTTP security checks passed locally. The two changed application TypeScript files compile identically with comments removed.

## Verification scope

[GitHub Actions on d9fc8365](https://github.com/drmoyassine/frontbase-framework/actions/runs/48992489671) passed in 16m 07s with 108m 18s of summed job time. All 42 workspace mutation names matched the manifests exactly once, each exiting zero. The regular job also checked all four fixture mutations, the regenerated client, hosted setup and tenant gates, browser acceptance and the cloud journey. An earlier dispatch on f9dfb200 was cancelled when the fixture fix superseded it. Local workspace checks and build passed. The individual checks were exercised separately. The aggregate command itself was not invoked.

After the successful test revision, the only additional changes are documentation and the locally verified Vercel artifact below.

The console hashes all files under its source directory. Test and documentation changes therefore changed the cache-busting asset names. The local Vercel build at `35652d14` matches the tested dist file (SHA-256 `c60fb3ff2b0a0a498c2fe24b520d864c47b60b3c635ce1a8b413f7483e912af6`). All three referenced assets exist and substituting their paths in the original 0.5.0 handler reproduces the committed bytes exactly. An earlier local build also emitted one additional strict-mode directive. The two builds were not byte-identical. The Vercel configuration test, per-host smoke and staged console check passed on the committed artifact. Hosted deployment and live database upgrades were outside scope.

## Reproduction and remaining boundaries

After a frozen install, run `pnpm -r check`, `pnpm -r build`, the [reference commands](independence-baseline.md), `node packages/backend/test/behavior-isolated-orders.mjs` and `node packages/backend/test/conformance-fixture-mutation.mjs`. Run source-mutating tests serially in isolated checkouts. The aggregate backend command is now `pnpm --filter @frontbase/backend gate:framework`. The previous command remains an alias.

The next review covers application source comments and compatibility identifiers, including API registration, reserved slugs, the console port helpers and saved debug settings. Historical decisions, persisted values and the frozen baseline retain their original terminology. There has been no route rename, data migration, package publication or change to main. Revert the branch commits in reverse order to undo this phase.
