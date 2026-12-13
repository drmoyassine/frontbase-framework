# Frontbase framework independence

The framework repository owns its runtime, API contracts, console, fixtures and verification. A checkout and frozen workspace install are sufficient to start the local checks. No other application repository or running reference service is an input.

## Compatibility boundary

New integrations use `createApiApp` and the [current backend exports](independence-phase3.md#consumer-migration). Existing imports continue to resolve through aliases. The [API router](../../packages/backend/src/api/app.ts) owns the active handlers. Historical paths beneath `src/compat/` now live under `src/api/`. SQL table names, the operation registry symbol, stored debug preferences, URL paths, tenant rules and serialized fields stay stable.

The community contract defines 334 operations. The [Phase 8 checks](independence-phase8.md) supplement 229 inconclusive observations and exercise the 55 additional full-contract operations. Phase 8 recorded 16 successful full-only operations and 39 unregistered routes. The [cloud invitation follow-up](cloud-team-console.md) reached 19 successful operations and 36 unregistered routes. The [workspace and projects branch](cloud-scope-ab.md) tests 33 successful operations with 22 unregistered routes. The [registration test](../../packages/backend/test/api-registration.mjs) compares the embedded contract with its source. The embedded and emitted schemas now include all three optional `default_sort` fields. The [saved-view test](../../packages/backend/test/pilot-live-lists.mjs) covers the current behavior. Creation initializes the sort to null, even if supplied. Set it with PATCH after creation. Invalid directions return 422 and leave the existing sort intact. PATCH with null clears it.

## Regression inputs

- The [0.5.0 reference](release-050-baseline.json) remains immutable. Its original refusal category is translated only while reading it in the regression test.
- The [current rendering corpus](../../golden-corpus/README.md) includes two updated demo layouts. The archived [original inputs](../../packages/backend/test/fixtures/release-050/) are byte-identical to their counterparts at `9170c9a5`. The current HTML changed only where the four updated strings occur. The other thirteen snapshots are unchanged.
- Historical reports retain the original terminology and outcomes. The [current checks](independence-phase2.md) use framework operations, pinned responses and independent negative controls. A successful probe does not establish every business effect.

## Integrated checks

[PR #49](https://github.com/drmoyassine/frontbase-framework/pull/49) contains the combined changes. Local workspace checks, build, sixteen focused Node suites, the console artifact gate and host smoke tests passed. The built and tracked Vercel handlers matched. The only handler change since phase 3 was the demo label.

A Windows temporary directory containing `#` initially prevented forty SQLite test fixtures from opening. Encoding the filesystem path with `pathToFileURL` restored all 334 observations in the same sandbox. The resulting report, including diagnostic evidence, matched phase 3. No runtime database URL handling changed.

## Reproduce and reverse

Run `pnpm install --frozen-lockfile`, `pnpm -r check` and `pnpm -r build` in a clean checkout. Then run the [release reference commands](independence-baseline.md#replay), `node packages/backend/test/api-registration.mjs` and the [renderer checks](../../golden-corpus/README.md). The [contracts workflow](../../.github/workflows/contracts.yml) runs all mutation groups in isolated workspaces. See the [parallel verification measurements](ci-phase1.md).

The branch descends from `14df66e7` through the baseline, parallel CI, framework checks and runtime naming changes. To undo the integration, revert its merge commit relative to its first parent and rebuild the console and host together. No data conversion or npm tag change is required.
