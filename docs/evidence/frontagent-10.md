# FrontAgent model and compute portability

**Follow-up on the review branch.** See the [matched CPU and recovery report](frontagent-11.md) for the signed-in TLS endpoint, browser and Docker comparisons, projector check, raw model failure and remaining device-specific gaps. The original VPS observations below describe that earlier deployment only.

Implementation and qualification are separate. [PR #97](https://github.com/drmoyassine/frontbase-framework/pull/97) merged after all 14 checks passed. [Main CI](https://github.com/drmoyassine/frontbase-framework/actions/runs/52620722871) passed on `c57ddbba`. [Authenticated Docker rerun](benchmarks/frontagent-10/connected-9i.json) covers the post-fix grants on revision 2. Module 10 merged in [PR #98](https://github.com/drmoyassine/frontbase-framework/pull/98) at `4697aabd` on 30 December 2026. No consumer deployment, npm release, purchased capacity or default acceleration change.

## Observed combinations

[Raw Docker timings and results](benchmarks/frontagent-10/docker.json) from a disposable VPS application with real sign-in, published Smart revision 2, isolated SQLite data, MiniLM and native llama.cpp. Each run started its own model process with six threads and a 4,096-token context, 3.5 vCPU limit on a four-vCPU host and a read-only decoder directory. Four models ran serially. Only the temporary harness received traffic. No customer accounts or public model port. All six original containers remained healthy with unchanged IDs after the disposable service and its route were removed.

| Profile | Docker exact / 8 | Startup ms | First text p50 / p95 ms | Lowest sampled free VPS MiB |
| --- | ---: | ---: | ---: | ---: |
| Nano | 8 | 3,005 | 1,066 / 1,540 | 2,881 |
| Mini | 7 | 4,002 | 1,309 / 2,040 | 2,793 |
| Vision text | 8 | 5,004 | 1,911 / 2,666 | 2,800 |
| Stock Qwen | 8 | 9,006 | 2,486 / 4,167 | 2,615 |

The earlier 1,200-case runs used a different workload. Keep the [original scores](benchmarks/frontagent-f61/int-independent-20261224-report.json) and [post-fix scores](benchmarks/frontagent-f61/int-independent-vfix-20261224-report.json) separate from this Docker test. The [11A plan](../plans/frontagent-training.md#11a-evaluation-design) uses the post-fix run for historical comparison. New matched inputs are needed to compare hardware.

Stock Qwen thinking was off for the new discovery test. Horizon Bounded remains a separate reasoning experiment. Startup includes the launcher, checksum verification and one-second readiness polling. The eight first-text observations include the first turn. P95 uses nearest rank. Free memory is a sampled host measurement, not a per-model working set. Maximum context, sustained throughput, prefill, decode, cache reuse and peak allocation remain unmeasured for this comparison.

Each Docker profile passed 4/4 clarifications, 2/2 mixed page reads and 2/2 live revocations, two identity denials, one conflicting grant and cancellation after one dispatch. The eight exact-action probes cover two paired subjects (26–27) from 9I. There were zero observed wrong-source selections. These are small repeated regression cases. They cannot establish 95% reliability on unseen tasks.

Mini added an unsolicited second step to a correct action. In the expanded 26–29 repeat, 14/16 were exact including the original cases. Both misses contained the intended action and unverified continuation. Keep the strict score and report this independently of competing-record leakage. No automatic text trimming. A Vision run with the projector requested stopped before inference because the matching offline file was absent on this VPS. The local file is available. Neither image accuracy nor image startup is qualified.

## What runs today

| Sprint | Implementation | Verification and limit |
| --- | --- | --- |
| 10A | [Registry](../../packages/agent/src/model-registry.ts) with stable IDs, immutable stock manifests and pinned generation and MiniLM media | Reject changed hashes, URLs, sizes and projectors. Exact tested combinations are in this report. |
| 10B | [Source Compose selection](../guides/self-host-docker.md#hosted-frontagent) shared by host and launcher | Four CPU text profiles tested above. Keep browser and Docker selection independent. The existing CPU-only installation requires no GPU libraries. |
| 10C | [Custom model validation](../../packages/agent/src/custom-model.ts) and OpenAI-compatible streaming binding | Text GGUF, embedded Jinja and external host attestation required. No arbitrary endpoint URLs in imported data. Other formats and custom pictures unsupported. |
| 10D | [Hardware probe](benchmarks/frontagent-10/webgpu.json) and separate matched JS/WASM browser runners | Chrome 159, Intel Gen12LP, hardware adapter, 3,320 ms setup, verified 1 MiB round trip in 13.2 ms. This is a buffer transfer only. The shipping browser engine has WebGPU disabled. |
| 10E | [Acceleration policy](../../packages/agent/src/acceleration.ts) | Opt-in API. Requires paired hardware evidence, matched quality, zero safety errors and faster cold and warm operation. Loss, insufficient memory and unavailability simulated. CPU fallback only before dispatch and within grant. |
| 10F | [Optional CUDA overlay](../../docker-compose.gpu.yml) | Compose config and missing-device refusal tested. CPU fallback by restarting without overlay. No CUDA device, no throughput or live recovery claim. |
| 10G | [Owner transport](../../packages/agent/src/owner-connection.ts) with per-request resolution, origin, tenant, agent, revision and grant checks | Signed-in SQLite route using simulated endpoint. The host supplies credentials, DNS/IP enforcement, allowlisting and current authorization. No third-party workstation identified. |
| 10H | [Managed compute](../../packages/agent/src/managed-compute.ts) | Existing, serverless and dedicated connections use the same host interface. Quota, cancellation, late acquisition, timeout, teardown and revocation tested with fixtures. No live vendor provisioning, paid capacity or GPU inference. |
| 10I | [Placement](../../packages/agent/src/placement.ts) and Infrastructure → AI Compute | Inventory uses the existing account-scoped catalog. Missing sources remain unavailable. The host API accepts per-agent policy for device-only, self-host-only and approved cloud. It does not automatically migrate active chats or provision capacity. |
| 10J | Versioned pin import, export and rollback | Round trips and refusal of stale permissions verified. A pin has resource and model identifiers, revision and workload requirements. Host persists current and prior pins and resolves live grants. No keys, URL or executable code imported. |

Use the selected destination for Context and Permissions **before** constructing the request. A placement decision authorizes no tools or source reads. The host supplies trusted resource inventory, authorization and cost control. The adapters are opt-in APIs. The dashboard has no vendor provisioning, policy editor or automatic GPU switch. A production integration still needs host-specific connection and attestation callbacks, scoped grants, durable pin storage and independently verified hardware. A lost stream never triggers an implicit retry.

## Local verification through 4aaa214e

The serial workspace type check passed. All six new package subpaths compiled and resolved by name. The agent acceptance suite, authenticated owner fixture, workspace models and F6.1 replay passed. All 131 memory-access mutations were rejected. The portability suite passed 14/14 with test media enabled, editor and inventory tests 9/9, quality guard tests 9/9 and memory guards 7/7. The dependency audit passed. Compose matched four CPU profiles, validated the GPU overlay and refused four incompatible or incomplete setups.

The first serial workspace build reached the community Vite transform and was interrupted when free RAM dropped below the 2 GiB reserve (1,720 MiB observed). A guarded retry saw at most 3,287 MiB available, below its 4,500 MiB start threshold. The live model jobs had already finished. Both temporary VPS stacks were removed. No hardware inference claim follows from the adapter tests.

## Integration checks

The full contracts workflow ran on standard Ubuntu runners. The [first build](https://github.com/drmoyassine/frontbase-framework/actions/runs/52714294075) completed the workspace build and identified the stale Module 9 Vercel entry. The verified neutral rebuild changed one binding cancellation condition and three dashboard asset references. Its SHA-256 is `e1e08a0eb735b4697ed2c292981b2047fd19b24ccb4ba64b457c7cad4573c643`.

A subsequent run exposed an order-dependent S3 test. The corrected test checks parser order and the complete set of parallel requests without assuming arrival order. No storage behavior changed.

[Final PR verification](https://github.com/drmoyassine/frontbase-framework/actions/runs/52716067310) passed 14/14 jobs at `d10c3165`, including the independent rebuild, byte comparison, eleven archive budgets, application suites, mutations and Module 10 conformance. [Main CI](https://github.com/drmoyassine/frontbase-framework/actions/runs/52718445195) confirmed the identical merge tree at `4697aabd` and reused those results. No independent second run or live hardware test is implied. Local model media stays outside GitHub.

## Reproduce

From a built checkout, with no network calls or paid resources required for conformance:

```sh
node scripts/research/frontagent-runtimes/receipts-10j.mjs
node --test --test-concurrency=1 packages/agent/test/model-registry.mjs packages/agent/test/compute.mjs packages/agent/test/acceleration.mjs scripts/self-host/model-media.test.mjs scripts/self-host/profiles.test.mjs
node scripts/research/frontagent-runtimes/owner-10g.mjs
node packages/backend/test/workspace-models.mjs
node scripts/research/frontagent-runtimes/f61-parity.mjs
pnpm --filter @frontbase/console exec vitest run src/components/dashboard/AiCompute.test.tsx --pool=threads --maxWorkers=1 --no-file-parallelism
```

Set `FRONTBASE_TEST_MODEL_MEDIA` to the prepared local directory for the optional range and cancellation test. From PowerShell, run `pwsh -NoProfile -File scripts/self-host/test-compute.ps1 -Media <directory>` with the existing local CPU image. For authenticated native qualification follow [the 9I fixture instructions](frontagent-9e-9i.md#connected-docker-follow-up--pr-97) with `FB_AUDIT_BANK=26,27` and pass the same profile ID as launcher and third argument to `connected(media, logProgress, profile)`. Use isolated accounts and no public inference ports.

For browser trials, set `CHROME_EXE` if needed and run `node scripts/research/frontagent-runtimes/webgpu-probe.mjs`. Then run `node scripts/research/frontagent-runtimes/browser-portability.mjs <directory> nano cpu` and repeat for `webgpu`, one at a time. The browser comparison requires at least 4,100 MiB free (4,800 for Qwen). Keep the 2 GiB reserve. Repeat for Mini, Vision and Qwen. Confirm offloaded layers and identical runtime capabilities before attributing any speed change to the GPU. A four-prompt smoke test cannot qualify a device for automatic acceleration.
