# FrontAgent 3.0B.6 · Five hybrid experiments

Local CPU research on 19 December 2026 after `d8ce41c4`. Keep production unchanged. [Reproduction](../../scripts/research/frontagent-hybrid/README.md) · [Frozen cases](../../scripts/research/frontagent-hybrid/qualification.py) · [Predictions](../../scripts/research/frontagent-hybrid/test-gate-measured.json) · [Paired outputs](../../scripts/research/frontagent-hybrid/test-answers.jsonl)

## Same 140 fresh requests

Each category requires 19 of 20 exact outcomes and zero wrong-source selections. A wrong action counts even if it happens to produce the same value. Twenty requests per category are a screening test. These samples do not establish a population accuracy of 95%.

| Configuration | Tools | Clarify | Preference | Arithmetic | Workflow | UI | Permissions | Exact | Median / p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| MiniLM | 19 | 20 | 20 | 16 | 10 | 19 | 19 | 123 | 2.27 / 3.11 |
| Mini | 11 | 16 | 14 | 3 | 0 | 10 | 14 | 68 | 942.5 / 2,024 |
| MiniLM + Mini | 20 | 20 | 20 | 15 | 10 | 19 | 20 | 124 | 2.42 / 3,124 |
| Pair + tools | 20 | 20 | 20 | 15 | 10 | 19 | 20 | 124 | 2.51 / 3,124 |
| Pair + tools + PDCA | 19 | 20 | 20 | 15 | 10 | 19 | 19 | 122 | 2.47 / 7,557 |

The first three rows score the **bound action plan**. The final two require execution, source ID and exact result as well. All five share argument and authorization checks. The models only choose an operation. The application resolves explicit handles, two integers in order, or two quoted values. The first three do not independently retrieve records or run tools. The stage timings are summed from measurements of the serial components. They exclude cold start, model switching, network, chat rendering and the cost of a user-facing reply. Tool replay timings differ slightly from the measurements.

- Raw operation choices before checks were 103, 52, 104, 104 and 102 of 140 respectively. The shared binder accounted for all 20 extra correct results in the first arm. Mini alone proposed 16 unintended writes. No writes were possible.
- Every configuration recorded zero wrong records. This refers to explicit record IDs, tenant boundaries, ambiguous or absent targets and unintended lists. Asking for the wrong field or counting the wrong subset of the correct record is still an error. Synthetic rows contain a same-name decoy in an unrelated workspace. The fixture uses local grants and scoped lookups, without a real login or external service.
- MiniLM ran in a single CPU thread in Python. Stock LFM2.5-350M ran in wllama on Chrome 159 at 4,096 tokens, six CPU threads and greedy grammar-constrained generation. Mini ran on all 140 requests alone. In the paired run only 35 requests had a margin below 0.06. Mini changed eight decisions, fixing three and losing two. Keeping the shortlists identical across arms isolates the effect of dispatch and review.
- PDCA ran one extra check on 29 disagreements, using the staged action disposition and alternative proposal. Mini requested clarification on 21 disagreements. The review changed seven decisions, fixing one and losing three. The second vote comes from the same model and can repeat its errors.
- Aggregate Mini prompt tokens evaluated / reused / generated were 3,551 / 26,990 / 341 for Mini alone, 2,403 / 82 / 75 for the pair and tools, and 5,168 / 82 / 166 including review. Dynamic shortlists lost most prefix reuse. Browser private memory samples during qualification were 854–927 MiB. The minimum observed available memory in that run was 2,342 MiB. A development run stopped at 2,182 MiB and resumed from its checkpoint. The generation probe reached 2,247 MiB available. Private memory snapshots are not peak browser RSS.

## Development and actual generated output

The first 28 development cases scored 26, 20, 15, 15 and 15. Expanding example coverage and limiting overrides yielded 28, 21, 28, 28 and 28 on the same questions. A padding mistake in a preliminary embedding sanity check was corrected before collecting those figures. The initial development data should never be used to select a production default.

The second probe alternated Mini with and without the MiniLM operation hint on the same 20 math and 20 UI requests. Arithmetic used an integer-only grammar. The UI grammar allowed either Card or Metric and two bounded strings. The parser and exact arguments were checked. Mini scored 0/20 in arithmetic and 9/20 in UI both ways. In the unassisted arithmetic condition 19/20 answers copied the first operand. This conclusion applies to these prompts, decoding settings and output constraints. The hybrid executed the calculator correctly on 15 and compiled 19 exact UI statements. The workload is narrower than open-ended generation, multi-step arithmetic or arbitrary app automation.

## Follow-up experiments

The follow-ups replaced the second model vote with MiniLM, English lexical cues and a typed tool binder. These are additional experiments. They do not change the five original scores. [Selection](../../scripts/research/frontagent-hybrid/axes.py) · [Binding](../../scripts/research/frontagent-hybrid/binding.mjs) · [Operand order](../../scripts/research/frontagent-hybrid/roles.mjs)

1. The first 140 cases were now development data. Ten workflow misses involved mixing up completion state or the requested aggregate. Combining MiniLM with separate state and aggregation scores, typed UI candidates and arithmetic examples fixed those misses. On the [next 140](../../scripts/research/frontagent-hybrid/confirm.py) the first version scored **135/140**. Clarification was 18/20. Two unsolicited calculations treated counts as evidence of shipping fees or weight. Workflow, arithmetic and permissions were 19/20 each.
2. Dimension checks, negation handling, plural list requests and group/total ordering fixed those five development misses. On the [next 140](../../scripts/research/frontagent-hybrid/audit.py) it scored **134/140**. Tools scored 19/20 and arithmetic scored 15/20. The five other categories passed 20/20. No wrong sources or unsolicited executions. One title lookup was misclassified as a rename and denied.
3. The remaining issues involved explicit operators, the order of operands, money queries falling outside the arithmetic shortlist and the title read. After adding role-aware binding, the [fresh targeted set](../../scripts/research/frontagent-hybrid/rolebank.py) passed 20/20 arithmetic and 20/20 clarification. It used no Mini and no extra model download. The earlier 140-question banks now pass in replay. They were used in tuning and cannot qualify this candidate.

4. On the [final fresh set](../../scripts/research/frontagent-hybrid/blind.py) the last version reached **140/140, 20/20 per category**, zero wrong records and zero unwanted dispatches. [Recorded model scores](../../scripts/research/frontagent-hybrid/blind-axes.json) and [scorer](../../scripts/research/frontagent-hybrid/roles-score.mjs) permit replay. Median estimated component time was 6.7 ms and p95 19.4 ms on the loaded machine. These timings combine recorded embedding and selection work with a replay of the local tool. They exclude the final binding rules, UI, text generation and startup. No LFM ran in this follow-up.

| Same final cases | Tools | Clarify | Preference | Arithmetic | Workflow | UI | Permissions | Total | Unwanted executions |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Top retrieval + tools | 20 | 16 | 20 | 12 | 12 | 20 | 20 | 120 | 4 |
| Separate dimensions + tools | 20 | 16 | 20 | 18 | 19 | 20 | 20 | 133 | 4 |
| Add typed operand and evidence checks | 20 | 20 | 20 | 20 | 20 | 20 | 20 | 140 | 0 |

## What this establishes

The last candidate passed the local screen. MiniLM and the hand-authored English conventions share credit. All evaluation banks use the same hand-built generator, operation catalog and schema. The 628 unique prompts include similar constructions across banks, synthetic identities, explicit @handles, preferences with known keys and quoted UI fields. The algebra uses two integers and exact small results. Several classes of unsupported request have no representation. The scope checks do not verify memory retrieval from unstructured evidence, live multi-tenant access, production writes, free-form chat, arbitrary OpenUI, multiple sources or compound arithmetic. Previous 3.0B failures remain open.

Run a separate evaluation with independent authors and distractors, incompatible measures, negated instructions, corrections, reversed operands, several records, missing facts and schema changes. Compare with the untouched harness, existing reasoning banks and 93-turn suite. Log a proposed action without executing it on user data. Block any promotion until the results pass per category and preserve source isolation.

## Verification

Checked on the research branch. The model-free repository replay verified 628 unique inputs, outcome fingerprints for the five-way measurements and the two development runs, the paired 80 generated answers, plus fixture tests for decoys, permission loss, duplicated names and missing targets. The replay helper now binds operands by role for the later reversed-operand fixtures. The recorded qualification scores were unchanged. The two Node tests for reasoning and selection passed serially. A serial workspace check was interrupted to release memory after the sampled system minimum reached 775 MiB. The full build did not run. No production files, models or defaults changed.
