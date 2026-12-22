# FrontAgent Module 4 · First workspace metric

22 December 2026 · [Plan](../plans/frontbase-agent-consolidation.md#module-4-delivery) · [Local foundation handoff](frontagent-foundation-f7.md)

The first test asked for the same page title with the same permissions. Enabling cards changed the decision from an authorized `pages_get` to model generation. The factory Smart router had excluded every profile with views enabled. The [router](../../packages/agent/src/control-plane/workspace-routing.ts) now keeps those profiles eligible. [Instruction assembly](../../packages/agent/src/control-plane/workspace-resolution.ts) avoids adding view guidance to ordinary factory chat. Authored prompts, custom instructions, skills and Direct retain their controls. The first Nano run with views enabled also changed an unrelated direct-control block list. The experiment now fixes that control profile across both arms.

## Try the metric

In the workspace editor, use the factory Smart profile, grant the read-only page list, enable **Settings → Response settings → Allow cards and metrics in replies** and publish. Ask “How many pages can I access?” Under **Save view on this device**, edit the title. Reopen the saved view in **Saved chats, notes and search**. With views off the same question returns a text count.

- The host uses one authorized `pages_list` operation. Only a well-formed explicit total is accepted. A response with ten summaries and a total of 47 means 47. An omitted total never means ten or zero. No generator receives page rows on this route.
- Only a host-confirmed, completed metric can create the `pages.total` binding. The saved definition contains its title and binding only. Conversation messages follow the existing history policy. A copied model string or old snapshot cannot become a live query.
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
- Open work includes live profile revocation while the saved view is open in a full browser, cross-account switch and expiry, reconnect, broader request phrasing, accessible component and visitor eligibility checks. The first metric is an application read and display path. Arbitrary generative UI, free-form chart queries and visitor data access remain outside the tested scope.

## Reproduction

Start with a built checkout. Use the [existing runtime bank](../../scripts/research/frontagent-runtimes/bank.mjs) with local media, an isolated test binding and a disposable Docker server. Run each path sequentially with `FRONTAGENT_M4=plain`, then `FRONTAGENT_M4=views`. Use `FRONTAGENT_PILOT=1`, `FRONTAGENT_VERIFY_SETTINGS=1` and `FRONTAGENT_F61_NO_SPIN=1`. The browser fixture uses its own model filenames. The offline test uses the pinned distribution directory.

```powershell
node scripts/research/frontagent-runtimes/f61-parity.mjs
node scripts/research/frontagent-runtimes/settings.mjs
pnpm --filter @frontbase/console exec vitest run src/components/agent/WorkspaceView.test.tsx --maxWorkers=1
node --expose-gc scripts/test-frontagent-profiles.mjs "$browserMedia" --catalog --system1 --runtimes nano
node scripts/research/frontagent-runtimes/hosted.mjs docker --pilot
node scripts/research/frontagent-runtimes/hosted.mjs remote --pilot
node scripts/test-offline-workspace.mjs "$distributionMedia" nano --metric
```
