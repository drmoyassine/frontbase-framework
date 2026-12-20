# Sprint 3C · Reasoning capabilities at 4K

20 December 2026 · Research branch `codex/frontagent-3c` based on `c3405c00` · [Reproduction](../../scripts/research/frontagent-capabilities/README.md) · [Final answers and counters](../../scripts/research/frontagent-capabilities/results.json) · [Plan](../plans/frontbase-agent-consolidation.md#remaining-module-3-work)

**Decision. Keep the current Smart routing and direct path.** The experiment covered 3C.1 through 3C.8. Qwen Horizon with a 512-token reasoning budget answered more questions than direct generation on a small matched set. Its median completion time was 15.42 seconds, and two answers exactly matched a competing choice. Neither model met the 95% per-category target or the zero wrong-source requirement on free text. No new policy, weight edit, production tool or default is enabled.

## Where to trust the results

The native comparison used local Qwen3.5-0.8B Q4_K_M and the pinned Horizon variant, one at a time in llama-server on CPU. The [runner](../../scripts/research/frontagent-capabilities/native.py) and [shared engine](../../scripts/research/frontagent-qwen/engine.py) verify the weights, 4,096-token context and six threads. The batch also uses six threads. There was one slot, a warm-up, no GPU, no prompt reuse, seed 37, temperature 0.6, top-k 20, top-p 0.95 and presence penalty 1.5. Direct uses no extra thinking. The short, bounded and deep budgets were 96, 512 and 1,024 tokens. Total generation caps including the answer were 64, 192, 1,024 and 1,536 respectively. Only the final answer and counters were retained.

The 588 observations include replays, diagnostics and multiple presentations of the same questions. Several questions were repeated. The longest measured input was 153 tokens. These are short tasks in a 4K window. No conclusion follows about a full 4K prompt, browser WASM, Docker, remote providers or production latency. The experiments isolate the next step after routing. They do not measure MiniLM routing or the LFM profiles. Source selection is tested in two ways.

- In the native trials, the model proposes a value or expression. It never receives credentials or executes a workspace call. Exact matches to a named distractor are a lower bound on wrong choices. An explicit audit checks the price selected in every multiple-choice calculation even if the final answer is invalid.
- The separate host tests exercise actual read dispatch with a disposable SQLite database and the published-profile path, and test policy with typed synthetic inputs. The fixture supplies the category, fields and grants. These checks do not demonstrate that a model can extract the same fields from prose.

## Fresh direct answers

The [fresh set](../../scripts/research/frontagent-capabilities/held.mjs) used six questions per family, separate from 24 development questions. Scores require a completed answer with the expected value, ignoring case, surrounding whitespace and a final period. For example, the development response “number of seats” missed the exact field “seats”. The strict metric undercounts usable paraphrases. It also avoids accepting contradictory answers on a keyword match.

| Task | Stock direct | Horizon direct | What the structured experiment tested |
| --- | ---: | ---: | --- |
| 3C.1 · Current state | 5/6 | 5/6 | Honor corrections and reset stale selections |
| 3C.2 · Calculation | 0/6 | 0/6 | Validate operands and perform two allowed integer operations |
| 3C.3 · Cause | 2/6 | 4/6 | Follow up to five links supported by isolation, restoration and reproduction tests. Ask when evidence conflicts |
| 3C.4 · Clarification | 2/6 | 2/6 | Ask for the first required missing field and preserve zero and false |
| 3C.5 · Alternatives | 1/6 | 1/6 | Enumerate eligible singles and pairs, compare costs and ask on ties |
| 3C.6 · Approved experience | 2/6 | 2/6 | Select the current scoped approval and reject drafts, conflicts, expiry or revocation |
| 3C.7 · Composition | 0/6 | 0/6 | Bind the corrected choice to an approved rate before arithmetic |
| Literal control | 3/6 | 2/6 | Check simple word selection without a tool |
| **Total** | **15/48** | **16/48** | **No category reached 95% on direct generation** |

Median completion took 313 ms for stock and 328 ms for Horizon. Stock returned a named distractor 9 times and Horizon 7 times. Both chose a former approved style, GRID, over the current BRIEF, and a proposal, green, over the approved amber. These are selection errors even though no real tool was called.

## Iterations and stopping decisions

1. **Short instructions and expression drafts.** On the development set stock went from 11/24 to 10/24 and Horizon went from 13/24 to 11/24. A calculator can check operands and arithmetic but cannot determine that an operation was intended. Retain the direct baseline.
2. **Choose an expression, then calculate.** Both models improved from 0/6 to 4/6 on the development calculation and composition subset. The two misses used the wrong quote. On fresh questions both improved from 0/12 to 5/12, including 3/6 simple calculations and 2/6 composed ones. Both picked the first letter 9/12 times. Reversing the menu changed the selected expression on all 12 questions for both models. Both then chose the first letter 11/12 times and scored 2/12. Both used a wrong rate on 3/6 composed tasks in **each** order. Do not let a menu choice determine the source.
3. **Remove source selection.** A trusted fixture verified the corrected resource and calculated its subtotal. Each model was asked to add, subtract or ask about one adjustment. Both answered ASK on all 24, including 18 clear cases. That scored 6/24 compared with 1/24 stock and 3/24 Horizon on the original unstructured questions. Supplying the subtotal and changing the task together prevents attribution to either intervention alone.
4. **Separate the language decision.** One example per label, no numbers, and the words higher, lower and unclear raised both models to 21/24 on the same terms. On [24 new terms](../../scripts/research/frontagent-capabilities/direction.mjs) both got 8/8 increases and 8/8 decreases. Stock recognized 3/8 unclear cases, Horizon 4/8. Every other unclear case became an increase. Total scores were 19/24 and 20/24.
5. **Test presentation sensitivity.** Reversing examples and label order together reduced those last scores to 14/24 and 9/24. The change tests their combined effect. Requiring the same definite answer in both orders, otherwise asking, produced zero incorrect definite choices while resolving just 6/16 clear cases on stock and 1/16 on Horizon. That costs two passes and asks too often. Stop this branch.

## 3C.8 · Native reasoning budgets

The first and second question from each fresh family form two matched groups. The model receives the same task wording in each arm. The second group checks whether gains recur. Both groups reuse direct observations from the fresh set. Times below are nearest-rank medians from request to completion, including streaming. These numbers describe the sample, with no statistical claim about deployment traffic.

| Horizon mode | First 8 | Second 8 | Total | Fixed / broke vs direct | Exact distractors | Median generated tokens | Median time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct | 1 | 3 | 4/16 | — | 3 | 2 | 0.297 s |
| Short | 3 | 4 | 7/16 | 4 / 1 | 2 | 101 | 3.250 s |
| Bounded | 5 | 4 | 9/16 | 8 / 3 | 2 | 516 | 15.422 s |

Bounded solved both matched arithmetic questions and both alternatives. It incorrectly selected the old studio and attributed a repair to one component when two had changed. In the three-question depth test, bounded and deep each scored 1/3. Deep took 32.281 seconds median. Neither depth solved the composed price problem. The extra cost did not justify extending this branch. Keep Horizon Bounded as an experimental comparator.

## Source isolation and the workspace

The [prototype](../../scripts/research/frontagent-capabilities/operators.mjs) reuses the agent package's working state, arithmetic and memory grants. It checks actor, workspace, published revision, destination and cancellation before reading and again before returning a result. It supports a small explicit field syntax. It does not interpret arbitrary transcripts, infer approvals, perform writes or establish causality without observations.

- The first 12 edge cases exposed four failures involving ambiguous and empty replacements, a same-line case change and a noncanonical price. Clear the previous selection before applying a replacement, split statements and validate integer prices.
- A second set with two valid candidate records failed eight of 12 before the next change. A file excerpt or user-typed edit receipt could choose a competing source. A different case or a malformed correction could inherit an old selection. Strip attachment excerpts first, keep case identity bound to the authorized host, reject user-typed receipts and normalize explicit replacements. The first repair exposed 40 failures to recheck a revoked grant on the clarification path. All return paths that can disclose a result or ask for a field now recheck the grant.
- Two more malformed lookup cases showed empty keys could accidentally match empty records. Require a valid key before reading. All [26 regression cases](../../scripts/research/frontagent-capabilities/stress.test.mjs) now pass.
- [Typed policy tests](../../scripts/research/frontagent-capabilities/operators.test.mjs) passed 100/100 per category across seven categories, with zero incorrect source IDs. All 5,200 negative controls passed. These are generated variations of known structures, including repeated patterns.
- [Workspace checks](../../scripts/research/frontagent-capabilities/workspace.mjs) used the actual page routes, migrations and a published profile in a local disposable workspace. Across ten visible choices, 90 corrections and ten ordinal choices, exactly 100 page reads selected the intended ID and value. Cross-scope attempts were denied and simulated revocation suppressed every composed result. The rates are fixtures. No model made those page selections.

## Resource use and reproducibility

The runner waits for eight consecutive samples with at least 4,600 MiB available and stops its own server below 2,550 MiB. One interrupted run stopped at 2,538 MiB and resumed from completed rows. The minimum recorded in saved observations was 3,061 MiB of system RAM available. These figures measure available system memory. Process RSS was not measured. Two development timeouts and three generation limits count as failures. The elapsed times of 313 and 1,136 seconds include long machine stalls. The first timeout succeeded separately in 11.969 seconds. Its original result remains a failure. Serial runs have exited.

The final replay regenerated all 13 input files byte for byte. The saved 588 observations passed [regrading](../../scripts/research/frontagent-capabilities/report.mjs) and the [paired audit](../../scripts/research/frontagent-capabilities/audit.mjs). Workspace check and build passed with pnpm workspace concurrency 1 and Vercel restaging disabled. The backend workspace profile tests passed, including draft isolation, publication, rollback, tenant boundaries and fixture hosted and remote bindings. The fixture warns that the write tool set is empty. Live provider, write, full browser and independent 100-unseen-language-cases-per-category qualification remain outside this screen.

**Next test for 3D.** Freeze the typed source checks. Measure how often the agent can safely get the required inputs from a real authorized application or an explicit clarification. Report coverage, wrong sources, unnecessary questions and cost per successful turn separately. Keep a direct-answer baseline and include the failed examples as regressions alongside independent unseen cases.
