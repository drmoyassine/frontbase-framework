# FrontAgent Module 4 · First workspace metric

22 December 2026 · [Plan](../plans/frontbase-agent-consolidation.md#module-4-delivery) · [Local foundation handoff](frontagent-foundation-f7.md)

The first test asked for the same page title with the same permissions. Enabling cards changed the decision from an authorized `pages_get` to model generation. The factory Smart router had excluded every profile with views enabled. The [router](../../packages/agent/src/control-plane/workspace-routing.ts) now keeps those profiles eligible. [Instruction assembly](../../packages/agent/src/control-plane/workspace-resolution.ts) avoids adding view guidance to ordinary factory chat. Authored prompts, custom instructions, skills and Direct retain their controls. The first Nano run with views enabled also changed an unrelated direct-control block list. The experiment now fixes that control profile across both arms.

## Try the metric

In the workspace editor, use the factory Smart profile, grant the read-only page list, enable **Settings → Response settings → Allow cards and metrics in replies** and publish. Ask “How many pages can I access?” Under **Save view on this device**, edit the title. Reopen the saved view in **Saved chats, notes and search**. With views off the same question returns a text count.

- The host uses one authorized `pages_list` operation. Only a well-formed explicit total is accepted. A response with ten summaries and a total of 47 means 47. An omitted total never means ten or zero. No generator receives page rows on this route.
- Only a host-confirmed, completed metric can create the `pages.total` binding. The saved definition contains presentation, binding and identity metadata. It excludes the count, raw rows and session credentials. Conversation messages follow the existing history policy. A copied model string or old snapshot cannot become a live query.
- [Reopening](../../packages/console/src/components/agent/SavedPageMetric.tsx) checks local identity, the definition, published profile, revision, grant and the tool response. A page query update, reconnect or manual refresh requests a new value while open. There is no background subscription to arbitrary server changes. Closing aborts work. No offline subset stands in for the total.
- Custom profiles and other modes do not inherit this shortcut. The parser accepts bounded literal Card and Metric strings. There is no public visitor grant, model-supplied code, SQL, URL or general component executor.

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
- Broader request phrasing, accessible component and visitor eligibility checks remain open. The first metric is an application read and display path. Arbitrary generative UI, free-form chart queries and visitor data access remain outside the tested scope.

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

## Reproduction

Start with a built checkout. Use the [existing runtime bank](../../scripts/research/frontagent-runtimes/bank.mjs) with local media, an isolated test binding and a disposable Docker server. Run each path sequentially with `FRONTAGENT_M4=plain`, then `FRONTAGENT_M4=views`. Use `FRONTAGENT_PILOT=1`, `FRONTAGENT_VERIFY_SETTINGS=1` and `FRONTAGENT_F61_NO_SPIN=1`. For the expanded 4C and 4D run, set `FRONTAGENT_M4=views` and `FRONTAGENT_M4_ROUTING=full` alongside the pilot settings. This runs 20 routing rounds and keeps the two ordinary prompts per path. Repeat the browser command with each of `nano`, `mini`, `vision` and `qwen`. The browser fixture uses its own model filenames. The offline test uses the pinned distribution directory.

```powershell
node scripts/research/frontagent-runtimes/f61-parity.mjs
node scripts/research/frontagent-runtimes/settings.mjs
pnpm --filter @frontbase/console exec vitest run src/components/agent/WorkspaceView.test.tsx --maxWorkers=1
node --expose-gc scripts/test-frontagent-profiles.mjs "$browserMedia" --catalog --system1 --runtimes nano
node scripts/research/frontagent-runtimes/hosted.mjs docker --pilot
node scripts/research/frontagent-runtimes/hosted.mjs remote --pilot
node scripts/test-offline-workspace.mjs "$distributionMedia" nano --metric
```
