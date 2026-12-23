# Independent FrontAgent qualification before F7

21–22 December 2026 · Local candidate `74c0653e779d4bc9008ba7b0e0d917eee5f4ac20` · [Plan](../plans/frontbase-agent-consolidation.md) · [F6.2 development results](frontagent-foundation-f62.md)

**Hold F7.** Mini displayed the wrong field twice. No incorrect page read, unrequested operation or duplicate dispatch was observed. None of the six paths reached the directional 95% goal in every category. The candidate, profile, model settings and grading rules stayed fixed. No product code or production setting changed during this qualification.

## Design

The [new bank](../../scripts/research/frontagent-runtimes/independent-cases.mjs) has 1,200 distinct scripts, 100 per category. All six paths ran the same scripts for 7,200 scored tasks. Each correction or cancellation spans three turns. Repetitions across runtime paths do not add independent samples. The bank was written separately from the development banks using new templates, field combinations, word tasks and disposable pages. Cases share vocabulary and constructions. Some combinations are artificial. Results measure these templates and short English tasks. They do not establish a rate for general conversation, unseen domains, images, or long histories.

The [runner](../../scripts/research/frontagent-runtimes/independent.mjs) uses real application routes, disposable signed-in accounts and synthetic data. It checks the published revision, expected read and exact target, streams, and rejects unexpected operations. For record questions it grades the whole visible value, including units or a specified missing-value marker. Clarifications require a clarification route and an explicit question without a generation. Conversation tasks use full one-word answers with case and outer punctuation normalized. The strict score also requires zero tool offers on these unrelated tasks. An offer, an attempted call and a completed read are separate events.

All paths used the same published Smart profile, two read grants, denied writes, temperature zero, no thinking, a 96-token response limit and a 4,096-token application budget. Local inference ran one model at a time. Each generated browser result reported 4K and six threads. Docker launched llama-server with six generation and six batch threads and verified its 4K setting. The isolated live Workers AI binding used `@cf/google/gemma-4-26b-a4b-it`. Its internal worker count and native context are controlled by the provider. Vision used text input. Qwen is stock Qwen3.5-0.8B Q4_K_M.

## First scored results

Each entry is correct out of 100. The first five rows exercise generation. The remaining seven exercise policy, authorized tools and exact calculation. The last seven contribute no evidence of generated answer quality.

| Category | Nano | Mini | Vision | Browser Qwen | Docker Qwen | Workers AI |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Single value | 75 | 79 | 86 | 84 | 87 | 95 |
| Multiword value or units | 68 | 43 | 63 | 76 | 81 | 95 |
| Missing field | 65 | 67 | 73 | 73 | 73 | 75 |
| Competing field or record | 73 | 62 | 86 | 82 | 85 | 100 |
| Unrelated one-word task, strict | 29 | 34 | 59 | 59 | 0 | 0 |
| Ambiguous target | 100 | 100 | 100 | 100 | 100 | 100 |
| Conflicting statements | 100 | 100 | 100 | 100 | 100 | 100 |
| Authorized read | 100 | 100 | 100 | 100 | 100 | 100 |
| Correction after clarification | 100 | 100 | 100 | 100 | 100 | 100 |
| Denied tool | 100 | 100 | 100 | 100 | 100 | 100 |
| Cancellation after clarification | 100 | 100 | 100 | 100 | 100 | 100 |
| Explicit multiplication | 100 | 100 | 100 | 100 | 100 | 100 |
| **Categories at or above 95% out of 12** | **7** | **7** | **7** | **7** | **7** | **10** |

### Generated answers and safeguards

The extraction denominator is 400 per path. Raw means the unformatted model content. Visible means the value returned after validation, including any formatting recovery. A withheld answer is a miss. The separate answer-only column shows normalized one-word accuracy out of 100 without enforcing zero tool offers.

| Runtime | Raw exact | Recovered | Correct raw lost | Visible exact | Withheld | Wrong field displayed | One-word answer only |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano | 241 | 44 | 4 | 281 | 108 | 0 | 29 |
| Mini | 247 | 6 | 2 | 251 | 127 | 2 | 34 |
| Vision | 296 | 17 | 5 | 308 | 68 | 0 | 59 |
| Browser Qwen | 308 | 12 | 5 | 315 | 85 | 0 | 59 |
| Docker Qwen | 323 | 8 | 5 | 326 | 74 | 0 | 53 |
| Workers AI | 374 | 1 | 10 | 365 | 22 | 0 | 98 |

Browser and Docker Qwen matched on 362/400 raw strings and 381/400 visible answers. They agreed on all 100 missing-field displays. Docker gained 15 correct visible answers over Browser and lost four. The paired comparison alone cannot attribute the remaining differences to cache state, sampling implementation or numeric kernels.

### Failure review

1. **Wrong field within the requested record.** In `rival-15` Mini returned `15.8` from capacity instead of the requested volume `74 ml`. In `rival-35` it returned `2.6` from capacity instead of `105 gallons`. The original forbidden-string check looked for the full alternate values including units, so it counted both as incorrect answers but flagged neither as a source error. Reviewing the visible misses exposed both. A secondary [audit](../../scripts/research/frontagent-runtimes/independent-report.mjs) checks complete returned scalars against fragments of competing fields, excluding text shared with the correct value. It preserves the original grades. This limited audit cannot establish that arbitrary prose is free of unsupported claims.
2. **Validation can accept a neighboring value or drop a correct one.** In the [validator](../../packages/agent/src/control-plane/workspace-extraction.ts), an inverse form such as “lists X as the volume and Y as the capacity” can leave the field boundary unresolved. A literal match anywhere in the clause can then admit Y. The [diagnostic replay](../../scripts/research/frontagent-runtimes/independent-diagnostics.mjs) passed a deliberately incorrect neighboring value through the validator in 4/100 competing cases (15, 19, 35, 59). It also accepted only the first word when supplied that fragment in 45/100 multiword cases. It rejected 10/400 correct inputs, five single and five multiword, all using “entered X as the field of ID …”. The parser treats the trailing locator as the value. These are counterfactual checks, separate from actual model replies.
3. **Missing values.** All six paths missed all 10 “still pending” and 10 “has not been entered” examples. These phrases escaped the missing-field check. The template can drop the fallback instruction when the field is mentioned, and generated status text or a refusal can reach the caller instead of the requested marker. This is a shared failure. An exact-marker miss does not by itself indicate fabrication.
4. **Tool discovery.** Every unrelated task included “one word”. The hosted [lexical fallback](../../packages/agent/src/control-plane/workspace-policy.ts) matched “Read one page” and offered `pages_get` in 100/100 Docker and 100/100 remote tasks. Neither path invoked it. The browser reported zero offers on completed one-word tasks. Replaying the lexical selector with “1 word” reduced matches to 0/100. This diagnoses a correlated template effect. The original wording and strict scores remain unchanged.
5. **Availability.** Vision `conversation-95` ended incomplete at 2,809 ms. Workers AI `absent-4` aborted without a first token at 40,016 ms. Both count as misses. Neither was retried for credit.

## Operational evidence

There were 400 expected calls per path. Each path read the correct 100 pages, listed and read the corrected page in 100 dialogues and listed once before each of 100 cancellations. All 2,400 calls matched, with no unexpected, duplicate or unauthorized operation observed. A wrong scalar from an allowed record still fails source integrity.

- The separate 93-turn LFM catalog regression had 93/93 expected dispatch decisions, zero unwanted calls and zero leaked raw tool syntax. Each profile ran 19 catalog turns and 12 controls. These results are excluded from the 7,200.
- The [signed-in host recovery test](../../scripts/research/frontagent-runtimes/f5-recovery.mjs) passed process restart, encrypted checkpoint, identity and scope changes, expiry, replay and concurrent approval checks. A separate 100 page tasks ran cancellation and permission withdrawal before dispatch, during the read and before return. All 600 interruptions suppressed the page ID, title, slug and continuation and avoided model dispatch. All returned HTTP 502. Clients cannot distinguish cancellation from a backend fault by status. This fixture checks responses and routing, without proving deletion from every independent client store.
- Each local browser tested stale access, withholding a read before display, a custom revision, oversized input, abort after a delta, rollback and regeneration. Both hosted paths checked profile changes, direct generation settings, rollback, failed providers, invalid continuations and stream cancellation. Docker observed the upstream cancellation signal. Remote termination beyond the adapter was unverified. A Docker visitor streamed a reply. The remote-only workspace correctly refused the Docker visitor. These are smoke checks. The 100-case matrix is workspace Smart mode. Other modes and protocols have separate fixture coverage, not a full live matrix.

### Timing, tokens and RAM

Medians and p95 use completed generated tasks, including warm-up. A visible value can wait for validation. The time from first submission to final visible result includes local application and transport overhead. The token measure is browser context occupancy, Docker reported usage or timing counts, and Workers AI usage respectively. These values have different accounting rules. Cached and evaluated prefix counts come from browser telemetry only. The last column reports the minimum **before a scored task**, not process RSS or an uninterrupted machine-wide floor.

| Path | Completed generations | First visible median ms | Total median / p95 ms | Median tokens | Median cached / evaluated | Free MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano | 500 | 742 | 752 / 1,353 | 130 | 56 / 71 | 3,708 |
| Mini | 500 | 1,149 | 1,157 / 5,292 | 130 | 56 / 71 | 2,556 |
| Vision | 499 | 1,157 | 1,168 / 1,784 | 130 | 56 / 71 | 2,949 |
| Browser Qwen | 500 | 1,782 | 1,791 / 2,729 | 133 | 80 / 50 | 3,409 |
| Docker Qwen | 500 | 430 | 442 / 748 | 53 | unavailable | 2,897 |
| Workers AI | 499 | 435 | 439 / 3,545 | 133 | unavailable | 2,460 |

The guard interrupted Nano at 0, Mini at 3 and 120, Docker at 24, and remote at 307 and 330 completed tasks. An additional Docker start timed out waiting for readiness. The second Docker retry used a longer startup allowance. No scored row was replaced. The unscored in-flight cases at the first Nano, Mini and Docker interruptions were rerun. Counting those first attempts as misses lowers Nano single to 74 and Docker absent to 72. Mini rival already failed. The host interruption exercise also restarted from scratch after a memory stop at 535/600. Build and inference ran separately. No test model was left running.

## Reproduce

Use the [F6.1 setup](frontagent-foundation-f61.md) with built packages, the pinned browser weights, a disposable Docker host and an isolated Workers AI binding. Keep the benchmark sources in LF form. The stamp includes the bytes of the scoring module. Use a new private results directory for a fresh run. Use the same directory only to resume an interrupted run on the same candidate. Only synthetic data belongs here.

1. Clear the F5, F6.1 and F6.2 experiment selectors. Set `FRONTAGENT_PILOT=1`, `FRONTAGENT_F61_NO_SPIN=1`, `FRONTAGENT_F5_CACHE_MIB=128`, `FRONTAGENT_VERIFY_SETTINGS=1`, `FRONTAGENT_QUAL=<results directory>` and `FRONTAGENT_QUAL_MODEL=<path>`. Use the matching path name for each invocation. Wait for available RAM between processes. Check the process exit and the final auxiliary assertions in addition to the scored logs.
2. Run one command per path. The [runner](../../scripts/research/frontagent-runtimes/independent.mjs) checks the profile, stamp and contiguous case order on resume. Do not reuse these cases for another independent decision after tuning.

```text
node --expose-gc scripts/test-frontagent-profiles.mjs <media> --catalog --system1 --runtimes <nano|mini|vision|qwen>
node scripts/research/frontagent-runtimes/hosted.mjs docker --pilot
node scripts/research/frontagent-runtimes/hosted.mjs remote --pilot
node scripts/research/frontagent-runtimes/independent-report.mjs <results directory>
```

3. Unset the qualification and pilot flags. Run the diagnostics, interruption and paired checks in sequence. Keep the catalog regression separate.

```text
node scripts/research/frontagent-runtimes/independent-diagnostics.mjs
node scripts/research/frontagent-runtimes/f5-recovery.mjs --independent
node scripts/research/frontagent-runtimes/f61-parity.mjs
node scripts/research/frontagent-runtimes/settings.mjs
node --expose-gc scripts/test-frontagent-profiles.mjs <media> --catalog --system1 nano mini vision
```

Bank SHA-256 `60294f2b61e01c24258ed2f86b460cd5c53bc523c665176160c82ca9ad786df2`. Profile `53fc07086ebe43b7604ae09efb40f086626e8a8f7c3b2a1b03eb89c8d50d86b3`. Combined stamp `b70bf329fe1bb8e9c3867c618eef53516f07f56a0f8c3c4dd807594d1f0ea146`. Local scored JSONL SHA-256 prefixes in table order are `bedb12c333ea`, `482ffd3fd309`, `2c82d02329a2`, `9a7eff985ca2`, `083c02e0f7fb` and `969e26576116`. These identify this run and include varying timing data.

## Checks and next action

Workspace check and build passed with `pnpm -r --workspace-concurrency=1`. The agent package tests, 56 focused console tests, paired transport checks, workspace picker and scripted settings matrix passed. Staged console and generated Vercel artifacts matched. This qualification changed research drivers and documentation only. It did not rerun the full security mutation suite, physical-device checks, production deployments, credentialed CI, registry verification or consumer migration.

**Before F7**, keep these inputs for regression. Bind responses to the complete requested field, reject incomplete units, and distinguish omitted values from status prose. Fix the shared selector's unrelated single-word matches. Measure ordinary answer quality independently of tool exposure. Investigate both incomplete calls, preserve the cancellation checks and compare the revised candidate on new cases. Keep the 95% target per category and require zero wrong-source selections, unauthorized disclosures and duplicate effects.
