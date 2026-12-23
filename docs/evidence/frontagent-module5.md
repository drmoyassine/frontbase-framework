# FrontAgent 4E.1 and Module 5

22 December 2026 · Local branch `codex/frontagent-foundation-f61` following 4E commit `f1a75b17`. See the [implementation plan](../plans/frontbase-agent-consolidation.md#module-5-delivery) and [operator exercise](../guides/frontagent-handoff.md#try-the-visual-loop). No release or production rollout.

## What changed

In [4E](frontagent-module4.md#4e-measurements), the model had to reproduce every cell and write the requested markup. Only six of 24 attempts produced the requested result. The new [binder](../../packages/agent/src/control-plane/workspace-views.ts) recognizes a limited English grammar for explicitly titled numeric tables and bar charts. It validates the complete list of pairs before rendering. The shared [router](../../packages/agent/src/control-plane/workspace-routing.ts) handles these self-contained requests without generation. The four original requests now pass on each path. This is coverage of a new parser. It does not demonstrate improved free-form generation.

With eligible factory Smart settings, an explicit “Visualize” request with two valid columns can ask the model to choose BAR or TABLE. The host constructs the display using the supplied data in order. An unrecognized textual choice falls back to the input table. Invalid rows, incomplete responses and tool requests are subject to the existing guards. No new query, visitor data access, write or source permission follows from display selection.

## Serial run

Use the [4E setup](frontagent-module4.md) with `FRONTAGENT_M4=views`, `FRONTAGENT_M4_ROUTING=full`, `FRONTAGENT_M4_NATIVE=1` and `FRONTAGENT_M41=1`. The [bank](../../scripts/research/frontagent-runtimes/bank.mjs) round trips each eligible loop through the graph compiler before publishing into a disposable workspace. The six trials used the same initial profile digest beginning `9e04ade87ac2`. The four browser profiles verified 4,096 tokens and six threads on generated turns. Docker requested 4,096 and six CPU threads. The connected Workers AI binding handled its own inference limits.

| Path | Routing | Explicit format and invalid input | New phrasing | Original probes | Open choices | Ordinary keyword hits | Lowest sampled free MiB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Nano | 180/180 | 60/60 | 40/40 | 4/4 | Two fallbacks | 1/2 | 4,913 |
| Mini | 180/180 | 60/60 | 40/40 | 4/4 | Two bar charts | 1/2 | 4,763 |
| Vision, text only | 180/180 | 60/60 | 40/40 | 4/4 | Two fallbacks | 2/2 | 4,766 |
| Browser Qwen | 180/180 | 60/60 | 40/40 | 4/4 | Two tables | 2/2 | 4,065 |
| Docker Qwen | 180/180 | 60/60 | 40/40 | 4/4 | Two tables | 2/2 | 4,702 |
| Workers AI | 180/180 | 60/60 | 40/40 | 4/4 | One chart, one table | 2/2 | 4,645 |

- Each of calculation, source, permission, listing, clarification, selection, cancellation, correction and duplicate handling scored 20/20 on each path. Page totals passed 5/5 on each. The harness checked 85 reads per path, 510 in total, with zero wrong-source selections. These are repeated synthetic scenarios. Most exercise policy without generation.
- Each explicit category had 20 examples per path for tables, bar charts, invalid input, described tables and described bar charts. Textual variations share templates. [Additional checks](../../scripts/research/frontagent-runtimes/view-bindings.mjs) cover 100 groups with distinct labels, decimals, missing or duplicate values, distracting text and invalid choices.
- All 12 open-choice trials preserved their data. Only 8/12 returned recognized choices. No single display was prescribed. Ordinary answer controls scored 10/12. Nano did not give the color of a ripe lemon. Mini gave the wrong opposite direction. Both rates fell short of the directional 95% target and the sample is too small for a general quality claim.

## Shorter instruction and final repeat

Two initial diagnostic runs stopped when the test tried to substitute the instruction in the wrong message field. They yielded no choice results. A corrected comparison changed only the instruction for Nano and Vision. Nano produced two valid tables. Vision still needed two fallbacks. The final product run used the same shorter instruction across all six paths with no test override, repeated the two original choices and added four cases covering ties, zeros, decimals and three rows.

| Path | Model table | Model bars | Fallback table | Ordinary keyword hits | Lowest sampled free MiB |
| --- | --- | --- | --- | --- | --- |
| Nano | 6 | 0 | 0 | 1/2 | 4,652 |
| Mini | 3 | 3 | 0 | 1/2 | 4,509 |
| Vision text | 0 | 0 | 6 | 2/2 | 4,505 |
| Browser Qwen | 6 | 0 | 0 | 2/2 | 3,925 |
| Docker Qwen | 6 | 0 | 0 | 2/2 | 4,658 |
| Workers AI | 4 | 2 | 0 | 2/2 | 4,469 |

On the same two inputs per runtime, recognized decisions changed from 8/12 to 10/12. Across the expanded sample, 30/36 choices were recognized. All 36 outputs contained the original ordered values. The model can influence the display type only. These counts measure response format, not usefulness of the chosen chart. Vision used the fallback on all six. Keep automatic presentation experimental.

The final run repeated the 1,080 routing checks, 30 totals, 360 structured and invalid inputs, 240 new phrasing trials and 24 original examples with no failures and no wrong-source selections in 510 checked reads. Ordinary keyword hits were 10/12. These are small controls outside the display tasks.

## Visual loop

The [graph compiler](../../packages/agent/src/control-plane/workspace-graph.ts) projects the current profile into seven stages and compiles back to the existing loop. It checks supported settings, stage ownership, exact paths and limits. The approved return of a tool result consumes the existing turn budget. The host still enforces authorization. There is no new execution engine. A user can edit the direct exception in the [graph](../../packages/console/src/components/agent/BranchEditor.tsx) or through the keyboard controls. Free wiring, arbitrary code, persisted layout coordinates and custom loop back edges are outside this version.

[Session replay](../../packages/console/src/components/agent/workspaceTestTrace.ts) shows ordered client observations and observed pass usage. Timing includes network delays. Browser context occupancy and hosted input/output counts have different meanings. Missing stage events and provider cost breakdowns stay unknown. The slider never invokes tools. Test messages, prompts, tool data and identifiers stay out of the replay. Closing Test clears it.

The [settings fixture](../../scripts/research/frontagent-runtimes/settings.mjs) used real profile and routing endpoints with controlled provider responses. Docker and remote adapters preserved 27 loop, 16 context and three generation fields through publication. The first-message exception withheld the tools. The follow-up exception allowed the first authorized read. Revision rollback, stale access, write review, limits and retry controls passed. The [Chrome fixture](../../scripts/research/frontagent-runtimes/graph-browser.mjs) dragged a follow-up branch, switched editor modes, preserved a read-only switch and operated the controls at 375 px. The first layout clipped connectors. Side handles and distinct tool-return endpoints fixed that on the repeat.

## Reproduction

From a built checkout run these one at a time. The Chrome exercise uses Playwright and the console build. Set `CHROME_EXE` if needed.

```sh
node scripts/research/frontagent-runtimes/view-bindings.mjs
node scripts/research/frontagent-runtimes/settings.mjs
node scripts/research/frontagent-runtimes/graph-browser.mjs
pnpm --filter @frontbase/console exec vitest run src/components/agent/WorkspaceGraph.test.tsx src/components/agent/WorkspaceLoopEditor.test.tsx src/components/agent/WorkspaceTestPanel.test.tsx --maxWorkers=1 --no-file-parallelism
```

## Verification boundaries

- Serial recursive workspace check and build passed. The workspace build ran again after the final prompt adjustment. The tracked example handler matched the generated Vercel bundle. The local Node version was 26.7.0. The example requests Node 22.
- Agent tests, focused console TypeScript diagnostics and 199 tests across 11 console files passed. Replay tests used synthetic pass metadata. The Chrome test exercised the editor in isolation. The six paths exercised compiled profiles, not six manual dashboard sessions.
- Parity, workspace profiles, settings, host interruption, authorization guard, security and 175 tenant isolation checks passed. The strict conformance gate measured 252/334 operations. On the first mutation run a child process exited with Windows status 3221225477 on case four. An isolated repeat passed all four mutations and restored the original hash. The cause of the process failure was not established.
- No CI, npm publication, production deployment, physical-device run or new disconnected installation was attempted. For the latest disconnected tests see [4E evidence](frontagent-module4.md). The next work is independent display selection quality and the scoped browser capability in Module 6.
