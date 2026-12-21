# FrontAgent F3 · Discovery

Local qualification on `codex/frontagent-foundation-f3` from F2 `dd8b4598`. This covers retrieval and delivery of permitted context. F4 owns memory and compaction. F5 owns independent answer and tool-action quality.

## Method

- [Browser bank](../../scripts/research/frontagent-runtimes/discovery.mjs) through the [profile runner](../../scripts/test-frontagent-profiles.mjs), a disposable Chromium profile, pinned MiniLM and real PGlite. The index starts empty, then every other catalog vector is persisted, then all are persisted. Hold new writes until the next stage. Restart the encoder worker between stages. The first query pays startup and later queries can use worker RAM. Timings include database reads, ranking and validation. They exclude decoder time.
- Each row measures the **first returned source** against a predetermined ID, exact tool or skill name or expected absence. A blank on a supported query is a miss. A different nonempty result or any result for an absent source is a wrong selection. Rerunning a query at three fill levels is a consistency test, not three independent questions. Multiple suggestions beyond rank one are not graded as selected actions.
- Tool and skill queries search both lists together. The corresponding hosted comparison uses the shared keyword selector on separate granted catalogs. The browser retrieves pages, views, notes and components through automatic discovery. The mixed case supplies a page, view and note on the same subject. The missing case names a different page resembling an existing title. Private records are re-encoded locally. Cache percentages apply to tools, skills and components only. The private note index and encrypted vector sync remain separate choices.
- Target 95% per category, zero wrong selections. Serial runs, one browser at a time. The discovery-only run downloads the encoder and tokenizer, with no generation or six-thread decoder workload.

## Failure analysis and iterations

The first pilot had **172/240** correct, **55 wrong sources** and **13 misses**. The ten questions in each of eight categories were repeated at three coverage levels.

| Failure | Cause and change |
| --- | --- |
| Half-indexed tools and skills each fell from 10/10 to 5/10. Components fell from 9/10 to 5/10. | Eight SQL neighbors were accepted as proof of index completeness. This replaced scores for freshly embedded candidates. Keep the full worker ranking over cached and freshly computed vectors. No second database ranking. |
| Views displaced five named pages and all ten absent pages per stage. | A title and collection were treated as similarity hints. Resolve an explicit title within its permitted collection, require one normalized match and check its current identity again. Do not widen a failed lookup. |
| One page, note and component were missed in the empty index. | A generated slug repeated the title. A numbered label affected note similarity. The palette described an FAQ by acronym alone. Use the page kind and any distinct slug, embed note content without display numbers, and describe the component's purpose. For the missed note the best cosine rose from 0.390 to 0.510. The standard cutoff stayed at 0.45. |
| A result could outlive a grant. | Manual tool and skill search now checks a fresh published profile on return and again on insertion. Deny ambiguous tool names before write filtering. Check ID, description, revision, write flag and active workspace. Drop stale provider and query results. An interrupted vector write cannot hand back advice to a later scope. |

The first iteration reached 234/240 and removed all 55 wrong selections. The second reached 240/240. The next bank used 20 different subjects per category. Seven categories passed 20/20 at each coverage. Components scored 17/20 each time. Form was confused with DataTable, Hero with CTA, and Repeater was missed. The original fresh set became a regression set after this diagnosis.

## Browser selection

| Category | First 20-subject run per stage | Median elapsed ms at 0% / 50% / 100% | PGlite vector hits at 0% / 50% / 100% |
| --- | --- | --- | --- |
| Tools | 20/20 | 519 / 323 / 122 | 0 / 400 / 800 of 800 |
| Skills | 20/20 | 114 / 124 / 128 | 0 / 400 / 800 of 800 |
| Pages | 20/20 | 578 / 608 / 607 | Private |
| Views | 20/20 | 574 / 648 / 599 | Private |
| Notes | 20/20 | 684 / 705 / 646 | Private |
| Components | 17/20 | 378 / 246 / 126 | 0 / 340 / 680 of 680 |
| Requested collection | 20/20 | 405 / 395 / 433 | Private |
| Named source absent | 20/20 | 240 / 224 / 232 | Private |

Describing the three components by purpose fixed the six repeated wrong selections and three misses. An isolated component replay produced 30/30 on the two original sets and 20/20 on additional prompts at **each** coverage level. The 20 alternate prompts took 118 / 115 / 133 ms at the median. The worker already caches catalog text within a run. Warm PGlite hits help especially on the first query after a worker restart. Do not read the steady-state medians as a guaranteed speedup.

Hosted keyword retrieval ranked the expected tool and skill first on 10/10 pilot and 20/20 additional prompts each. This comparison uses literal names. It does not establish hosted semantic or paraphrase parity.

## Changing sources

The [lifecycle test](../../scripts/research/frontagent-runtimes/discovery.mjs) captures actual browser request schemas and skill instructions just before decoding. The session records the payload and emits a dummy completion. Scope controls, filtering, MiniLM and PGlite are real. A combined request for battery collection points using Recycling instructions scored 0.382 for that skill and initially lost it. A unique explicit request now selects only an already granted skill in relevant mode. The shared policy handles ambiguous and disabled entries and applies to hosted keyword selection too. The tool cutoff is unchanged.

The second lifecycle run passed 20/20 for each of 12 checks. These cover warm reads after a worker restart, original match, edits plus reorder, revision changes, mid-search revocation, edit before use, view lookup, a new duplicate, deletion, offered tool, included skill and no unrelated grant. A one-tool and one-skill change reused the other 38 of 40 catalog vectors. A separate UI test switched providers while the grant request was in flight. Additional tests cancel during vector persistence, replace the active store, revoke on insertion and deny duplicate tool handles.


## Final replay

All eight categories answered 20/20 at 0%, 50% and 100% index coverage on the final code. **480/480 top-ranked results or expected absences, zero wrong selections.** These are 160 distinct prompts, including the corrected component cases. Times are in milliseconds. Triples follow the same empty / half / full order. With 20 cases per cell the median shown is the lower of the two middle observations, as in the runner.

| Category | Correct at each level | Median | Maximum | Vector hits |
| --- | --- | --- | --- | --- |
| Tool | 20/20 | 533 / 308 / 120 | 2182 / 908 / 793 | 0 / 400 / 800 of 800 |
| Skill | 20/20 | 121 / 114 / 120 | 1975 / 154 / 180 | 0 / 400 / 800 of 800 |
| Saved page | 20/20 | 607 / 561 / 600 | 6795 / 631 / 882 | Private |
| Saved view | 20/20 | 616 / 561 / 567 | 1446 / 1164 / 1263 | Private |
| Note | 20/20 | 618 / 607 / 625 | 2007 / 1316 / 1478 | Private |
| Component | 20/20 | 356 / 227 / 119 | 612 / 353 / 247 | 0 / 340 / 680 of 680 |
| Named source in mixed catalog | 20/20 | 407 / 407 / 371 | 1094 / 551 / 901 | Private |
| Named source absent | 20/20 | 223 / 213 / 205 | 345 / 258 / 311 | Private |

## Integration checks

- Real Nano and MiniLM in disposable Chrome, 4,096 tokens and six verified decoder threads. The [mixed suite](../../scripts/frontagent-mixed.mjs) gave 20/20 supported answers with the correct location, 20/20 unsupported questions without an invented answer or tool call, and four expected tool paths. Median first visible text on the supported set was 520 ms. The correction changed Tallinn to Kyoto. The York/Oslo, kayak conflict, spare keys, airport and projector cases passed. Tool endpoints in this suite are fixtures.
- The ordinary, indexed, resident and restored note lookups each returned 20/20 correct matches and 20/20 expected absences, with zero wrong sources. The restored run read prepared vectors. These private-note tests are separate from ordinary catalog caching.
- [Hosted Studio](../../scripts/research/frontagent-studio/hosted.mjs) passed 240/240 checks across Docker and remote adapter paths, with 80 simulated provider dispatches and no wrong selections. [Workspace integration](../../scripts/research/frontagent-workspace/integration.mjs) passed 1,282/1,282 across 22 groups. No fresh paid provider calls or production traffic.
- Offline Nano passed interrupted installation, restart, disconnected clock invocation, history recovery, sync after a lost acknowledgement, account isolation and opt-out persistence. Minimum observed free RAM was 3,850 MiB in that run and 4,236 MiB in the mixed suite.
- `pnpm -r --workspace-concurrency=1 check` and `build`, package budgets, 33/33 framework acceptance checks, console pin, Vercel configuration, per-host and Worker smoke tests, SDK handoff, 100 focused checks and 393/393 console agent and offline-builder tests passed. The latter includes the focused tests. The generated Vercel handler was refreshed by the build.
- Strict TypeScript diagnostics on all 12 touched console files passed with the Vitest matcher declarations. Including the unrelated runtime setup as another strict target separately reports a pre-existing symbol index error at [setup.ts line 19](../../packages/console/src/tests/setup.ts#L19). No test setup changes.
- Agent tests, model/profile, visitor, settings, verification, switching, review, calibration, schema and generated client checks passed. Tenant isolation covered 175/175 operations. Compatibility conformance passed with 252/334 measured, 31 external-disabled, 50 expected refusals and one blocked fixture. Auth guard and compatibility security passed. The mutation gates caught 110 memory and five page-access changes.

## Reproduction

Run from the repository root after a workspace build with the normal local browser model fixture directory. The command uses short-lived test stores. Run each sequentially with memory headroom. The model directory contains the pinned `mini.onnx`, `mini.tokenizer.json` and, for the mixed run only, `lfm230.gguf`.

```powershell
foreach ($bank in 'pilot','fresh','components','lifecycle') {
    $env:FRONTAGENT_DISCOVERY_BANK = $bank
    node --expose-gc scripts/test-frontagent-profiles.mjs $models --catalog --system1 --discovery nano
    if ($LASTEXITCODE) { throw "Discovery failed in $bank" }
}
Remove-Item Env:FRONTAGENT_DISCOVERY_BANK
node --expose-gc scripts/test-frontagent-profiles.mjs $models --catalog --system1 --discovery --mixed nano
```

The script asserts actual coverage, rejects incorrect nonempty selections and prints misses by category. Review misses against the directional 95% target. These English synthetic fixtures do not estimate production-wide error rates. The alternate prompts are a one-time holdout and become regressions on subsequent runs. No live rollout, public package or production workspace change.
