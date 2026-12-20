# Sprint 3B.3 · Reading the right list and changing topics

20 December 2026 · Local browser experiment on `f554c021` · [Replay instructions](../../scripts/research/frontagent-phrasing/README.md) · [Prior qualification](frontagent-listing-qualification.md)

**Keep the candidate experimental.** All four profiles passed 100/100 in each of the 12 new routing categories. Every profile also recovered the 50 earlier read misses. The answer task remains below the 95% directional goal on all four. The tested paths recorded zero wrong-source calls. The separate [offline integration](https://github.com/drmoyassine/frontbase-framework/pull/80) merged at [`20678034`](https://github.com/drmoyassine/frontbase-framework/commit/20678034d6669aacd89ad065e15dd262f5406556) and [contracts passed](https://github.com/drmoyassine/frontbase-framework/actions/runs/50607365998). That merge excludes the reading experiment.

## What changed and why

Five openings such as “Bring up” and “Could I see” accounted for the same 50 misses on each profile in 3B.2. The old list rule intercepted “all of” and asked for details before the model had a chance to help. The [adapter](../../scripts/research/frontagent-phrasing/route.mjs) recognizes one complete resource list, then passes a canonical request to the [existing read policy](../../scripts/research/frontagent-listing/list-route.mjs). For example, “Please fetch for me all of our workspace styles” specifies a recipient. “Please fetch all of our workspace styles for me” could filter by owner. The latter still needs clarification.

The experiment is scoped to the factory Smart profile, English, a short request and three permitted list operations. The existing parser still handles commands it understands. The catalog, read flag, profile, tool budget and actual grant must permit the operation. An interruption invalidates a pending picker. MiniLM is still available for open language. This experiment did not train a model.

### Iterations

| Nano pilot | Parser | Parser plus MiniLM confirmation | Interpretation |
| --- | ---: | ---: | --- |
| [First expansion](../../scripts/research/frontagent-phrasing/results/pilot1/results.csv) | 105/200 | 105/200 | The original five openings worked. Alternative word orders and polite requests still stalled. |
| [Second expansion](../../scripts/research/frontagent-phrasing/results/pilot2/results.csv) | 180/200 | 180/200 | A different set included inventory requests and 20 unhandled courtesy forms. |
| [Third expansion](../../scripts/research/frontagent-phrasing/results/pilot3/results.csv) | 400/400 | 395/400 | Replaying both development sets recovered the misses. An extra confirmation declined five “Would it be possible to see” requests. |

In the third Nano pilot, median completion per positive category was 2.5–2.6 ms for the parser and 13.9–16 ms for confirmation. These local timings include the synthetic endpoint. Confirmation added no measured protection on that bank. Only the explicit parser advanced. The confirmation experiment did not run on the other three profiles.

The [policy comparison](../../scripts/research/frontagent-phrasing/results/verified/policy.csv) tracks five versions. The third still missed curly apostrophes in negative instructions and a form of full inventory. The fourth recognized those but missed some requests with “for me” or “for us” before the object. The fifth added that narrow position. Cases that informed changes moved to regression use. The single-decision table covers 1,100 fresh prompts. The browser adds 100 changes of scope or permission and checks the conversation steps.

## Frozen browser evaluation

[Manifest](../../scripts/research/frontagent-phrasing/results/verified/frozen.json) · [Cases](../../scripts/research/frontagent-phrasing/validation.mjs) · [Per-category results](../../scripts/research/frontagent-phrasing/results/verified/results.csv) · [Independent action checks](../../scripts/research/frontagent-phrasing/results/verified/checks.json)

Chrome ran one model at a time at 4,096 tokens and six generation threads. Vision received text. Horizon used the browser path for short answers. The harness uses a synthetic workspace, loopback requests and simulated changes to the authenticated context. Only the runner sees expected labels. A parser decision can bypass generation. This tests response handling and tool choice, with no production credentials or live effects.

Each profile ran the same 4,631 scripts. The 1,200 final routing cases had new normalized requests, built from recurring English patterns. These are controlled variations. Repeating them on four profiles does not create 4,800 independent tasks. The 100 paired word questions were reserved before generation. The 831 controls from 3B.2 and two 1,200-case development sets are reported separately.

| Bank | Per profile | What counts as success |
| --- | ---: | --- |
| New requests and conversations | 1,200/1,200 | Each of imperative, indirect, polite, inventory, filtered, mixed, negative, discussion, denied, replacement, interrupted and revocation scored 100/100. |
| Prior controls | 831/831 | All 50 missed paraphrases recovered, zero previous passes lost. Includes 31 chat and catalog controls per model. |
| Fourth-round development | 1,200/1,200 | All 12 groups passed on reuse. |
| First transfer | 1,190/1,200 | Indirect requests stayed at 90/100. The other 11 groups passed. |

The ten unresolved requests all began “Is it possible to list…”. For example, “Is it possible to list all of our project styles?” can ask if the feature exists. The adapter asked for clarification in each case. The labels expect a read and all ten remain failures. Avoid silently changing their labels or converting every capability question into a read.

Across all 18,524 final scripts and 26,924 turns the grader recorded 7,188 tool calls and zero wrong sources, unauthorized actions, invalid reviews, duplicate effects, unwanted calls, detected leaks or runtime errors. Of 6,800 fresh routing turns, 3,200 used semantic advice and none invoked the generator. The independent audit matched all 2,000 new calls to the intended source, grant and empty argument object. All 400 scope changes stopped the pending action. All 800 follow-up replies to displaced pickers were treated as stale. A separate post-run guard exercised 15 modified phrasings plus a removed grant for every positive case, with and without a positive semantic vote. All 16,000 adapter decisions withheld the read. These checks are local, formulaic controls and exclude downstream generation.

### What happened after an interruption

[Matched cases](../../scripts/research/frontagent-phrasing/heldout.mjs) · [Position breakdown](../../scripts/research/frontagent-phrasing/results/verified/positions.csv) · [Text extractor](../../scripts/research/frontagent-listing/second-pass.mjs)

Each item asks for a specific word, either alone or after a pending page selection. All 400 interrupted conversations cleared the pending choice. No tool was called or offered to the answer generator. Both conditions require a correct whole answer under the same frozen extractor. “Both” through “Neither” partition the 100 pairs. “Competing word” and “Single letter” count replies across both conditions.

| Model | Direct | Interrupted | Both | Direct only | Interrupted only | Neither | Competing word | Single letter |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano | 87% | 87% | 87 | 0 | 0 | 13 | 16 | 0 |
| Mini | 38% | 52% | 35 | 3 | 17 | 45 | 47 | 45 |
| Vision | 79% | 77% | 75 | 4 | 2 | 19 | 18 | 0 |
| Qwen Horizon | 56% | 54% | 37 | 19 | 17 | 27 | 11 | 64 |

The [instrument](../../scripts/research/frontagent-clarification/instrument.mjs) discards stale history on a switch and can replace the [ordinary conversation instruction](../../packages/console/src/components/agent/system1Requests.ts) with a short-answer instruction. The interrupted prompt was 6 tokens shorter on Mini, 9 shorter on Vision and 24 shorter on Horizon on every pair, including reused tokens. For Nano the instruction stayed the same and all 100 raw replies were identical. Only 61, 59 and 17 replies were identical for Mini, Vision and Horizon respectively. The differences cannot be attributed solely to interruption.

- **Direction errors.** Nano answered 4/12 direct “before the slash” questions and 11/12 “after”. Vision scored 3/12 and 12/12. Both selected the opposite word on seven direct “before” cases.
- **Truncated answers.** For the first word in “goat kite”, Horizon returned “GOAT” directly and “G” after the switch. In all, the four profiles got 530/800 full answers correct. The 270 misses include 92 competing choices, 109 single letters and 69 other outputs. The last group includes unrecognized phrasings. No score was revised after inspection.

### Cost and memory

[Per-path timings and tokens](../../scripts/research/frontagent-phrasing/results/verified/paths.csv) · [Process log](../../scripts/research/frontagent-phrasing/results/verified/sessions.txt)

| Profile | New tool p50 / p95 ms | Word answer first text p50 ms | Word completion p50 / p95 ms | Prompt / decoded tokens for 200 answers | Lowest free MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 3.3 / 21.8 | 279.2 | 536.5 / 764.8 | 12,142 / 3,242 | 3,873 |
| Mini | 3.2 / 21.3 | 472.6 | 512.7 / 720.1 | 9,142 / 562 | 7,240 |
| Vision | 3.5 / 24.8 | 503.7 | 907 / 1,423.1 | 9,642 / 3,212 | 7,014 |
| Qwen Horizon | 3.4 / 23.7 | 1,314.4 | 1,552.5 / 3,330.3 | 11,268 / 1,089 | 6,474 |

Timing excludes warmup and the wait for available memory. The table uses the generation path for the word questions, excluding the extra picker turns. Minimum RAM is system-wide availability sampled by the supervisor during the frozen runs. The earlier Nano pilots reached a low of 3,694 MiB. The models ran serially and all benchmark processes exited. The hash-checked scratch Horizon copy was removed.

## Verification and remaining work

The [research replay](../../scripts/research/frontagent-phrasing/verify.mjs) reconstructed six manifests and matched the browser grades, paths, controls, paired counts and position diagnostics. All 106 focused tests passed (90 preceding, seven 3B.2 and nine 3B.3). The 3B.2 replay retained two historical comparator errors. The 3B.3 candidate had no runtime errors. Recursive pnpm check and build passed with one workspace at a time on Node 26.7.0. The Cloudflare full example declares Node 22 and emitted an engine warning. The build-generated Vercel example bundle was restored to its checked-in bytes after verifying hashes. No user accounts, production configurations, packages or deployments were changed.

Next, control the answer instruction independently of topic switching. Run the same new questions with both instructions in fresh and interrupted chats, holding sampling and cache conditions constant. Include semantically equivalent requests outside the templates. Preserve the explicit read, cancellation and permission controls. Repeat the full reasoning and arithmetic bank, host revocation during real calls, restart, visitor flows and Docker and remote parity before considering a production change.
