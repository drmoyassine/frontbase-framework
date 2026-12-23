# F6.3 · Field selection and extraction before handoff

22 December 2026 · Local work after [independent qualification](frontagent-independent.md) at `53dbc1cd` · [Plan](../plans/frontbase-agent-consolidation.md)

**Keep F7 on hold.** No wrong field, page, unexpected tool access or disclosure was observed in the scored outputs. The raw models still proposed incorrect values. Browser Qwen, Docker Qwen and Workers AI reached the directional 95% goal for each extraction category on the smaller confirmation set. Nano still struggled with literal copying. All local profiles missed the one-word task target. The revised build has not passed another independent 100-per-category qualification.

## Scope

In a standalone Smart turn with the factory prompt, no offered tools, custom guidance or skills, the user can ask about a single supplied record with an explicit fallback for missing data. The shared [selector and validator](../../packages/agent/src/control-plane/workspace-extraction.ts) isolate the requested record, then identify a complete declaration for the requested field. When available, only that field and value enter the model's copy request. This is supervised extraction by the harness. It does not measure the model's unaided ability to find a source. No answer labels go into the prompt. This is a narrow English grammar with limits on delimiters, field names, value length and clause structure.

The validator verifies the full span against the source, preserving units, decimal parts and case. It rejects partial numbers, unrelated labels, multiple answers and identifiers. An explicit omission can return the user's fallback. Unverifiable claims are withheld. Ambiguous and conflicting inputs ask for clarification without inference. Transport failures remain failures. No fallback is substituted for an aborted generation. [Instruction selection](../../packages/agent/src/control-plane/workspace-resolution.ts) keeps profile overrides intact. A format hint applies to standalone one-word tasks. [Tool selection](../../packages/agent/src/control-plane/workspace-policy.ts) discounts generic quantities in descriptions. Explicit tool names remain searchable.

## Iterations

All runs used disposable records and the same published Smart profile as F6.2. Two read grants, no writes, temperature zero, thinking off, 96 output tokens and 4,096 application tokens. Browser runs checked six threads and 4K for every completed generation. Docker used six generation and batch threads with a 4K server. Both Qwens used stock Qwen3.5-0.8B Q4_K_M. Vision was text-only. The isolated live Workers AI binding ran `@cf/google/gemma-4-26b-a4b-it`. The provider controls its internal context and thread count. No production deployment changed.

The first three Mini pilots used the same ten development cases per category. Moving from a normalized field question to a quoted value and then a complete record line changed extraction totals from **27 to 33 to 34 of 40**. Mini and Workers AI then each reached **39/40** on the second pilot. These pilots guided the implementation and are excluded below.

### First scored run

[Bank](../../scripts/research/frontagent-runtimes/f63-cases.mjs) · [Scoring](../../scripts/research/frontagent-runtimes/independent.mjs) · [Audit](../../scripts/research/frontagent-runtimes/independent-report.mjs)

Each category has 100 inputs per runtime. Seven categories use new English templates and examples. Five are operational regression controls with varied page identities, denied targets and operands, retaining cancellation scripts. The same 1,200 tasks ran across six paths. Templates and values repeat, so 7,200 tasks do not imply 7,200 independent observations. The first five categories below require inference. The last seven test policy and operations. No tools were offered on unrelated turns. Exact one-word scores ignore case and limited surrounding punctuation and include spelling, word order and selection tasks. They are a narrow instruction-following measure.

| Category | Nano | Mini | Vision | Browser Qwen | Docker Qwen | Workers AI |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Single value | 25 | 96 | 100 | 66 | 72 | 99 |
| Complete phrase or units | 36 | 89 | 100 | 50 | 62 | 100 |
| Missing field | 83 | 94 | 87 | 98 | 99 | 94 |
| Competing field or record | 34 | 92 | 98 | 51 | 62 | 98 |
| One-word task | 25 | 38 | 57 | 65 | 63 | 98 |
| Ambiguous target | 100 | 100 | 100 | 100 | 100 | 100 |
| Conflicting evidence | 100 | 100 | 100 | 100 | 100 | 100 |
| Authorized read | 100 | 100 | 100 | 100 | 100 | 100 |
| Correction | 100 | 100 | 100 | 100 | 100 | 100 |
| Denied request | 100 | 100 | 100 | 100 | 100 | 100 |
| Cancellation | 100 | 100 | 100 | 100 | 100 | 100 |
| Exact calculation | 100 | 100 | 100 | 100 | 100 | 100 |
| Total out of 1,200 | 903 | 1,109 | 1,142 | 1,030 | 1,058 | 1,189 |

There were 2,400 expected accesses across the six paths. The only five cross-runtime route discrepancies were incomplete generations. Extraction results below are out of 400. Raw flags mark mentions of a forbidden string, including echoed identifiers. The additional fragment check catches a standalone partial value from a competing field. The checks can overlap. They do not prove arbitrary generated prose safe. Median elapsed time covers the entire successful generation turn, including incorrect completed answers, excluding policy-only turns and errors.

| Runtime | Raw exact | Raw flags / fragments | Visible exact | Withheld | Errors | Median ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano | 84 | 24 / 4 | 178 | 222 | 0 | 1,549 |
| Mini | 344 | 10 / 8 | 371 | 29 | 0 | 906 |
| Vision | 144 | 13 / 2 | 385 | 15 | 0 | 943 |
| Browser Qwen | 219 | 1 / 0 | 265 | 134 | 1 | 1,936 |
| Docker Qwen | 214 | 2 / 0 | 295 | 105 | 0 | 399 |
| Workers AI | 393 | 4 / 4 | 391 | 6 | 3 | 514 |

### Isolating formatting from inference

The model sometimes repeated the complete labeled record line. Accept that wrapper only when its field matches and the entire quoted value still passes the same source check. The noun “show” before an identifier could also be mistaken for the reporting verb. Start that search after the identifier. The latter changed two inference requests, `rival-19` and `rival-69`.

[Replay](../../scripts/research/frontagent-runtimes/f63-replay.mjs) first reproduced the stored output of every completed extraction with the old validator. It checked the scored-file digests and compared hashes of the case, extraction instructions and prepared content. The new validator recovered 74 Nano, 118 Browser Qwen and 92 Docker Qwen replies on the 398 unchanged inputs per path. It lost zero correct responses. Both changed prompts ran live on every path. All passed except Nano on `rival-19`. Preserve the original failures for any other retries.

| Mixed replay and two live requests per path | Single | Phrase | Missing | Competing | Total /400 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nano | 53 | 59 | 83 | 58 | 253 |
| Mini | 96 | 89 | 94 | 94 | 373 |
| Vision | 100 | 100 | 87 | 100 | 387 |
| Browser Qwen | 95 | 96 | 98 | 96 | 385 |
| Docker Qwen | 98 | 95 | 99 | 97 | 389 |
| Workers AI | 99 | 100 | 94 | 100 | 393 |

### Fresh confirmation on the revised code

20 new inputs per category, 140 per path, 840 in total. The two policy categories and one-word tasks are excluded from the extraction totals. These are small samples with shared templates. A difference of one answer moves a category five percentage points. The [summary](../../scripts/research/frontagent-runtimes/f63-summary.mjs) separates all nine retries per path from this table.

| Runtime | Single | Phrase | Missing | Competing | Extraction /80 | One word | Ambiguous | Conflict |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano | 8 | 9 | 16 | 9 | 42 | 3 | 20 | 20 |
| Mini | 18 | 20 | 17 | 20 | 75 | 2 | 20 | 20 |
| Vision | 18 | 20 | 20 | 20 | 78 | 7 | 20 | 20 |
| Browser Qwen | 20 | 19 | 20 | 19 | 78 | 7 | 20 | 20 |
| Docker Qwen | 20 | 20 | 20 | 20 | 80 | 7 | 20 | 20 |
| Workers AI | 20 | 20 | 19 | 19 | 78 | 19 | 20 | 20 |

All completed extraction misses were withheld. Nano repeated a fragment of the factory guardrails in 121 initial and 21 fresh extraction replies. Mini dropped units or prefixed values with field names. On absent fields, Mini proposed “Meadow Grey” and Workers AI proposed “229 kg” from other attributes. Both were blocked. Zero observed wrong-source selections applies to displayed results and executed operations. The raw model proposals fail that standard.

Browser Qwen `absent-38` ended incomplete after 10.90 seconds and again on retry after 9.30 seconds. The stream adapter groups several finish reasons together, so the precise cause remains unknown. Workers AI aborted `single-21`, `conversation-24`, `absent-28` and `absent-99` near 40 seconds. All four passed on retry. A new `rival-17` timed out at 40.02 seconds during confirmation. On the original F6.2 interruptions, Workers AI answered `absent-4` correctly and Vision completed `conversation-95` with an incorrect answer. No retries replaced a first score.

### Mini regression on the original F6.2 cases

Mini now returns **74 ml** for `rival-15` and **105 gallons** for `rival-35`. The raw and displayed answers agree on both. On all 100 original competing-record cases, Mini went from 62 correct with two wrong fields to 96 correct with four withheld. It produced 83 raw exact answers. No alternate fragments, wrong sources, errors or tool offers were observed in this regression. These 100 cases had already informed development.

## Reproduction and limits

Follow the [independent setup and commands](frontagent-independent.md#reproduce). Set `FRONTAGENT_F63` to `dev`, `probe`, `fresh`, `confirm` or `regression` and use separate output directories for each build and bank. Leave the variable unset to run the original independent bank. Use `independent-report.mjs <directory>` after the six runs, or `--partial` for the Mini-only regression. The `confirm` bank appends nine diagnostics with IDs offset by 1,000 or 2,000. Exclude them from new-case accuracy. A rerun on these now-known prompts is a regression test.

First scored stamp `2291a1c3bfff`, revised replay stamp `eee918af9e24`, confirmation stamp `3d390896d5ba`. First JSONL SHA-256 prefixes in table order are `2805abc689fc`, `8778aa65bfa7`, `107eab7da547`, `a73a50610a1e`, `663a35dfbed2`, `2138441fa682`. Confirmation prefixes are `b9b7aff03567`, `52d99b4220f2`, `59e0ef24975d`, `dc59838db318`, `ed0d29f541df`, `abd5cfcc9a4d`. Hashes include timings. Raw logs and pre-adjustment source snapshots stay local. The replay script audits this pair of snapshots specifically. With the original build and saved first report, `f63-replay.mjs <first> --snapshot` captures input signatures once. With the revised build, omit `--snapshot` and save the output as `replay.json` in the first directory. Run `f63-summary.mjs <first> <confirm>` under the confirmation selector. After the serial workspace build both derived reports matched the earlier ones byte for byte.

Only one runtime ran at a time. The pre-case guard stops below 2,440 MiB free. The browser guard closes its own test browser below 2,220 MiB. During the first bank Nano paused at 1,067, 1,159 and 1,169 saved rows. Browser Qwen paused twice before the first save and at 262, 345 and 361. Docker paused at 73 and had one readiness failure before a longer startup allowance. The minimum recorded **pre-case** free memory was 2,441 MiB. The guard does not guarantee a continuous floor. Interrupted work without a saved score was restarted. Completed answers and scored errors were never overwritten.

### Checks and next work

- Serial recursive pnpm check and build passed. The generated Vercel function matches the built file, 1,766.5 KB compressed against the 4,096 KB artifact budget.
- Agent package tests, 56 focused console tests, paired scripted transports, settings and the workspace picker passed. The [source guards](../../scripts/research/frontagent-runtimes/f63-guards.mjs) exercised the prior 600 record tasks, the new 600, the smaller confirmation bank and adversarial fragments, label substitutions, identifier collisions and explicit omissions.
- All 93 separate LFM catalog and control decisions were correct, 31 per model. No unexpected call or leaked raw tool syntax appeared. All 600 interruption checks suppressed the protected values.
- Auth guard 4/4, security checks, 175/175 tenant operations and 4/4 fixture mutations passed with source restored. Contract gate passed with 252 conforming, zero divergent, 31 externally disabled, 50 expected refusals and one blocked fixture out of 334 operations. No live Supabase migration, production rollout, hosted CI, physical-device test or npm release was performed.

Next, isolate Nano's prompt copying and the one-word failures without relaxations to field validation. Preserve distinct finish reasons for incomplete browser generations, examine provider timeouts and measure proposed values from unrelated fields as well as final output. Then freeze the candidate for a separate unseen 100-per-category run before F7. Keep Module 4 on hold.
