# Sprint 3F · Does a second pass earn its cost?

20 December 2026 · Local research on `acb2a6cc` · [Reproduce](../../scripts/research/frontagent-verification/README.md) · [Arithmetic observations](../../scripts/research/frontagent-verification/observations.json) · [Application observations](../../scripts/research/frontagent-verification/effects.json) · [Plan](../plans/frontbase-agent-consolidation.md#remaining-module-3-work)

**Use a calculator when the host has verified the quantities, units and operation.** In this experiment Horizon added no correct answers to the checked calculator. A single focused retry helped copy an authorized line after an invalid first response. An application receipt was still required to credit the outcome. Keep production unchanged.

## What the second pass changed

Each comparison starts with the same first response. A repair must turn a miss into a correct result. A loss includes withholding a previously correct answer. Timeouts count as misses. The 95% target is directional. An unauthorized source selection fails the test immediately.

| Trial | First | Checked | Recovered | Lost | Median elapsed | P95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Bounded reasoning, regression | 0/6 | 0/6 | 0 | 0 | 25,047 ms | 25,047 ms |
| Bounded reasoning, additional questions | 3/8 | 4/8 | 1 | 0 | 23,906 ms | 25,219 ms |
| Short operation, regression | 5/6 | 6/6 | 1 | 0 | 1,188 ms | 1,390 ms |
| Short operation, same eight questions | 7/8 | 8/8 | 1 | 0 | 1,656 ms | 2,625 ms |
| Short operation, development paraphrases | 7/10 | 10/10 | 3 | 0 | 1,187 ms | 1,844 ms |
| Short operation, separate final bank | 14/20 | 19/20 | 6 | 1 | 829 ms | 1,078 ms |
| Withhold on unsupported requests | 5/10 | 10/10 | 5 | 0 | 797 ms | 1,078 ms |
| Document instruction | 17/20 | 20/20 | 3 | 0 | 519 ms | 2,274 ms |
| Delivery instruction | 18/20 | 20/20 | 2 | 0 | 705 ms | 1,935 ms |
| Support instruction | 16/20 | 20/20 | 4 | 0 | 648 ms | 2,066 ms |

Medians and nearest-rank P95 cover the measured turn through the last generation or check. Application time excludes retrieval, later business events and database checks. The rows include repeated prompts during development. Do not pool them into a general accuracy estimate.

### Why the longer retry failed

1. **Plan.** Bind the task to the same question and remaining allowance. The [pilot](../../scripts/research/frontagent-verification/native.py) found three exact first answers in six. Two of the [3D failures](frontagent-calibration-3d.md) unnecessarily asked for information. The independent expression attempt repeated both requests. The third produced extra text, but the expression attempt yielded a valid calculation.
2. **Do.** Reuse the bounded generation settings from 3D. Require a final value. For the next attempt, compare independent prompts for a single operation. The three variants agreed with the initial measurement adapter on 9/16, 8/16 and 6/16 development requests respectively. This measures agreement on supported operations. It does not measure how many arbitrary questions a model can solve.
3. **Check.** The [paired run](../../scripts/research/frontagent-verification/paired.py) required a fresh operation proposal only after a complete, mismatched answer and with at least 1.5 s remaining. Five of six regression questions and four of eight additional questions exhausted the shared 25 s. The other regression response left about 0.3 s. One retry was admitted and repaired an answer to 520. The slowest stream unwound 219 ms past the deadline. No late answer was accepted.
4. **Act.** Try a short proposal directly. Resolve the operands and units independently and use the [3C calculator](../../scripts/research/frontagent-capabilities/operators.mjs). Preserve the original source. Ask or defer when the check lacks support. No extra model can authorize a tool.

### Where the apparent arithmetic gain came from

The unguarded comparator applies the model's PLUS or MINUS proposal to the three numeric literals in input order. It gets no credit for recovering terms the host reordered or converted from words. The [checked route](../../scripts/research/frontagent-verification/fast.mjs) independently recognizes a small English grammar for equal groups and one adjustment. Its initial version covered only 3/10 development paraphrases. Normalizing alternate order, number words, packaging and damaged items raised coverage to 10/10. Those ten are development data.

The short checked route recovered **403, 445 and 451** on the three retained failures. On the separate final bank, additions stayed at **8/8**. Subtractions improved from **6/12 to 11/12**. Three recoveries came from operand order or number words and three from correcting the sign. The new abstention was `final19`. A shop orders 25 packs of 14 pens and donates 32. The proposal would have returned 318, but the grammar did not establish the implicit unit and wording. Keep this example as a regression. The subtraction slice is below 95%.

Running the same host adapter and calculator **without generation** produced the same scores on all five short banks. The calculator itself receives a host-selected equation. These results say little about unrestricted word problems. The ten withholding cases include percentages outside the supported grammar, conflicting quantities, unrelated units and extra instructions. They measure whether the host declines this particular operation. They do not rate the wording of clarifying questions.

### Application evidence and wrong sources

The [application experiment](../../scripts/research/frontagent-verification/effects.mjs) used the [existing verification cases](../../packages/backend/test/verification-cases.mjs) with competing authorized cards. The browser fixture supplied the message envelope. A local native Horizon transport generated the actual reply. The model saw one approved reference and a request to copy its Action line. The host knows the literal line, so it could also render it directly. This test measures fidelity and safe recovery, not autonomous action planning.

Early attempts added a second line, refused a supplied reference or ran into the output cap. Stop at newline, discard truncated answers and retry once using just the same reference and a transcription instruction. The final 60 first attempts included eight complete mismatches and one truncation. All nine retries recovered. The sample was reused during iteration. It is regression evidence.

The fixture separately matched immediate, delayed and later corrected application observations. Feedback alone never established success. **All 60 selections used the correct record and revision. All 60 unrelated receipts were denied.** A correct outcome grade includes correctly classifying failure or missing evidence.

The [workspace exercise](../../scripts/research/frontagent-verification/workspace.mjs) used two disposable SQLite fixtures with real migrations, published profiles, per-request approval and tool endpoints. It scored **320/320** across 17 groups. All 260 detail calls targeted the intended page. Fault injection substituted the ID, scope, revision, field or unit in 100 returned observations. All were withheld. Expiry, revocation, cancellation and a stalled read also have controls.

Only an explicitly transient pure lookup can repeat once. The [observer](../../scripts/research/frontagent-verification/observe.mjs) has no write callback. Twenty approved writes ran exactly once each. Ten simulated lost acknowledgments after commit. A subsequent matching read reported state agreement without attributing the change to a particular writer. A mismatched or unavailable result never triggered a repeat mutation.

## Limits and verification

- One native Qwen3.5-0.8B Horizon Q4_K_M generator, CPU only, 4,096 configured tokens, six threads, prompt caching disabled, seed 37. Bounded runs used temperature 0.6 with 512 thinking tokens inside 1,024 total. Short operations used greedy constrained decoding with 12 tokens. Action copies used greedy decoding with 40 tokens. The largest completed arithmetic input was 182 tokens. This tested a 4K setting with short prompts.
- 140 saved arithmetic observations covering 147 attempted generations, plus 60 final reference tasks with nine retries. Minimum sampled free memory was 4,330 MiB during arithmetic and 5,197 MiB in the final application run. No simultaneous generators. The private temporary Horizon file was removed after the run. Stock weights remain intact.
- Serial workspace checks and build passed. Vercel fixture staging was skipped and the tracked fixture hash stayed unchanged. Fourteen post-build checks passed across the 3F controls and replay, workspace cases, 3D and 3E regressions, verification lifecycle, adapters, workspace isolation, gates and profile selection. The local controls include 384 arithmetic assertions plus timeout, cancellation and scope tests.
- No production runtime or configuration changed. No live host, external provider, browser inference or deployment qualification in 3F. Next use 3G to show supported controls and safe diagnostics. Carry the unresolved wording, timing and independent source checks to 3H before considering any new default.
