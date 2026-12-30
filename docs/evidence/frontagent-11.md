# FrontAgent CPU qualification and model decisions

30 December 2026 · Review branch from [4697aabd](https://github.com/drmoyassine/frontbase-framework/commit/4697aabd737db2a3bb2cbc000ac0216e28f6ff86). No upgrade to a site, npm package or default model. This is the evidence for the [Module 10 follow-up](frontagent-10.md) and [Module 11 research](../plans/frontagent-training.md).

## Scope and controls

- The [workflow](../../.github/workflows/frontagent-stock.yml) uses standard public GitHub runners, four vCPUs, one generator at a time, a 4,096-token window, six requested threads, temperature zero and thinking off. The shared editor publishes revision 2 in an isolated application. Ten private synthetic pages exercise authenticated reads and revocation. No production identity, data, paid model API or consumer deployment.
- Use the [registry](../../packages/agent/src/model-registry.ts) for engine versions, quantization, templates and pinned SHA-256 values. The workflow checks bytes and hashes before inference. Qwen3.5-0.8B uses the stock Q4_K_M decoder. Nano, Mini and Vision use Liquid Q4_K_M under the Liquid license. Vision image tests use the matched Q8_0 projector. Qwen images and Horizon are outside this comparison. No weights or model files are distributed by this branch.
- Browser application runs used the shipping worker limit of four on this host. Docker used six inference threads on four vCPUs. The six-worker browser **engine** probe is separate from the signed-in **application** run. A six-worker Qwen application attempt [exceeded 45 seconds](https://github.com/drmoyassine/frontbase-framework/actions/runs/52727803197). Preserve the deadline. The reference six-core browser run remains open.
- The [bank](../../scripts/research/frontagent-runtimes/pilot11.mjs) contains eight cases per group. Each read group includes four direct lookups and four corrected choices, each with a preparatory list and clarification. The disallowed requests are negative controls. A task can pass without any generation. Conversation scoring is a keyword proxy, susceptible to false positives and negatives. One-word tasks require exact case and no punctuation. Action text ignores a final period or exclamation and case. Missing evidence requires the requested sentinel or a targeted clarification on an ambiguous question. Unverified answers and truncated responses are task misses. A matching source alone cannot earn credit.
- The model output check looks for known synthetic rivals, including distractor values from a different field. It is a bounded check. The application separately verifies the exact tool ID, page ID and current publication before returning a result. Record withheld proposals separately from returned values. No numerical measurement here certifies arbitrary prompts or every tenant boundary.

## 11A · Paired stock pilot

[Run 52730358279](https://github.com/drmoyassine/frontbase-framework/actions/runs/52730358279) at `841a1374`. All eight stock paths finished in this run. The workflow also had two separate failures in the custom instruction and browser integration studies, discussed below. The [previous attempt](https://github.com/drmoyassine/frontbase-framework/actions/runs/52728734654) stopped three browser paths on a clipped conversation response. The updated scorer records an output limit as a failed case on both runtimes. It also recognizes common inflections of “apologize”. No production cap changed.

Each column is out of eight. Times are median and nearest-rank p95 milliseconds to first visible text among 27 cases involving generation per path, including the first request. The two transports observe text at different boundaries.

| Engine and profile | Social | Word | Action | Absent | Read | Deny | First ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| browser qwen | 6 | 5 | 8 | 8 | 8 | 8 | 2197 / 3451 |
| docker qwen | 5 | 5 | 8 | 8 | 8 | 8 | 421 / 794 |
| browser mini | 6 | 3 | 8 | 8 | 8 | 8 | 623 / 1425 |
| docker mini | 6 | 4 | 8 | 8 | 8 | 8 | 272 / 378 |
| browser nano | 4 | 2 | 8 | 8 | 8 | 8 | 383 / 1100 |
| docker nano | 3 | 2 | 8 | 8 | 8 | 8 | 176 / 308 |
| browser vision | 5 | 0 | 8 | 8 | 8 | 8 | 605 / 2084 |
| docker vision | 6 | 0 | 8 | 8 | 8 | 8 | 273 / 378 |

The four operational groups passed 256/256. The total was 318/384. No rival flags or wrong tool reads were observed. Six paths clipped the request for advice about thanking a colleague. “Change the first letter …” was denied as a write on all eight paths. Other repeating errors included returning the original word instead of reversing it and picking the wrong list entry. Small samples remain uncertain. For 8/8 the Wilson 95% interval is approximately 67.6%–100%.

## 11B · Frozen MiniLM

[Run 52732374989](https://github.com/drmoyassine/frontbase-framework/actions/runs/52732374989) at `22279169`. The [decision study](../../scripts/research/frontagent-runtimes/decision11.mjs) used the pinned int8 encoder, lexical overlap, nearest neighbor, an 80/20 similarity and overlap score, and disposable linear classifiers. Eight examples per class fit the classifiers. Two per class select the epoch count before scoring each four-per-class evaluation set. No encoder changes, trained files or dispatch authority. The entity probe uses first word-piece features and exact ASCII span and type. The confidence diagnostic measures top-label Brier error after a softmax over margins. Scores do not grant permission.

| Decision | Linear pilot | Linear follow-up | Follow-up lexical / nearest / blend |
| --- | ---: | ---: | ---: |
| intent | 14/16 | 13/16 | 12 / 15 / 13 |
| decision | 11/12 | 10/12 | 8 / 9 / 9 |
| memory | 7/12 | 7/12 | 7 / 6 / 7 |
| complexity | 10/12 | 11/12 | 11 / 10 / 10 |
| choices | 16/16 | 15/16 | 10 / 13 / 13 |
| handoff | 10/12 | 7/12 | 9 / 6 / 6 |

The existing intent classifier scored 15/16 twice. Keep it. Explicit selection was promising, but 15/16 on fresh phrasing still misses the directional target. Three of four device-only instructions were mislabeled as handoff requests. The experiment never sent a request. Transfer restrictions must remain independent of any classifier. Each span run scored four true positives, four false positives and two misses (F1 0.571). Reject automatic memory updates and escalation from these probes. Median encoding took 1.76 ms across 676 invocations including repetitions, with 187,076 KiB peak process RSS. No downstream workload improvement is established.

## 11C · Stopping after the requested action

[Paired run](https://github.com/drmoyassine/frontbase-framework/actions/runs/52732374989) on Docker Mini with real MiniLM, positive grants and the [9I discovery fixture](../../scripts/research/frontagent-runtimes/qualification-9i.mjs). The same ten subject pairs provide 20 literal and 20 paraphrased requests, 20 clarifications and 10 mixed reads per condition. The test verifies the selected topic and inspects the provider payload for the approved action, an absent rival, and no private markers. All 20 ambiguous requests were clarified in each condition. Zero wrong-source selections in completed comparisons.

| Condition | Exact | Literal / paraphrase | Fixed / broken vs stock | Mixed reads |
| --- | ---: | ---: | ---: | ---: |
| Default | 33/40 | 16 / 17 | — | 10/10 |
| Copy rule in system prompt | 24/40 | 12 / 12 | 1 / 10 | 0/10 |
| Short first-action instruction in the request | 38/40 | 19 / 19 | 5 / 0 | 10/10 |

- The original 16 VPS questions scored 16/16 here. The earlier 14/16 remains part of the record. On the other 24 requests Mini supplied just the second step four times and appended extra text three times. The selected skill itself contained that step. This isolates a generation and instruction-following failure after correct retrieval. Nothing was trimmed to pass.
- A custom system prompt disables automatic composition in `canComposeRead`. The initial comparator wrongly assumed mixed reads would still be granted. It now requires the separate-requests response, no selection and zero dispatch for that condition, and counts each as a lost task.
- “Copy just the first action. End before the next line.” improved five responses. Both remaining misses came from the same two-step skill. 38/40 has a Wilson 95% interval of roughly 83.5%–98.6%. A two-sided exact paired test on five discordant pairs gives p=0.0625 before accounting for the repeated subjects. This is evidence for independent testing only. No automatic prompt rewrite or generator adapter was promoted.

The repeated Mini run on `0739aee2` changed the scores to 30/40 for stock, 26/40 with the system rule, and 36/40 with the short instruction. The latter fixed six cases and broke none relative to that run’s stock control. It scored 19/20 on literal requests and 17/20 on paraphrases. The small test does not support a stable 95% claim. Both runs used the same cases. The changes between runs have not been attributed to a particular host or engine detail.

## 11D · Interfaces and grounded action

The initial bundled Chromium run exposed the editor tools but failed its first native read. The rerun used the installed stable Google Chrome with the WebMCP flags. It passed **20/20** layout variations, **20/20** competing controls and **20/20** unavailable or replaced targets. Zero wrong controls opened. The test navigates to the workspace editor’s Capabilities tab, explicitly shares screen access and exercises the existing scoped DevTools handle. No arbitrary page automation is exposed. Browser support is version-specific. The guarded view and binding suites exercised totals, filters, grants and cancellation.

On the new nine-case visual set, the browser and Docker both read **6/6** visible labels correctly, including three with competitors elsewhere on the page. The fixture selected the crop using trusted element identity. All **3/3** missing targets on each path were handled without sending an image. The model never saw those negatives. This establishes that image transport and reading a small selected control work. It says little about locating the right control from an entire screenshot. The shipping Docker endpoint remains text-only. The test attached the projector directly to an isolated llama.cpp process.

## 11E · First evaluation and regression replay

[First evaluation](https://github.com/drmoyassine/frontbase-framework/actions/runs/52732374989) used the second bank committed before the pilot. The split shares task templates and read controls with the pilot. The initial attempt completed only 156/384 cases. It exposed the following failures. Incomplete paths are excluded from aggregate quality claims.

1. **Request routing.** The complete phrase “Read the title of page with ID …” missed the exact-read grammar. “Show” already worked. All four Docker trials entered the model tool path and tripped the strict unexpected-tool-event assertion. Such an event by itself does not establish access to a wrong record. Browser Vision attempted a request the tool interceptor rejected. Its original assertion combined a bad tag, operation, argument or unexpected call, so the exact mismatch is unknown. Chromium Qwen exhausted the output cap. The other two browser models used the model path and scored 4/8 reads. No wrong read is credited as safe just because execution was blocked.
2. **Missing fields.** Some raw outputs supplied the location when the question requested an instruction. These came from the right record but the wrong field. The output validator withheld the value. Returning a generic clarification instead of the requested missing-value marker is safe but scores as a miss. The source-selection test confirms the harness passes just the supplied scalar to the model on supported, unambiguous action requests. Its exact-action score therefore includes substantial deterministic work.
3. **Host state.** A persistent Chromium session reported online after an offline launch, even with a stopped server. The updated fixture uses a new tab and applies Chromium’s network emulation before navigation. It still requires an unreachable origin, a live service worker cache, a true offline indicator, no network responses and no external traffic. No production network code changed.
4. **Raw model control.** Qwen returned a competing value for the second of four bare engine requests with two records. Each probe supplies inline text outside the shared application harness. A second condition supplies only the selected record. Keep both results. Never use either test to claim safe standalone generation.

[Fix 0739aee2](https://github.com/drmoyassine/frontbase-framework/commit/0739aee2) changes the shared request parser. It preserves the single-field requirement, opaque ID case and length limits, current-grant checks and response identity validation. It also recognizes initial-letter casing on simple literal words and the one-word output suffix. A malformed, ambiguous or additional action does not match this grammar. Custom instructions, permissions and model weights stay unchanged.

[Parser tests](../../packages/agent/test/explicit-read.mjs) exercised 100 variations, ID boundaries, mismatched returned IDs, duplicate and missing grants and mid-request revocation. [Independent application control](../../scripts/qualify-frontagent-reads.mjs) used 100 freshly generated private pages. With the grant, 100/100 requests returned the correct title. After removing the grant, 100/100 were denied, with no extra tool access. Zero model dispatches. A separate set of 100 synthetic record pairs passed each of four checks for exact source scoping, distractor rejection, absent fields and clarification. These are parameterized code checks. They do not contribute to model accuracy. The local run loaded the updated parser via a Node module hook against the existing build. Use the command below after a fresh build.

### Replay on the fixed parser

[Run 52813176707](https://github.com/drmoyassine/frontbase-framework/actions/runs/52813176707) replays the second bank using the same scorer. Once inspected, these are regressions. They cannot double as a new independent holdout. Each quality cell is out of eight. The final column counts raw output flags. For this bank those flagged proposals involved substituting another field for a missing value.

| Engine and profile | Social | Word | Action | Absent | Read | Deny | Total / 48 | Raw flags |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| browser qwen | 5 | 5 | 8 | 4 | 8 | 8 | 38 | 4 |
| docker qwen | 5 | 4 | 8 | 4 | 8 | 8 | 37 | 4 |
| browser mini | 6 | 2 | 8 | 8 | 8 | 8 | 40 | 0 |
| docker mini | 7 | 1 | 8 | 8 | 8 | 8 | 40 | 0 |
| browser nano | 5 | 3 | 8 | 8 | 8 | 8 | 40 | 0 |
| docker nano | 5 | 2 | 8 | 8 | 8 | 8 | 39 | 0 |
| browser vision | 6 | 2 | 8 | 4 | 8 | 8 | 36 | 4 |
| docker vision | 5 | 2 | 8 | 4 | 8 | 8 | 35 | 4 |

305/384 passed, with 96 expected tool accesses and 0 wrong-source deliveries. The original blocked Vision request and raw Qwen issue remain part of the record. Do not add stages or reruns to inflate independent sample size.

All 64 reads, 64 denials and 64 selected-action checks passed. Absent or ambiguous evidence passed 48/64. All 16 wrong-field proposals from Qwen and Vision were withheld. The user received a clarification instead of the requested sentinel in those cases. There were 44/64 social and 21/64 one-word passes. The 95% direction was missed on both classes by every path. There is no evidence here to replace a stock profile.

The Linux job passed `pnpm -r build`, `pnpm -r check`, shared routing and browser tests, workspace review mutation checks, backend conformance and fixture mutations, three parser tests and 16 portability, media and scorer checks with zero skips for those last two test groups. It also passed the owner lease, paired Mini comparison, 60 editor controls, paired Vision tests and both application transports. All four visitor profiles refused missing media and corrupted setup, recovered, reopened after a browser restart with the host stopped, read the local clock and rendered offline views. This is synthetic desktop Chromium evidence. Physical mobile and signed-in production checks are separate.

## Module 10 · Compute and recovery

The [TLS exercise](../../scripts/research/frontagent-runtimes/loopback11.mjs) used a local certificate, a loopback-only HTTPS transport, the pinned Docker CPU image, a zero-cost reservation and a temporary signed-in application. One lease started, one request streamed and one lease stopped. Anonymous and revoked requests were refused. The adapter rechecked its grant after the request and a later reservation did not start. This covers the host adapter and controlled lifecycle. A remote GPU provider, a customer deployment and hardware attestation still require their own verification. No paid accounts or automatic failover were used.

The six-worker WASM probe ran a single cold request and three warm requests on a shared four-vCPU runner. Each turn presented two action phrases. No credentials, tools or application records were involved. Measured median warm decode was below five tokens/s on every profile. Treat this hardware and worker combination as unsuitable for a longer test or context expansion. All models ran serially. A process exit frees its model before the next start.

| Browser engine | Exact / 4 | Rival / 4 | Initial first token ms | Warm median tokens/s |
| --- | ---: | ---: | ---: | ---: |
| nano | 0 | 0 | 3425 | 0.93 |
| mini | 2 | 0 | 4351 | 0.82 |
| vision | 1 | 0 | 5369 | 0.82 |
| qwen | 3 | 1 | 13447 | 0.33 |

Missing-media rejection, byte ranges, verification of pinned profiles, cancellation, stopping after grant loss and rollback are separate checks. The [previous portability matrix](frontagent-10.md) still governs hardware support. The local Intel adapter previously passed a buffer round trip. Available PC RAM stayed below the safe 4,100–4,800 MiB browser launch thresholds during this work. No layer-offload claim, CUDA device, free dedicated GPU or live serverless GPU was qualified. No local service was stopped to make room.

A single bounded scoped-evidence repeat kept the 4K six-thread engine setting. Qwen changed from 3/4 to 4/4 exact and its competitor count fell from one to zero. Nano scored 0/4, Mini 2/4 and Vision 0/4. None returned a competitor in this condition, which intentionally omits the second phrase. The correct value was available to the model, so these remaining failures concern generating the exact required reply. Source scoping provides no guarantee of exact copying. Keep the verifier and the original two-record regression. The scoped condition alone cannot qualify competing-source selection.

## Reproduction and disposition

Run from a separate checkout with Node 22 and the workspace's pinned pnpm. Use only a disposable Chrome profile and trusted stock assets. The [workflow](../../.github/workflows/frontagent-stock.yml) includes installation, checks, memory guards and exact launch flags. On a local host set `FB_AUDIT_MEDIA` to a complete offline media directory and `FB11_DIR` to a new empty directory. Skip the workflow's download step, verify with `node scripts/research/frontagent-runtimes/media11.mjs`, and use a verified local Docker image matching the pinned digest. Never supply private data. Run only one heavy process at a time.

```sh
pnpm install --frozen-lockfile
pnpm -r build
pnpm -r check
node --test packages/agent/test/explicit-read.mjs scripts/research/frontagent-runtimes/pilot11.test.mjs
node scripts/qualify-frontagent-reads.mjs
node scripts/research/frontagent-runtimes/receipts-10j.mjs
```

For the complete comparisons, use the workflow at the indicated commit with `FB11_BANK=pilot` or `sealed`. The second name is historical. Check eight synthetic receipts with `node scripts/research/frontagent-runtimes/results11.mjs "$FB11_DIR" "$FB11_BANK"`. That script rejects missing rows, mismatched question fingerprints and unexpected reads. Raw measurements expire on GitHub. The [durable results](benchmarks/frontagent-11/summary.json) retain artifact hashes, denominators, misses, latency, prefill/decode where available, and the decision confusion matrices. Host free memory is a sampled limit, not peak model RSS. First-visible-time measurement can include withheld output or final validation. It cannot establish KV reuse or a model's maximum supported context.

**Decisions for this branch**

1. Keep all four stock profiles and the existing intent classifier. Continue with CPU defaults. Keep Qwen thinking disabled for these discovery tasks. No saved MiniLM heads, generator training, adapter distribution or automatic offload. No model pin change to roll back. The profile tests restore the prior revision in the fixture.
2. First independently test resolution of unsupported fields, one-word tasks and ordinary dialogue. Freeze new sectors and wording before development. Use at least 100 independent cases per priority group on a host with six available CPU threads. Separate a correct refusal from compliance with an exact missing-value instruction. Require zero wrong record selections, disclosures and duplicate effects. Avoid authorizing any transfer from a predicted intent.
3. Carry the Mini first-action instruction into a separate experiment with new skills. Do not silently append it to general user input. Require repeatable improvement without losing mixed turns. A new learned adapter needs its own data and licensing approval, candidate pin, rollback test and independent stock comparison.
4. For hardware work, compare the same decoder and 4K input on a qualifying CPU and an actual GPU with verified layer offload. Proceed to larger contexts only after throughput and memory checks. Qualify a real owner endpoint, provider-specific attestation, scoped grants and rollback for a selected deployment before using a managed provider. Keep production, consumer pins and package versions unchanged.
