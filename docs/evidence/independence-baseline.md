# 0.5.0 regression reference

Source 14df66e7b8eca5ab1de0d5421e1d2082aaac138e, tree 0371dbffaf05cf0d0fb6e1e5583245eea2408dcf. The [release PR](https://github.com/drmoyassine/frontbase-framework/actions/runs/48978887986) tested the same tree in 76m07s. Backend mutations alone occupied 64m21s, 13:29:52–14:34:13 UTC. See [inventory](independence-inventory.md) and [clean install and user journey evidence](npm-050-preview.json). The latter records the application used to package 0.5.0 before release housekeeping.

## Replay

From a frozen workspace install after `pnpm -r build`, run the following from the repository root. Use a disposable report path outside version control.

```sh
node packages/backend/test/compat-conformance.mjs --gate --behavior --diagnostic-integrity --report=probe.json
node packages/backend/test/release-050.mjs probe.json
node packages/backend/test/migrations.mjs
node packages/backend/test/migrations-concurrency.mjs
```

The [snapshot](release-050-baseline.json) pins operation IDs, operation and schema SHA-256 values, observed HTTP statuses and exception classifications. The first two commands agreed across two independent probes. The 334 community probes comprise 252 validated successes, 31 unavailable capabilities and 51 historically classified refusals (including an unmeasurable fixture represented by null). The 55 additional full-edition operations have static contract coverage only. No assumption of successful business effects or byte-identical response bodies. The conformance probe exercises isolated fixtures. Its historical refusal classification is evidence to replace, not a permanent correctness rule.

The new upgrade test seeds matching page slugs and emails in two tenants after migration 3, then checks owners, drafts and published layout data after upgrading and reapplying migrations. The upgraded SQLite schema equals a fresh schema. The separate migration and concurrency tests passed. This does not exercise a live PostgreSQL upgrade.

## Pre-existing failures

The historical renderer test passed 0/15 byte comparisons. The compiler migration test passed seven assertions and failed the historical body comparison. The old snapshots remain unchanged. Differences include social icon link markup, SVG rendering and a page badge attribute. The new reference compares exact current output hashes and also checks migrated layouts against current renders, without stripping markup. Keep both failures visible until the rendering changes are reviewed.

## Reversal

Both phases are separate commits on stacked branches. To discard the experiment use a new worktree at the source SHA. If integrated, revert the CI commit first and the baseline commit second. No application migration or production changes are required. Do not regenerate fixtures to silence a failure.
