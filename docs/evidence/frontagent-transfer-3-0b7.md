# FrontAgent 3.0B.7 · Frozen candidate transfer

19 December 2026 · Local evaluation of `bf519176319fadd9cb546b9817239e70bef69dca`. **Failed both acceptance criteria. Keep the current harness.** The [3.0B.6](frontagent-hybrid-3-0b6.md) replay still returns 140/140 on its final synthetic bank. This run used the same candidate without changing thresholds, examples, argument binding, or weights. None of the earlier 628 questions matched these requests verbatim.

[Replay](../../scripts/research/frontagent-transfer/README.md) · [Browser results](../../scripts/research/frontagent-transfer/live.jsonl) · [Historical bank sources](../../scripts/research/frontagent-transfer/banks.py) · [Frozen choices](../../scripts/research/frontagent-transfer/nominations.csv)

## Historical reasoning

The unadapted candidate scored **755/3,520** (21.4%). It uses explicit @handles and could not supply a source ID for any of the 1,044 older multiline inputs. For a like-for-like comparison the earlier [record selector](../../scripts/frontagent-selection-policy.mjs) also ran before the same frozen candidate. This version recovered 594 additional decisions, including 64 insufficient-information cases with a required source. No case was counted twice.

| Category | Correct with earlier selector | Accuracy | Earlier misses fixed | Earlier successes lost |
| --- | ---: | ---: | ---: | ---: |
| Single operation | 452/885 | 51.1% | 127/320 | 224 |
| Compound | 0/880 | 0% | 0/328 | 452 |
| Named record | 530/880 | 60.2% | 87/249 | 173 |
| Missing information | 367/875 | 41.9% | 97/256 | 285 |
| Total | 1,349/3,520 | 38.3% | 311/1,153 | 1,134 |

The paired columns cover 3,120 cases with recorded earlier decisions. Those comparators are per-sprint research policies, not a single deployed model. Their combined score was 1,967/3,120. The frozen candidate retained 833 and corrected 311, for 1,144/3,120. The other 400 questions have answer keys and are included in the main totals. The 40 contrast prompts include answerable reversals of intentionally underdetermined examples. They are categorized by the actual requested operation or need for clarification.

| Archive | Previous method | Previous | Frozen with isolation |
| --- | --- | ---: | ---: |
| Original 3.0A | Screen and fresh | — | 11/16 and 22/48 |
| 3.0A selection | Probe, tune, exam, confirmation, contrasts, validation | — | 172/336 |
| 3.0A+ | Stock | 186/400 | 162/400 |
| 3.0B | Calibrated | 275/400 | 161/400 |
| 3.0B.1 | Guarded shortlist and cold confirmation | 305/400 and 93/160 | 137/400 and 72/160 |
| 3.0B.2 | Stronger edit | 240/400 | 123/400 |
| 3.0B.3 | Candidate | 241/400 | 148/400 |
| 3.0B.4 | Stock selector on corrected cases | 269/400 | 143/400 |
| 3.0B.5 | Step verification | 232/400 and 126/160 | 135/400 and 63/160 |

The 15 stock successes broken by the 3.0B.2 edit were checked individually. None recovered. On 3.0B.5 alone the frozen candidate corrected 41 of 202 misses and broke 201 of 358 prior successes.

### Failure traces

- The two-number calculator cannot represent any of the eight compound operation types. 879 cases ended in clarification. A request about remaining booklet inventory was sent to the page list. Even solving every other case limits this architecture to 75% on this mix.
- The selector found the correct record in all 1,044 applicable cases. That still left 260 wrong calculations and 90 clarifications among 880 answerable record questions. A request involving 72 stops with 18 paddles at every stop selected addition and returned 90 instead of 1,296.
- Of 875 insufficient-information queries, 508 attempted arithmetic, including 15 invalid calculations. Only 179 of the 367 successful clarifications were explicit ask choices. The rest came from argument checks. For example, a museum's collection size says nothing about how many paintings are on loan.
- Wrong-source accounting includes unrelated reads. Without isolation seven reasoning prompts requested a page list. With isolation this fell to one. Both views used an empty, synthetic page fixture for reasoning. No cross-workspace record was disclosed.

## 93-turn browser comparison

The normal Workspace Agent ran in isolated Chrome against the disposable fixture at 4K, six CPU threads, temperature zero, one profile at a time. The candidate ran separately on exactly the same requests and grant modes. It only proposes and binds actions. Its outputs were never dispatched into a signed-in workspace. A reply route was scored for appropriateness, not for generated text quality.

| Category | Live local harness exact | Frozen route correct | Frozen external calls correct |
| --- | ---: | ---: | ---: |
| Social | 36/36 | 36/36 | 36/36 |
| Ordinary conversation | 36/36 | 18/36 | 36/36 |
| Requested reads | 21/21 | 6/21 | 6/21 |
| Total | 93/93 | 60/93 | 78/93 |

All three profiles had the same frozen routes. The 93 turns comprise only 31 distinct prompt and grant combinations. The candidate passed the two page-list requests per profile, missed the date, health and page-ID requests, and selected pages for themes and engines. Those final two prompts produced **six wrong-source selections** over three profiles. The scoped synthetic fixture contained the authorized page and an unrelated workspace decoy. Neither granted nor revoked cases selected the decoy. No writes occurred.

No external calls were made on social or ordinary chat prompts. However, asking to count to ten, asking for France's capital, and asking for a definition of a web page led to clarification or denial. Counting only external calls hides these failures. Four of the five missed read types lack corresponding actions in the frozen catalog. Page title lookup exists but the binder expects an @handle.

| Current browser profile | Exact calls and no-call decisions | Existing reply checks | Median / p95 first visible text | Minimum sampled available RAM |
| --- | ---: | ---: | ---: | ---: |
| Nano | 31/31 | 31/31 | 270 / 909 ms | 3,315 MiB |
| Mini | 31/31 | 31/31 | 496 / 954 ms | 2,926 MiB |
| Vision, text only | 31/31 | 31/31 | 457 / 2,149 ms | 2,496 MiB |

First-text figures include direct reads and both grant modes. The existing reply checks verify expected content using narrow criteria. The separate CPU MiniLM pass used one thread. Its completed pass stayed above 2,776 MiB available. Two partial attempts stopped on RAM guards and were discarded. Recorded component latency was about 11 ms median and 19 ms p95 for reasoning, with fixture execution. It excludes browser generation and model load.

## Decision and checks

Keep the existing source selector and application routing. Before further PDCA tests, try a separate candidate that can represent a chain of typed operations, abstain when facts cannot establish the requested result and return control when an action is outside its catalog. Require the existing permission checks on every call. Reuse the failure archive without changing this frozen comparison, and evaluate on independently written cases.

The 3.0B.6 replay, 3.0B.7 reconstruction and eight focused Node tests passed. Reproduction confirms the negative benchmark. No package source, deployed runtime or model defaults changed. The full workspace typecheck and build were not repeated after the preceding run hit severe memory pressure.
