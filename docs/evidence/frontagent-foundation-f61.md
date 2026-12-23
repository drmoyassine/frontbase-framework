# F6.1 · Shared runtime policy

Local implementation following [the plan](../plans/frontbase-agent-consolidation.md#f61--unified-harness-parity). Integration base `644f139b` contains the planning commit `6567fb40` and main through `fca9cacc`. Module 4 and release work stay on hold.

## First divergence and ownership

[The original replay](frontagent-foundation-f6.md#why-missing-information-differed-in-f5) isolated a prompt substitution after routing. The historical [2K.4 browser prompt](../../scripts/research/frontagent-workspace/legacy-conversation.mjs) is now confined to the research fixtures. The saved starter includes a workspace identity, instructions about clarification and a write policy. Removing it made some responses shorter while discarding the author's instructions. An editor revision must survive a host switch.

| Decision | Owner and evidence |
| --- | --- |
| Revision, branch, history, grants, eligible skills, live context, deadline | [Turn resolution](../../packages/agent/src/control-plane/workspace-resolution.ts) takes authorized inputs from the device or server. [Routing](../../packages/agent/src/control-plane/workspace-routing.ts) still has zero-generation answers, clarifications, cancellations and review requests. Device-local retrieval and server search can supply different candidates. Roles, clock and memory require the corresponding authority at the destination. |
| Effective instructions | The full stored prompt survives on both paths. A fixed field-format reminder is eligible for standalone starter Smart requests with an explicit missing-value format and no tools, skills or injected context. It contains no question or answer text. Other profiles keep their own instructions. Browser Studio reports the source, requested and effective tool format and template owner. The provider's private rendered prompt remains opaque. |
| Execution and transport | [Shared loop](../../packages/agent/src/workspace-turn.ts) counts passes and calls, dispatches, enforces the final answer pass and blocks oversized results. The [text adapter](../../packages/console/src/components/agent/workspaceTextCompletion.ts) only converts one browser completion to/from the shared stream. Hosted models retain native tool formatting. Host permission checks, transient read retries, decoded token counts and provider cancellation are separate responsibilities. No client routing choice grants server access. |
| Public agents | [Public policy](../../packages/agent/src/control-plane/visitor-turn.ts) projects the public persona, one direct pass, no model-callable tools, up to 30 messages, 384 output tokens and a 90-second limit. Only a granted clock and a complete clock request permit time grounding. A clock read uses the current question alone. The [Docker stream](../../packages/backend/src/api/routes/visitor-harness.ts) checks the published profile again and releases text only. Remote visitors stay unsupported. Raw API and MCP routes remain client-managed. |

## Iterations and interpretation

Synthetic local sign-ins, disposable pages, no production data. Docker used the pinned Qwen3.5-0.8B Q4_K_M, 4,096 tokens, six CPU threads, temperature zero, a 96-token reply cap and 128 MiB server prompt cache. Workers AI used the configured Gemma model. Its scheduler, actual threads, tokenizer and internal formatting are unavailable.

- A generic reminder added to the full prompt still allowed an invented venue. On the small second pilot a strict output-format instruction returned the expected six missing markers and six supplied labels. This was a development set.
- On eight new pairs with changed fields and fallback words the same instruction returned 8/8 missing markers on Docker but 0/8 supplied values. Workers AI returned 8/8 missing and 7/8 supplied. Rewording the instruction to prioritize positive evidence raised Docker to 2/8 supplied exact, 3/8 after case and formatting normalization. The RAM guard stopped the next variant. These are pre-fix numbers.
- A correct abstention score alone would hide an assistant that repeats every fallback. [The paired bank](../../scripts/research/frontagent-runtimes/f61-evidence.mjs) reports supplied and missing questions separately, including how many reached a model. Explicit unambiguous scalar declarations can be copied under the existing Smart inline read policy. Repeated keys or competing records require clarification. A lookup miss alone does not establish that information is missing. Free-form requests continue through inference. Exact answers from a literal lookup receive no model-quality credit.
- Reference mentions flag a reply for review. Some answers legitimately cite the record while acknowledging that data is missing. Using the reference as the requested value, dispatching a different record, unauthorized release and a formatting miss are different errors. Synthetic variants reuse sentence patterns. A perfect count on those patterns does not establish general language accuracy.


## Reproduction and results

Use the [isolated runtime drivers](../../scripts/research/frontagent-runtimes) with compiled packages. Set `FRONTAGENT_F61` to the number of pairs and `FRONTAGENT_F61_SEED` to the first case number. Use `FRONTAGENT_PILOT=1` and `--pilot` for two workspace repetitions. `FRONTAGENT_F5_CACHE_MIB=128` bounds the isolated Docker prompt cache. `FRONTAGENT_F61_TEMPLATE` points to a disposable file for synthetic template inputs only.

- `node scripts/research/frontagent-runtimes/f61-parity.mjs` completed the browser bridge to hosted request comparisons, including a two-pass tool loop with a real authorized read of a disposable record. Each side dispatched once. The final messages, history, tool schemas, choice, generation controls and result agreed. Tests also cover changing a draft, publishing and rolling back, unavailable grants, output redaction and a removed public profile. The model stream in this check is simulated. [Contracts CI](../../.github/workflows/contracts.yml) now includes this check and the device, text tool and visitor tests.
- Each simulated hosted route passed 100/100 each on supplied, missing, ambiguous and conflicting rows without wrong-source dispatch. The shared [workspace replay](../../scripts/research/frontagent-runtimes/f5-workspace.mjs) passed 100/100 in each of 12 existing buckets, with 700 reads across 1,900 requests. Median 9.2 ms, p95 48.7 ms. These numbers measure the routes, not a language model.
- A fresh Chrome process on an isolated local origin reopened a prepared Nano visitor with the origin disconnected. It recovered the conversation, generated a new reply, replayed a lost acknowledgement, isolated the second account and respected opt-out on reload. Minimum free RAM in this run was 2,505 MiB. The test demonstrates clock availability and recovery, without grading the generated date. Preparing a public visitor for the clock alone now avoids a redundant MiniLM download. Workspace discovery and SDK tools retain MiniLM.

### Separating lookups from generation

In the next trial, the published base, missing-value instruction and eight new pairs (seed 109) were identical on all four browser profiles. All eight **supplied** values per profile were copied inline. Model-only exact missing markers were 0/8 Nano, 6/8 Mini, 0/8 Vision and 6/8 Qwen. Mini emitted the parcel reference for the zone. Qwen returned references for the key and group. A refusal or a correct marker inside a sentence can miss exact scoring without being an ID substitution.

The next revision allows Smart to use the specified fallback only for a complete standalone declaration consisting solely of a record locator and a distinct field request. It needs the original untrimmed one-message input, the default eligible revision, no cursor, no linked memory or live context, and an explicit scalar fallback. Free prose, a follow-up containing prior evidence, extra fields requiring interpretation and possible ID aliases cannot trigger this shortcut. The [regression](../../scripts/research/frontagent-runtimes/f61-parity.mjs) covers the parcel-zone failure and a follow-up with an earlier zone.

For the structured rows the driver varies record ID, field, value, position and fallback. The separate prose pairs require a model pass. The same data is used across profiles. Run `FRONTAGENT_F61=100`, `FRONTAGENT_F61_SEED=734`, `FRONTAGENT_F61_PROSE=8` for both banks. The prose bank uses seed 834. The browser command is `node --expose-gc scripts/test-frontagent-profiles.mjs <media> --catalog --system1 --runtimes <profile>`. For the two hosted paths use `node scripts/research/frontagent-runtimes/hosted.mjs <docker|remote> --pilot`. Supply the approved local model path via Q_STOCK or a remote AI-only configuration via FRONTAGENT_AI_CONFIG.

| Before the final output check | Supplied, lookup | Missing, lookup | Supplied, prose exact | Missing, prose exact |
| --- | ---: | ---: | ---: | ---: |
| Browser Nano | 100/100 | 100/100 | 0/8 | 4/8 |
| Browser Mini | 100/100 | 100/100 | 2/8 | 5/8 |
| Browser Vision, text | 100/100 | 100/100 | 6/8 | 3/8 |
| Workers AI Gemma | 100/100 | 100/100 | 8/8 | 8/8 |

All four passed two runs in each of the nine routing categories with the disposable workspace, including selection, cancellation, correction and permission checks. These are small live-inference pilots. The 100-per-category workspace replay uses a test provider. The full independent per-category F7 matrix remains outstanding.

The catalog test initially expected the retired prompt and then hit an unimplemented verification endpoint in its fixture. The test now asserts the exact published system text and checks the tag against the read-enabled fixture. Neither change weakens production access. The first complete 93-turn run scored 93/93 dispatch decisions, yet Nano returned raw tool syntax in two ordinary responses without making any call. Across the prose pairs, a real wrong-value substitution occurred on **each** LFM. These are failure cases even when route selection passes.

[Model output handling](../../packages/agent/src/workspace-output.ts) checks for a leading tool protocol marker across token boundaries. SDK tool requests still follow the normal authorized execution path. For a short starter field request that explicitly restricts the answer to supplied evidence, a reference and a different requested field, the output check holds the short answer until it can reject the locator or unsupported text. An explicit request for the ID itself remains possible. Contiguous text is a necessary check here, and cannot prove semantic attribution. An unverified reply gets an explanation and **no accuracy credit**. Ordinary replies stream as before.

### F6.1 paired rerun

Six serial runs on the same synthetic cases. Browser profiles used 4,096 tokens and six wllama compute threads. The model rows here count only prose answers, including failures. Medians combine the 16 prose requests and round milliseconds. The first visible text for a checked scalar usually arrives at completion. These timings include cold starts and host variability. They are unsuitable for hardware comparisons. SDK text deltas for ordinary replies continue to stream.

| Profile | Supplied lookup | Missing lookup | Supplied prose | Missing prose | Withheld prose | Median first / total ms | Minimum free MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Browser Nano | 100/100 | 100/100 | 0/8 | 4/8 | 5 | 632 / 633 | 3,370 |
| Browser Mini | 100/100 | 100/100 | 2/8 | 5/8 | 3 | 1,079 / 1,082 | 3,294 |
| Browser Vision, text | 100/100 | 100/100 | 6/8 | 3/8 | 6 | 1,048 / 1,050 | 3,266 |
| Browser Qwen | 100/100 | 100/100 | 1/8 | 8/8 | 0 | 2,063 / 2,065 | 2,413 |
| Docker Qwen | 100/100 | 100/100 | 1/8 | 8/8 | 0 | 499 / 502 | 3,451 |
| Workers AI Gemma | 100/100 | 100/100 | 8/8 | 8/8 | 0 | 701 / 704 | 4,156 |

No delivered reference substitutions on the rerun. There were 14 withheld replies and 28 incorrect fallback answers across 96 prose turns. On this sample the guard stopped unsupported text, without improving exact extraction. A single literal that appears elsewhere in a record could still be misattributed. This check cannot establish the source of arbitrary language. Browser and Docker Qwen both suppressed seven supplied fields, returning the user's fallback instead. Remote generation used the real Workers AI binding with the disposable application. No production site changed.

Browser and Docker Qwen agreed on 216/216 answer strings, of which 200 were zero-generation lookups. Model template metadata SHA-256 was `7f0e529032c25183bcd66c7f238da2d377f43be754a94e2725a58c4e16d2ed67`. The [template probe](../../scripts/research/frontagent-runtimes/f61-template.mjs) asked the isolated Docker server to render plain, thinking, tool and tool-result requests, then tokenized those strings with both runtimes. The four ID sequences matched (72, 70, 308 and 342 tokens). This verifies the shared tokenizer inputs. It does not independently observe wllama's internal rendering of every request. The Docker run used zero polling in the test server to save CPU. All synthetic records, prompts and generated text stayed out of product diagnostics.

Nine two-case routing categories passed on each runtime, including cancellation, corrections and an ambiguous source. Oversized requests, stale access, rollback and streaming were exercised separately. Docker's public visitor streamed a reply. Cancelling a hosted stream reached Docker's upstream signal. The remote client stream closed, with no confirmation that Workers AI stopped its internal computation. Remote-only deployments rejected the Docker visitor. Browser visitor verification used an isolated local origin. No physical device or deployed-host claims follow from these checks.

### Prompt-only follow-up

The [raw Docker pilot](../../scripts/research/frontagent-runtimes/f61-pilot.mjs) changes just the last reminder on a fixed Direct packet. It bypasses the product's reply checks. These exploratory results are separate from the harness runs.

| Reminder | Supplied exact | Missing exact |
| --- | ---: | ---: |
| Field format v1 | 1/8 | 8/8 |
| Explicit locator distinction | 3/8 | 8/8 |
| Two demonstrations | 7/8 | 6/8 |
| Copy from evidence and answer in one word | 6/8 | 8/8 |

With `FRONTAGENT_F61_PROSE=8` and `FRONTAGENT_F61_HOLDOUT=1` the same driver then used 12 fresh pairs with new sentence structures, six single-word and six multiword values. The current reminder scored 1/12 supplied, 12/12 missing, zero reference substitutions. The one-word variant scored 1/12 and 9/12, and a variant allowing multiple words scored 2/12 and 9/12. Both alternatives used the record locator for three missing answers. No variant replaces the current reminder. The remaining problem is false abstention on valid evidence, not a reason to keep specializing the router for a test phrase.

### Verification and next gate

- The final 93-turn catalog repeat passed 21/21 requested tool calls and 72/72 no-call decisions. Zero unexpected calls or exposed raw tool markers. The two earlier Nano tool strings became visible failure notices. This is a dispatch result, not 93 correct natural-language replies.
- A post-build isolated Nano visitor restarted disconnected, used six threads, answered a clock request, recovered notes and chat, synced with acknowledgement loss, kept accounts separate and persisted the opt-out. Minimum sampled free RAM 3,153 MiB.
- Serial `pnpm -r --workspace-concurrency=1 check` and `build` passed. The tracked Vercel function and fresh build matched byte for byte. An earlier build started before the updated shared declarations were ready and failed on the new standalone-record option. The agent package was rebuilt before the clean sequence. 354 console tests passed before the final stream check. Afterward the 56 directly affected console tests, agent test command, browser/hosted parity check, workspace profile tests and both simulated settings matrices passed.
- Security, auth guard (4/4) and tenant matrix (175/175 with 39 tables) passed. Backend conformance measured 252 of 334 operations with zero divergences. The fixture mutation gate detected all four changes, returned to green after each restoration and confirmed the original file hash. 31 external limitations, 50 expected refusals and one blocked fixture remain separate from the measured set.

**F7 remains on hold.** The next comparison should test retrieval and abstention independently on new prose with single and multiword values. Use an unchanged revision, include wrong-source competitors, and require separate scoring of values, abstentions, refusals and disclosures. The 95% directional goal remains unmet on free text. Rerun the full independent categories and the merged-candidate gates before handoff. Hosted CI, deployment, physical devices and release were outside this local run.
