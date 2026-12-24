# FrontAgent Module 4 · Workspace views and visitor displays

22 December 2026 · [Plan](../plans/frontbase-agent-consolidation.md#module-4-delivery) · [Local foundation handoff](frontagent-foundation-f7.md)

The first test asked for the same page title with the same permissions. Enabling cards changed the decision from an authorized `pages_get` to model generation. The factory Smart router had excluded every profile with views enabled. The [router](../../packages/agent/src/control-plane/workspace-routing.ts) now keeps those profiles eligible. [Instruction assembly](../../packages/agent/src/control-plane/workspace-resolution.ts) avoids adding view guidance to ordinary factory chat. Authored prompts, custom instructions, skills and Direct retain their controls. The first Nano run with views enabled also changed an unrelated direct-control block list. The experiment now fixes that control profile across both arms.

## Try the metric

In the workspace editor, use the factory Smart profile, grant the read-only page list, enable **Settings → Response settings → Allow cards, metrics, tables and bar charts in replies** and publish. Ask “How many pages can I access?” Under **Save view on this device**, edit the title. Reopen the saved view in **Saved chats, notes and search**. With views off the same question returns a text count.

- The host uses one authorized `pages_list` operation. Only a well-formed explicit total is accepted. A response with ten summaries and a total of 47 means 47. An omitted total never means ten or zero. No generator receives page rows on this route.
- Only a host-confirmed, completed metric can create the `pages.total` binding. The saved definition contains presentation, binding and identity metadata. It excludes the count, raw rows and session credentials. Conversation messages follow the existing history policy. A copied model string or old snapshot cannot become a live query.
- [Reopening](../../packages/console/src/components/agent/SavedPageMetric.tsx) checks local identity, the definition, published profile, revision, grant and the tool response. A page query update, reconnect or manual refresh requests a new value while open. There is no background subscription to arbitrary server changes. Closing aborts work. No offline subset stands in for the total.
- Custom profiles and other modes do not inherit this shortcut. The parser accepts bounded literal Card, Metric, Table and BarChart strings. Visitors cannot use the live workspace metric. Model text cannot run code, SQL or navigation.

## Paired pilot

Use 4,096 tokens and six local CPU threads. Browser generation checks actual context and thread reports. Docker requests six threads and verifies context. Workers AI runs remotely with the same application budget. Provider internals are outside this measurement. Only one generator ran at a time. The cases and user records are synthetic.

| Path | Count requests off / on | Other routing off / on | Known-word hits off / on | Minimum observed free MiB |
| --- | --- | --- | --- | --- |
| Nano | 5/5 · 5/5 | 18/18 · 18/18 | 1/2 · 1/2 | 2963 |
| Mini | 5/5 · 5/5 | 18/18 · 18/18 | 1/2 · 1/2 | 2790 |
| Vision text | 5/5 · 5/5 | 18/18 · 18/18 | 2/2 · 2/2 | 3058 |
| Qwen browser | 5/5 · 5/5 | 18/18 · 18/18 | 2/2 · 2/2 | 3943 |
| Qwen Docker | 5/5 · 5/5 | 18/18 · 18/18 | 2/2 · 2/2 | 2933 |
| Workers AI | 5/5 · 5/5 | 18/18 · 18/18 | 2/2 · 2/2 | 2925 |

The nine routing categories are calculation, supplied source, permission, listing, clarification, selection, cancellation, correction and duplicate labels. Each has two prompts per arm. A mismatched operation, record ID or unexpected call fails the run. The count route performs no language generation. Two ordinary prompts per arm separately exercise generation and streaming. These repeated tests check behavior across settings. They cannot establish 95% general accuracy.

Nano omitted the expected color and Mini gave the wrong compass direction with both settings. Docker's lemon answer included a questionable extra detail despite matching the keyword. Track full-answer quality independently. No threshold, permission or model default changed.

## Verification

- The paired pilot recorded 60/60 correct explicit totals and 216/216 other routing decisions. All 156 expected page reads matched the operation and source checks. All 24 ordinary answers streamed in multiple updates and 20 contained the target term. There were zero wrong-source selections in the pilot.
- [Transport fixtures](../../scripts/research/frontagent-runtimes/f61-parity.mjs) observed 10 then 11 pages after an authorized creation. Removing access withheld both the value and binding, then rollback restored the plain count. Both transports made zero model calls on this read. [Settings](../../scripts/research/frontagent-runtimes/settings.mjs) exercised Direct, Tool loop and Smart with views off and on. These checks use controlled model output.
- Workspace check and build ran serially. Agent tests, 67 focused console tests including the eight-test [view suite](../../packages/console/src/components/agent/WorkspaceView.test.tsx) passed. The generated Vercel file matched the build. All archive size checks passed. Node 26.7.0 reported a package engine warning for the example targeting Node 22.
- Profile, recovery (600 cancellation and revocation windows), authentication (4/4), security, isolation (175/175) and mutation (4/4, source restored) passed. Conformance measured 252/334, with zero violations, 31 externally disabled, 50 expected refusals and one blocked fixture. These results exclude candidate GitHub CI, deployment and release qualification.
- In a fresh Chrome profile against the local Node build, the test signed in to a disposable workspace, installed Nano and MiniLM, requested the count with one private page and saved it as **Page inventory**. Creating a second private page and reopening the view returned 2. After shutting down the server and browser, the test unlocked the same workspace offline. It retained the title and withheld the total. The first run recorded 28 cached responses, no outside requests, no offline network responses and 4,616 MiB minimum sampled free memory. That run also caught raw syntax while the lazy renderer loaded. After changing the loading state, the [Chrome test](../../scripts/test-offline-workspace.mjs) checked the first visible content for raw syntax, the rendered label and value, the update and a second cold restart. All passed with 4,844 MiB minimum sampled free, 28 cached responses and no external requests or offline network responses.
- At this stage, broader phrasing, accessibility and visitor eligibility were still open. See [4E](#catalog-and-public-eligibility) for the follow-up. The first metric is an application read and display path. Arbitrary generative UI, free-form chart queries and visitor data access remain outside the tested scope.

## Saved view identity and recovery

4C and 4D extend the first metric at `08dd2307`. They apply to the signed-in workspace agent only. The device already partitions PGlite by principal, workspace and surface. [View records](../../packages/console/src/components/agent/savedWorkspaceViews.ts) now include the opaque partition identifier, workspace agent type and a revision for optimistic concurrency. Revisions change on rename. A view cannot select its own grant or execution target.

The [profile endpoint](../../packages/backend/src/api/routes/workspace-agent-profile.ts) returns the signed-in partition for eligible published views. Refresh checks this against the unlocked store, then uses the existing session-bound tool request and release verification. An authorized new revision can refresh the same view. A foreign partition, revoked permission, mixed snapshot/binding or stale edit fails closed. Existing literal snapshots remain static. Unscoped experimental live definitions need to be saved again.

| Check | Evidence |
| --- | --- |
| Rename and conflicts | 20 title cases cover competing normalized names, rename, stale overwrite and delete, legacy snapshot edits and deletion without resurrection. Web Locks serialize across tabs. The fallback serializes within one document. |
| Source isolation | 20 cases reject mismatched owner or agent, changed definitions and invalid records before a tool runs. |
| Release and retry | 20 cases reject a result after an identity change, discard a conflict and retry only with a new authorization check. |
| Expiry and logout | A controlled clock verifies expiry at 60 seconds, a stalled read timeout at 15 seconds, retry and the sign-out event. Hiding the document clears the live result. This is a display lifetime. Stored titles remain available under the existing offline unlock policy. |
| Full browser | Chrome, 4K Nano profile, six threads configured and local media. A disposable owner renamed a saved count, saw 2 after creating a page, lost the displayed count on disconnect and restored it on reconnect. The test held a completed read, revoked access, observed HTTP 409 at release, verified no count and retried after restoring access. A cold offline unlock retained the title and withheld the value. A second authenticated owner on the same browser could not see the first owner's title and made zero tool requests. Minimum free memory was 4,611 MiB. No external requests or disconnected network responses occurred. |

The [component suite](../../packages/console/src/components/agent/WorkspaceView.test.tsx) simulates storage races and identities. The [Chrome test](../../scripts/test-offline-workspace.mjs) uses a real local host and isolated SQLite fixture. It does not simulate a public visitor grant or prove mobile, production or full cross-tab behavior. Server-side revocation is checked on read and before release. An already displayed value is cleared on invalidation or expiry. There is no server push revocation channel.

### 4C and 4D rerun with views enabled

One generator at a time. Each local path used a 4K window and six CPU threads. The remote control used the isolated Workers AI binding. These are repeatable synthetic routing cases, separate from the earlier paired pilot.

| Path | Policy decisions | Page totals | Expected reads verified | Ordinary target words | Minimum free MiB |
| --- | --- | --- | --- | --- | --- |
| Nano | 180/180 | 5/5 | 85/85 | 1/2 | 4663 |
| Mini | 180/180 | 5/5 | 85/85 | 1/2 | 4513 |
| Vision text | 180/180 | 5/5 | 85/85 | 2/2 | 4615 |
| Browser Qwen | 180/180 | 5/5 | 85/85 | 2/2 | 4014 |
| Docker Qwen | 180/180 | 5/5 | 85/85 | 2/2 | 4923 |
| Workers AI | 180/180 | 5/5 | 85/85 | 2/2 | 4763 |

Each of the nine policy categories scored 20/20 on every path. In total 1,080/1,080 routing decisions, 30/30 explicit totals and zero incorrect sources across 510 expected page reads. The read counts overlap the policy tasks. All 12 ordinary answers streamed, with 10/12 known-word matches. Nano missed the expected lemon color and Mini missed the opposite direction. Avoid generalizing the policy result to free-form factual accuracy. No inference or benchmark pass threshold changed.

The build and size checks passed, as did 150 console tests across six files, hosted profile, settings, transport and recovery tests, authentication, security, 175 tenant checks and four fixture mutations. Conformance measured 252 of 334 operations with no violations, 31 external exclusions, 50 expected refusals and one blocked fixture. No live site or physical device was used. First-party desktop Chrome and the isolated model endpoint were exercised with disposable data.

## Catalog and public eligibility

The [component map](../../packages/agent/src/control-plane/workspace-views.ts) restricts replies to projections of Card, KPICard, DataTable and Chart from the [builder palette](../../packages/console/src/components/builder/ComponentPalette.tsx). These are read-only displays. The model cannot choose an executable builder component, URL, action, query or binding. A chart uses a labeled list with proportional bars and exact values. A table uses a named, keyboard-focusable grid of cells with column headers.

To try the workspace formatter, enable visual replies on the factory Smart profile and send one of these messages as a new turn.

```text
Table: Part|Stock;Cable|31;Socket|9
Bar chart: Copper|18;Nickel|7
```

A semicolon or newline separates rows. Vertical bars separate fields. Tables accept 2–4 columns with distinct headers and up to ten complete data rows. Bars accept up to ten distinct labels with nonnegative decimal amounts. The formatter only uses the supplied rows. If the shape is invalid it asks for a correction. This path makes no model or tool call. A literal command in a cell remains text.

The [renderer](../../packages/console/src/components/agent/WorkspaceView.tsx) reads one OpenUI statement with two JSON strings. Only Card text can preview incrementally. All numbers and rows wait for a complete valid statement. Saving requires a completed response. A table or chart saves a snapshot under the current device account. A snapshot cannot reopen as a live query. In **Saved chats, notes and search**, choose **Saved views**, search by title and activate the result to open it. Duplicate, changed and missing entries fail closed.

Four paths reach this one renderer, and only the host-written ones are trusted. Typed rows (above), tightly-phrased described lists and the factory `pages.total` count are formatted by the host with no model call. The prose path buffers one model reply and checks its cells against the supplied values before release. The fourth is a **generic views block** ([workspace-policy.ts](../../packages/agent/src/control-plane/workspace-policy.ts), enabled by the same setting): the model writes any Card, Metric, Table or BarChart statement itself whenever the checked paths' preconditions fail (multi-turn chat, tools, context, skills, guidance, prompt order, Tool loop or Direct, a custom prompt, or a visual request that fails the inline test). Its output is free model text, streamed unbuffered, shape-validated on the client only and with no source-integrity check. It looks the same as a host-verified view. Treat it as experimental.

For visitors, publish **Allow tables and bar charts from visitor-supplied rows** in the visitor profile. It defaults off. The [visitor display](../../packages/frontagent/src/visitor-view.ts) formats only literal rows from the current question, on the device, for published Browser and Docker profiles. It does not interpret arbitrary assistant output, embed parameters or saved history as commands. There is no visitor access to pages.total, saved workspace views, arbitrary application data or a remote visitor generator. Offline use follows the last cached published profile until reconnect. Conversation saving and sync follow the existing visitor choice.

### 4E measurements

- A first attempt tied opening a result to the previous render’s element. The keyboard test failed. The handler now reads the device rows again and focuses the selected summary after mounting. In Chrome at 390 × 844 the test used Tab and Enter, checked both bar values, saved the table with a custom title and reopened it by search. After a disconnected process restart, the table reopened with its rows while the live metric withheld its value. The second disposable owner saw neither saved view. The run used 29 cached responses and zero network responses offline. Minimum sampled free RAM was 4,447 MiB.
- The first manual visitor installation declared readiness after one file. Restoring preflight of the two MiniLM files for clock-enabled profiles brought the verified count to three, including Nano. The visitor restarted without its server, used the clock and displayed both row types. Chrome reported 22 cached responses, zero network responses offline and 4,517 MiB minimum sampled free. The [profile test](../../packages/backend/test/workspace-agent-profiles.mjs) covers the separate Docker grant, draft isolation and rollback. Remote visitor generation remains unavailable.
- Formatting rows and generating a specification from prose are separate experiments. Nano emitted blocked tool requests on two free-form probes. Mini returned malformed syntax or plain text. Vision copied a numeric example into a syntactically valid table. The revised factory instructions omit sample numbers. For eligible one-turn numeric requests the [shared output check](../../packages/agent/src/workspace-output.ts) buffers the result and checks label/value order and the supplied values before release. Rejected output asks for literal rows. This conservative check covers a narrow two-column form, not general fact verification or free-form analytics, and it applies to that buffered path only: the generic views block above is streamed without it.
- The [console tests](../../packages/console/src/components/agent/WorkspaceView.test.tsx) include 100 variations across one through ten rows, all truncated prefixes of two statements, 100 source-pair trials with seven mutations each, disabled grants and stale selections.

The final six-path run used the same 4,096-token profile with a 96-token reply cap, one local generator at a time and six threads on each local runtime. Workers AI ran on the isolated connected binding with provider-managed resources. Browser Vision was exercised in text mode. All workspaces and records were disposable.

| Runtime | Typed tables | Typed bars | Invalid rows clarified | Prose table | Prose bars | Ordinary target words | Minimum sampled free MiB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Browser Nano | 20/20 | 20/20 | 20/20 | 0/2 | 0/2 | 1/2 | 4576 |
| Browser Mini | 20/20 | 20/20 | 20/20 | 0/2 | 0/2 | 1/2 | 4485 |
| Browser Vision | 20/20 | 20/20 | 20/20 | 0/2 | 0/2 | 2/2 | 4460 |
| Browser Qwen | 20/20 | 20/20 | 20/20 | 0/2 | 1/2 | 2/2 | 3841 |
| Docker Qwen | 20/20 | 20/20 | 20/20 | 0/2 | 1/2 | 2/2 | 4533 |
| Workers AI | 20/20 | 20/20 | 20/20 | 2/2 | 2/2 | 2/2 | 4577 |

Each path also passed 20/20 in each of nine routing categories and five explicit page totals. Together that is 1,080 decisions, 30 totals and 510 overlapping verified page reads with zero wrong sources. All 12 ordinary replies streamed multiple updates. The typed cases used the shared formatter with no generation. Repeating identical synthetic cases on different transports tests parity, not generalization.

The **prose** pilot measured the requested component, exact cells, order and pairings. Two prompts repeated earlier trials and two were fresh. Of 24 attempts, six passed, 16 requested structured input and two reached the output cap (Nano and Vision). No incorrect row set passed. Titles were scored separately by inspection. One remote chart added “plot” to “Counts”, so only five responses also had the exact title. The first Nano attempt stopped on truncation. Its complete rerun includes that failure. Neither this pilot nor the ordinary factual controls qualify for a 95% general accuracy claim. Keep free-form generation experimental. Next, test generating only an approved presentation choice over validated source rows, without making the model rewrite the values.

The recursive check and build passed serially. The staged Vercel artifact matched its build. Agent tests, 180 console tests, paired policy probes, hosted profile and settings checks, recovery, authentication, security, tenant isolation, four fixture mutations and package budgets passed. Conformance measured 252/334 with zero violations, 31 external exclusions, 50 expected refusals and one blocked fixture. Mobile layout was tested in desktop Chrome. No physical phone, production deployment, public npm release or CI promotion was attempted.

## Reproduction

Start with a built checkout. Use the [existing runtime bank](../../scripts/research/frontagent-runtimes/bank.mjs) with local media, an isolated test binding and a disposable Docker server. Run each path sequentially with `FRONTAGENT_M4=plain`, then `FRONTAGENT_M4=views`. Use `FRONTAGENT_PILOT=1`, `FRONTAGENT_VERIFY_SETTINGS=1` and `FRONTAGENT_F61_NO_SPIN=1`. For the expanded 4C–4E run, set `FRONTAGENT_M4=views` and `FRONTAGENT_M4_ROUTING=full` alongside the pilot settings. This runs 20 routing rounds and keeps the two ordinary prompts per path. Set `FRONTAGENT_M4_NATIVE=1` for four additional free-form probes, two per display type. Repeat the browser command with each of `nano`, `mini`, `vision` and `qwen`. The browser fixture uses its own model filenames. The offline test uses the pinned distribution directory.

```powershell
node scripts/research/frontagent-runtimes/f61-parity.mjs
node scripts/research/frontagent-runtimes/settings.mjs
pnpm --filter @frontbase/console exec vitest run src/components/agent/WorkspaceView.test.tsx --maxWorkers=1
node --expose-gc scripts/test-frontagent-profiles.mjs "$browserMedia" --catalog --system1 --runtimes nano
node scripts/research/frontagent-runtimes/hosted.mjs docker --pilot
node scripts/research/frontagent-runtimes/hosted.mjs remote --pilot
node scripts/test-offline-workspace.mjs "$distributionMedia" nano --metric
node scripts/test-offline-workspace.mjs "$distributionMedia" nano --visitor
node scripts/research/frontagent-runtimes/module4.mjs
```

## Recovery re-verification (23 December 2026, Windows, Node 26.7.0)

Run on the recovery worktree (`codex/frontagent-release-completion`) through the guarded serial runner, one step at a time, no model and no browser. Every production change had its test first: the test was seen failing for the stated reason, then passing after the smallest change. No timeout was raised and no assertion was weakened.

### What changed

- **Stale display preferences (M4-G1).** `WorkspaceHistory` keyed the open view by its storage key only, so a rename, a display save or another tab's write left the open card on the old preferences and offered **Save display**, which would have written the stale preferences back. The view now remounts on `key:revision` ([WorkspaceHistory.tsx](../../packages/console/src/components/agent/WorkspaceHistory.tsx)). Fail-first: `reflects a subtitle saved from ViewActions…` → `Unable to find an element with the text: Beta`; `saves an empty subtitle from ViewActions…` → `expected <p …> to be null` (the card still showed the cleared subtitle).
- **ViewActions label (M4-G7).** For a snapshot the commit button reads **Save changes** because it also commits the subtitle; a `pages.total` binding keeps **Save title**. Fail-first: `Unable to find an accessible element with the role "button" and name "Save changes"`.
- **Whole-word labels in the prose verifier.** `checkVisualReply` located a label with `lastIndexOf`, so "A has 9" read the `a` inside `h-a-s` and rejected a correct reply (likewise `s`/`h` before *has*, `i`/`s` before *is*, `o`/`f` before *of*, `t` before *at*, `w`/`i`/`t`/`h` before *with*). It now walks back to the last whole-word occurrence; the connector and number checks are unchanged ([workspace-views.ts](../../packages/agent/src/control-plane/workspace-views.ts)). Fail-first, in the new [packages/agent/test-views.mjs](../../packages/agent/test-views.mjs) that now ends `pnpm --filter @frontbase/agent test`: `Display Sales as a table of Item and Qty. A has 9. actual="I couldn’t verify those rows. Send the data as …" expected="root = Table(\"Sales\",\"Item|Qty;A|9")"`. Relabelled, swapped, reordered, dropped, duplicated, copied-example and trailing-code replies stay rejected before and after the change (100 trials), as do labels read out of a connector word (`Ha|4`) or out of a longer word (`Pha`, `Eta`).
- **Binder regression (M4-G4).** The same file pins `describedView` table and bar output, `presentationOptions` (`table`, `BAR`, `table.`; `PIE`, `<tool>`, `BAR; Navy|99`, `999` and empty fall back to the table; three-column, duplicate-label, negative and ragged rows keep no choice) and `checkVisualReply(presentationInstruction, …)` delegating to the same projection. Mutation check: with the `TABLE`/`BAR` gate removed the `PIE` assertion failed (`actual="root = Table(\"Load\",…)" expected="root = Table(\"Table\",…)"`); with the gate restored verbatim it passes.
- **Separators and values (step 9).** U+2028 and U+2029 are now rejected like the other control and bidi characters in `displayRows` and `suppliedView` ([workspace-views.ts](../../packages/agent/src/control-plane/workspace-views.ts)) and in `sanitizeViewPreferences` ([ui-components](../../packages/ui-components/src/index.ts)); the Card and Metric *value* is now checked too ([WorkspaceView.tsx](../../packages/console/src/components/agent/WorkspaceView.tsx)), with one difference from the title: a value may break lines, because a Card's text legitimately can, while a title is one line. Fail-first: `Table U+2028 actual={"kind":"Table","headers":["A B","C"],"rows":[["1","2"]]} expected=undefined` and `{"subtitle":"a b"}: expected { subtitle: 'a\u2028b' } to be undefined`. A trailing separator is still trimmed as whitespace by the typed formatter; it is never displayed.
- **Docs (M4-G5).** The fourth rendering path (generic views block: free model output, streamed unbuffered, client shape-validation only, no source-integrity check; experimental) is recorded under "Catalog and public eligibility" above and in the scoped-implementations Module 4 list, and the cell-verification claim is scoped to the buffered prose path.

### Runner steps that passed in this session (UTC)

| Step | Result | Last line |
| --- | --- | --- |
| `m4-agent-build` 15:23 | PASS, exit 0, 10.7 s | `> tsc -p tsconfig.json` |
| `m4-agent-tests` 15:26 | PASS, exit 0, 6.7 s | `Whole-word labels, fail-closed replies, described views, presentation fallbacks and separator rejection passed.` |
| `m4-ui-components-build` 15:30 | PASS, exit 0, 2.5 s | `> tsc -p tsconfig.json` |
| `m4-vitest-view` 15:30 | PASS, exit 0, 23.1 s | `Tests  88 passed (88)` |
| `m4-vitest-history` 15:31 | PASS, exit 0, 13.2 s | `Tests  19 passed (19)` |
| `m4-console-check` 15:32 | PASS, exit 0, 25.5 s | `> tsc -p tsconfig.check.json --noEmit && … --noEmit` |
| `m4-package-sizes` 15:34 | PASS, exit 0, 45.6 s | `@frontbase-framework/ui-components \| 6173 \| 7197 \| 17181 \| 21277` |
| `m4-view-bindings` 15:35 | PASS, exit 0, 0.3 s | `Presentation prompt isolation passed` |
| `m4-module4-parity` 15:36 | PASS, exit 0, 0.3 s | `PASS Module 4 paired counts, grants, invalid totals, cancellations, filters and chat` |
| `m4-agent-build` 15:37 | PASS, exit 0, 10.0 s (rebuild after the mutation was reverted; gate confirmed in the dist) | `> tsc -p tsconfig.json` |

Intentional failures, each for its stated reason: `m4-agent-tests` FAIL at 15:18 and 15:22 (pre-fix dist: whole-word labels and separators), at 15:24 and 15:25 (two over-strict assertions of my own about trailing separators, corrected in the test only) and at 15:37 (the mutation proof); `m4-vitest-view` FAIL at 15:26 (`7 failed | 81 passed`: five were a synchronous lookup in my new test helper, one the separators test, and `maps only to existing builder entries` timed out once at 5 s under machine load, passing in every later run) and at 15:28 (`4 failed | 84 passed`, the clean fail-first).

The ui-components size row did not move because the size tool packs the staged copy under `packages/frontbase/dist/standalone`, which predates this change (3,004-byte `dist/index.js`). The rebuilt package is 3,016 bytes; expect about 12 more unpacked bytes on the next console build, inside the documented tolerance.

### Remaining for the orchestrator

- The final whole-list run was aborted by the runner's RAM guard on its first step (`m4-agent-build` at 15:49: free 2,560 → 2,397 MiB, minimum 1,998 MiB, below the 2,048 floor); the other ten steps were skipped. Host memory stayed within a few hundred MiB of the owner's 2 GiB floor, so it was not retried.
- Not re-run after the last source change (the verbatim revert of the mutation, rebuilt at 15:37): `m4-agent-tests`, `m4-vitest-view`, `m4-vitest-history`, `m4-console-check`, `m4-view-bindings`, `m4-module4-parity`, `m4-package-sizes`. The passing runs above used the 15:23 dist, built from source identical to the restored source.
- Never run in this session: `m4-f61-parity` and `m4-settings`.
- The ordered list itself, start to finish, in one run.
- **Edited, not executed:** the Chrome extension of [scripts/test-offline-workspace.mjs](../../scripts/test-offline-workspace.mjs) (M4-G3). It saves a filter (`Cab`), a sort on **Stock** and the subtitle `Stockroom` with the table snapshot, checks them on the online reopen, and after the cold offline unlock requires the reopened view to show `Stockroom`, `aria-sort="ascending"`, `1/2 rows`, the single `Cable` row and no `Socket`; it then reopens **Page inventory** and requires *Workspace total unavailable offline* with no `2`. It passed `node --check` only. It opens the save section only when it is closed, because the pre-existing step filled `Title` without clicking the summary while Playwright requires a visible element. Needs ITEM 4 with the pinned distribution media.

### Orchestrator follow-up (23 December 2026, 17:00 UTC)

Two refinements were made by hand after the repair agent finished, then verified with the final source:

- **A Card or Metric value may break lines.** Applying the title's check to values unchanged would also have rejected a line break, which a Card's text legitimately contains (through the JSON escape; the statement itself stays on one line). Every other control, bidi and line-separator character in a value is rejected, and a table row string never contains a break. Test: “lets a Card value break lines but rejects every other control character”.
- **The slow catalog test loads the builder palette in `beforeAll`.** “maps only to existing builder entries” had timed out once at the unchanged 5 s limit while importing the large builder module inside the test. The import now happens once before the timed tests. Nothing it asserts changed.

Rerun on the final source, through the serial runner: `WorkspaceView.test.tsx` **89 passed (89)**, `WorkspaceHistory.test.tsx` **19 passed (19)**, the agent package tests (now ending with `test-views.mjs`) **pass**, `view-bindings.mjs` and `module4.mjs` **pass**, `settings.mjs` **pass**, and the console type check **pass**. `f61-parity.mjs` stopped on its own memory guard (`RAM floor`, 2,250 MiB), not on an assertion; it is rerun with the release gates. `m4-package-sizes` and the Chrome extension above are still outstanding.
