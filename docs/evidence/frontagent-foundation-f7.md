# FrontAgent F7 · Local handoff checklist

22 December 2026 · [Operating guide and capability matrix](../guides/frontagent-handoff.md) · [Qualification](frontagent-foundation-f64.md) · [Rollout evidence](../plans/frontbase-agent-consolidation.md#deployment-evidence)

The local development branch is `codex/frontagent-foundation-f61` with tested runtime commit `e98cc3b3` (F6.4). **Local engineering handoff closed on 22 December at the owner’s request to proceed to Module 4.** The implementation baseline is F6.4, the guide and package proof are in `7c760dec`, and the reviewed plan is `abd3094e`. The 93-case catalog replay on that baseline passed all selection checks (21 tool requests and 72 chat/social turns including controls). Each browser generator ran separately at 4K with six CPU threads. The minimum recorded free memory was 2,758 MiB. Selection checks do not score the factual quality of text.

Keep broad unseen answer qualification, the unresolved raw proposals and output failures, candidate CI, physical devices and live host reconciliation on the promotion checklist. The partial 1,717 attempts and the revised short run are separate evidence. No inference defaults or release gates change here. No release or deployment follows from these checks.

| Gate | Evidence and boundary |
| --- | --- |
| Source | The local commit includes main through `fca9caccd3f520f7af980e24d02cc595574df68a`. The [contracts run](https://github.com/drmoyassine/frontbase-framework/actions/runs/50832446651) covers that main revision only. Run candidate CI before promotion. |
| Runtime | [F6.4](frontagent-foundation-f64.md) covered six paths in a focused run. The larger qualification remains partial. Keep raw accuracy, user-visible accuracy, authorization and completion failures distinct. |
| Example | The guide's draft conversion, grant intersection, duplicate, direct and write rejection assertions passed against the local compiled agent and isolated installs of both the standalone agent and full package. |
| Public npm | Last recorded release 0.6.0 Developer Preview. Its npm tag cannot certify the newer code. |
| Hosts | Last common rollout evidence is `12dc2e7e` for Study in USA, Frontbase Cloud and the VPS. Current remote state was not changed or independently attested by this sprint. |
| Device | Browser simulations do not prove physical storage eviction or recovery on a phone. Keep physical-device verification open. |

## Local checks

- Serial `pnpm -r check` and `pnpm -r build` passed using workspace concurrency 1. The staged CF full example function and its generated Vercel bundle had identical SHA-256. All 11 archive budgets passed.
- The agent package suite and 59 tests in four console files passed. The shared resolver parity suite, workspace picker, Docker and remote settings tests passed. The short real-provider check and offline limits are separate from simulated transport coverage.
- 600 host cancellation and revocation windows passed. Authentication guard 4/4, security and tenant isolation 175/175 passed. Strict conformance passed with 252/334 measured, 31 disabled external operations, 50 expected refusals and one blocked fixture. All four mutations failed as expected and the original source was restored.
- F6.4 tested the short 37-case bank across all six paths, with zero visible wrong sources in 222 attempts. Seven raw proposals were flagged. See the [score breakdown](frontagent-foundation-f64.md#revised-model-smoke) for specific misses. Keep the larger qualification open.

## Distribution checks

All 11 local archives installed in fresh consumers. The strict NodeNext and Bundler checks passed for 203 runtime imports across those packages. Counts by package were frontbase 102, agent 23, backend 1, builder 8, compiler 6, console 1, edge-core 32, edge-infra 6, liteparse 11, translation 12 and ui-components 1. The full archive integrity was `sha512-dJzF+Pe7T1c5YybwS10qjonKXGiXDRwOP7VX51/urdacAAPdxQsw+yg3Z0Riy+ekUZbYXx7JKAGzARdJ+DQXnQ==`.

Node, Docker Compose, local Workers with D1 and local Vercel with HTTP libSQL passed health, first-admin signup, setup closure, console asset load and anonymous access to the published test page. The three starter receipts reported the same console entry `index-DcSb9EIk-99710133599813.js`. These local proof archives use the existing version metadata. No registry update or hosted rollout took place.

## Reproduce the local gates

Use an isolated workspace with Node, pnpm, a free Docker Compose test project and sufficient RAM. Run one command at a time. Keep credentials, browser data, logs and the output directory outside the repository. The proof starts disposable local services. It exercises local Cloudflare and Vercel entry points and the Docker starter. It does not deploy hosted applications.

```powershell
pnpm -r --workspace-concurrency=1 check
pnpm -r --workspace-concurrency=1 build
node scripts/quality/package-sizes.mjs
$proof = Join-Path $env:TEMP ("fb-proof-" + [guid]::NewGuid().ToString("N").Substring(0,8))
node packages/frontbase/test/release-consumer.mjs --serial --output "$proof"
if ($LASTEXITCODE) { throw "Archive or starter qualification failed" }
node scripts/research/frontagent-runtimes/f7-consumer.mjs "$proof"
```

Check all 11 archives and exported paths, starter receipts, health, first admin, closed setup, console assets and a public page. Record package integrity, source commit and test environment. For a later authorized rollout, verify each installed revision, host-specific bindings, access denial and rollback point using disposable data. Keep publication, deployments and downstream upgrades separate.
