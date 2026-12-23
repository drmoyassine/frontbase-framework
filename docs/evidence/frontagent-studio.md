# FrontAgent Studio verification

See [Sprint 3G](frontagent-studio-3g.md) for Smart answer controls, revision checks and runtime diagnostics.

## Signed-in recovery

The [application acceptance test](../../scripts/test-frontagent-offline-app.mjs) ran on SQLite and a fresh PostgreSQL 17 schema. Two Chromium contexts shared a test identity. A saved note reached the second browser. It went offline while the first browser cleared the note. On reconnect and sync the open editor cleared without a reload. A clean third profile recovered a replacement note, the prior signed-in conversation and a personal app record. Both inquiry conflict choices, a revoked session, an unrelated user and guest isolation passed. The test uses real storage, sessions and sync, with simulated identity and inference endpoints. The database was shut down after the test.

One PostgreSQL run returned “Draft unavailable” during conflict recovery while the console build was changing files served by the test. The full run passed with stable assets. The exact cause is unconfirmed. Avoid rebuilding the console during this fixture. The separate [shell test](../../scripts/test-frontagent-offline.mjs) passed interrupted upgrade and mobile-sized Chromium checks. A new empty profile models complete client loss. It does not recover unsynced data or exercise operating-system eviction.

The [workspace profile suite](../../packages/backend/test/workspace-agent-profiles.mjs) and [workspace model suite](../../packages/backend/test/workspace-models.mjs) passed, including separate serving and editing instances. Live cancellation and grant changes across all providers still need a controlled provider environment. Device qualification requires prepared browsers on physical devices and distinct authorized production identities. No production identity or device settings were changed for these tests.

### Verification on the discovery branch

The serial workspace check and build passed, along with the console pin, package budgets, per-host smoke tests and offline replication. The console and offline builder suite passed 248 tests across 30 files with `--maxWorkers=1 --testTimeout=30000`. Two larger editor cases timed out at Vitest's five-second default. They finished in 5.08 s and 4.86 s in the diagnostic run. No assertions or repository timeout defaults were changed for that rerun.

## Module 1 discovery

The console uses the same [authorized catalog](../../packages/console/src/components/agent/workspaceDiscovery.ts) for search and browser-turn references. Manual search includes saved views. The browser retains each agent's tool and skill policy, the English MiniLM cutoff of 0.45, the order of granted tools and the explicit source switches. A direct authorized read can complete without generation. Attachments bypass local retrieval. Hosted agents use their server catalog and do not query the device's private store.

Per turn, reuse one query embedding. Only enabled private sources join the ephemeral batch. PGlite stores encrypted private records and caches vectors for catalog descriptions. Query vectors and automatic private excerpts are excluded from the persistent index. Rank matches across sources, recheck page metadata, note content and saved view titles before insertion, then apply the profile limit. A failed lookup cannot widen grants. These are bounded candidates, so large collections can have false negatives. Manual search can scan additional batches.

Run the [benchmark](../../scripts/test-frontagent-profiles.mjs) with `node --expose-gc scripts/test-frontagent-profiles.mjs <model-directory> --catalog --system1 --discovery` after the console build. It boots the real PGlite worker on a disposable origin with a simulated sync service. Each model receives the same 31 requests plus separate positive probes for notes, pages, views, Gallery, removing a grant and forgetting a note. This is a test of text turns, including the Vision profile. Do not infer visual grounding from it.

### 93-turn comparison

The reference is [policy B](frontagent-catalog-policies.md) on the same machine. All runs used 4K and six decoder threads with one active model at a time. Discovery used all four local reference switches, three unrelated private records and the builder catalog. The first measured discovery run overlapped integration checks and a build. The repeat ran by itself. Historical machine load differed, so these timings do not isolate the cost of a single feature.

| Profile | Exact reads | Unwanted tool calls with grants | Warm median to text, historical → loaded → isolated | Median reused tokens, historical → discovery |
| --- | ---: | ---: | ---: | ---: |
| Nano | 6/7 | 0/12 | 0.70 → 2.91 → 1.94 s | 38.5 → 38.5 |
| Mini | 7/7 | 0/12 | 1.01 → 3.05 → 1.96 s | 38.5 → 38.5 |
| Vision | 7/7 | 0/12 | 1.09 → 4.88 → 2.25 s | 38.5 → 38.5 |

Warm medians use 14 generated turns per full-grant profile, excluding the first and four deterministic reads. Cache reuse uses the first generation pass. All 90 non-date replies matched the baseline. Three date answers changed. Nano was offered only the correct engine status tool but asked for confirmation instead of using it. There were no unexpected reference injections. Each profile passed the separate positive probes with 384-dimensional vectors, including removal of the skill grant and note. The synthetic service acknowledges writes for the benchmark only. Use the separate signed-in sync fixture to assess durability.

In the isolated repeat, median first-pass prompt processing took 232, 419 and 414 ms respectively. Median tool ranking took 315, 302 and 310 ms. Model input processing was faster than the historical run, but first text was slower. Profile database and worker calls before expanding automatic lookup. Unchecked sources remain off. Free system RAM sampled at turn boundaries never went below 5,352 MiB in that repeat.

## Production at 2324c198

[#70](https://github.com/drmoyassine/frontbase-framework/pull/70) followed #68 and #69. All passed 13 pull request checks. [Main contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/49524837882) passed. The following observations apply to that revision only.

| Deployment | Evidence | Offline asset requests |
| --- | --- | ---: |
| Study in USA | Worker `a9c71120-0ac4-47fb-ac33-32713006401b`, 23 bindings. Published revision 1 on browser Qwen used the date tool once in two passes and made zero calls for a page lookup without a page grant. | 75/75 |
| Frontbase Cloud | Worker `4d304b47-7474-4807-98d3-efd556881f1d`, 17 bindings. Both admin paths checked. No billing operations. | 130/130 |
| VPS | Compose finished at 11:09:41 UTC. Published revision 4 answered the same date request with Nano and Docker Qwen. Docker showed first text at 4.26 s and finished at 5.50 s. Per-pass usage was unavailable. Nano, 8K and both original options were restored and verified after reload. | 75/75 |

All three served the admin entry, kept first-admin setup closed, rejected anonymous model discovery with 401 and matched the SDK and hydration assets. Both signed-in chats showed zero pending changes. A disconnected fresh tab opened the VPS home page. Study's sampled university page refused saving as intended. Isolated Node tests also exercised wrong-passphrase denial, private draft recovery across restarts, competing edits, preservation of the server version and opt-out. No production passphrase was set. Cross-device identity, physical storage pressure, private production builder recovery and held-out signed production forms still need device and account evidence.

## Offline reliability and Module 0

- The [published app exercise](../../scripts/test-frontagent-offline-app.mjs) queued a personal copy twice across a reload, received one synced receipt and made zero inquiry submissions. The [live renderer fixture](../../packages/backend/test/live-layout-serving.mjs) checks that private inbox forms do not carry a workflow ticket.
- The [published profile fixture](../../packages/backend/test/workspace-agent-profiles.mjs) passed with an aborted review, a revoked grant during connected tool discovery, unlisted source and model pairs, and a permitted, streamed, tool-free handoff. This fixture uses isolated SQLite and a simulated model. The [model tests](../../packages/backend/test/workspace-models.mjs) also passed.
- 212 console tests passed across 27 files. They include bounded local references before the question, revalidation of deleted records and exhausted read failures. The agent may explain a transient service error only for an explicitly read-only operation. Permissions, cancellation and ambiguous writes still fail closed.
- Use **Prompt → Live context** for device lookups and **Loop → Run tool** for unavailable reads. **Loop → Reply or clarify** controls reviewed transfers. An empty list permits any ready hosted destination when handoff is enabled. A list restricts it to exact provider and model pairs. Only the reviewed question is sent. No automatic switching, local notes, history or attachments.
- The isolated Wrangler binding rejected the former Workers AI default with Cloudflare error 5028. [Cloudflare’s model guidance](https://developers.cloudflare.com/changelog/product/workers-ai/) lists Gemma 4 as a replacement. With a temporary SQLite workspace, `@cf/google/gemma-4-26b-a4b-it` streamed five text deltas for the greeting, then took two passes with one successful `pages_list` read to return the test title Cobalt. A `pages_update` request was denied with HTTP 403. The published profile used read-only tools, temperature 0.1 and a 256-token output cap. No customer data was sent. The default applies only to the implicit Workers AI binding.
- The [offline shell test](../../scripts/test-frontagent-offline.mjs) passed with simulated eviction, a timed-out download, a failed pointer swap and a mobile Chromium viewport. The signed-in browser fixture exercised both conflict choices and revocation. These checks do not establish production identity isolation or recovery on physical phones.

## Inquiry rollout and offline reopening

[PR #67](https://github.com/drmoyassine/frontbase-framework/pull/67) passed 13 checks. [Main contracts](https://github.com/drmoyassine/frontbase-framework/actions/runs/49496731930) passed at `26d92371b29af6eb312cfca1fe54a7185d2edd3b`. This revision includes selected-field saving and conflict controls on an open inquiry page.

| Host | Deployed revision evidence | Offline assets fetched |
| --- | --- | ---: |
| Study in USA | Worker `436afeff-0df3-4147-bfc2-7de379ddaebc` at 100%. The published Dominican University page also responded successfully. | 74/74 |
| Frontbase Cloud | Worker `d4c86a31-eec5-464c-bad8-4d24cd1afb05` at 100%. Both admin entries matched. Existing billing configuration stayed in place. No transactions were initiated. | 55/55 |
| Self-hosted VPS | EasyPanel completed the main Compose deployment at 08:42:57 UTC. The console changed to `index-HK-KHAL0-217389902595878.js`. Nine transient fetch failures cleared on a full second pass. | 74/74 |

Each host returned 200 for the admin entry, reported closed first-admin setup, denied anonymous model access with 401 and served matching visitor SDK, implementation and hydration assets with the draft controls. An anonymous snapshot request qualified on the VPS home page. Both sampled Study in USA pages returned `no-store`. These probes did not exercise personal accounts, submit inquiries or change published content.

### Local follow-up

The [renderer tests](../../packages/backend/test/live-layout-serving.mjs) check the anonymous editor against the separate signed response, including zero ticket issuance for the editor. The [Chromium exercise](../../scripts/test-frontagent-offline-app.mjs) uses the form renderer, hydration bundle, visitor SDK and service worker in a local fixture. It saves online, closes the tab, opens a blank offline editor, explicitly restores and edits, then recovers online with a fresh ticket. The test observes zero submission requests. Removing the cached hydration script changes the save message to advise keeping the tab open. An online 403 removes the cached editor. A separate pair of signed-in contexts resolves draft conflicts in both directions.

Cold reopening requires a suitable public page and a prepared browser. This follow-up still needs production qualification, including cross-device recovery with real identities. Workflow submission stays online.

A dual-console build also exposed an npm staging problem. With the platform console staged alongside the community console, the framework archive measured 41,389,299 bytes and the console archive 31,622,648 bytes. Reproducing that build with the [staging exclusion](../../packages/frontbase/stage.mjs) preserved the original Cloud tree and reduced the public archives to 26,632,711 and 16,862,898 bytes respectively. All 11 archives passed the original [size checks](../../scripts/quality/package-sizes.mjs). No packages were published.

## December 15 rollout

[PR #65](https://github.com/drmoyassine/frontbase-framework/pull/65) and [PR #66](https://github.com/drmoyassine/frontbase-framework/pull/66) each passed 13 checks before merge. [Contracts on the merged revision](https://github.com/drmoyassine/frontbase-framework/actions/runs/49478623054) passed at `c37ef32b879d4d87dfae6d16b6d16be1f91500c2`.

| Host | Evidence |
| --- | --- |
| Study in USA | Cloudflare version `4132df52-275f-413e-9844-51ae78eaaa95` at 100%. The admin entry matched the build. A published university page responded successfully. |
| Frontbase Cloud | Cloudflare version `4c4e528b-c7ec-4d38-b50e-66af66bee294` at 100%. A zero-traffic probe caught a missing live Stripe acknowledgment. The operator approved keeping live billing. The original 16 bindings were retained and the acknowledgment was added. Both admin entry hashes matched before and after promotion. No payment was attempted. |
| Self-hosted VPS | EasyPanel reported success for the #66 Compose deployment on main at 06:31:34 UTC. The console changed to `index-EoU7Flit-116003304770538.js`. |

All three returned HTTP 200 for health, closed setup and HTTP 401 for the unauthenticated workspace model catalog. The FrontAgent entry and its imported implementation matched the build byte for byte, including the form draft and receipt APIs. These probes do not qualify signed-in inference, new builder controls or a payment.

## Native inquiry draft controls

On `codex/offline-forms-recovery`, [form properties](../../packages/console/src/components/builder/form/OfflineDraftSettings.tsx) offer published profiles and explicit field selection. The [renderer](../../packages/edge-core/src/ssr/components/publicForm.ts) rechecks eligibility. [Hydration](../../packages/hydrate/src/form-drafts.ts) keeps save and restore independent from the normal server submission.

On Windows the serial workspace check and build passed. The form suite passed 12 tests. The [browser fixture](../../scripts/test-frontagent-offline-app.mjs) uses the real native inquiry markup, hydration source, built visitor SDK, PGlite, local API, SQLite and disposable app sessions with a simulated identity provider. It verifies field selection, preserving a fresh ticket, offline edits, reconnect, deletion, identity changes and both conflict choices across two Chromium contexts. The native intake fixture separately covers tenant checks, retry and stale publications. These checks use synthetic records on loopback. They do not prove independent physical devices, production identity providers or offline reopening of signed pages. See [operating constraints](../guides/offline.md#saving-a-form-for-later).

## Studio baseline

Updated 2026-12-15. [PR #64](https://github.com/drmoyassine/frontbase-framework/pull/64) merged the first Studio implementation. [The plan](../plans/frontbase-agent-consolidation.md#module-0--unified-frontagent-configuration) is the acceptance checklist. The local interactive Studio mock is the UX reference. It was neither embedded nor published as part of this work.

## Production rollout on December 15

[PR #64](https://github.com/drmoyassine/frontbase-framework/pull/64) merged as `c7edaacf` with the same tree as the passing review head. Study in USA served Cloudflare version `0414732b-ef0c-4a6e-b33c-2b106fca70b5` at 100% after a zero-traffic probe with 23 unchanged bindings. EasyPanel completed the main deployment for #64 at 03:58:17 UTC after the management call timed out. Both hosts returned health 200, setup closed and anonymous model discovery 401. Both shells contained the new instruction ordering controls. The two builds have different entry assets.

Signed-in Studio tests used Published and a read-only tool. Times come from the Steps panel and include start-up. Do not compare them as warm inference benchmarks.

| Host | Profile | Task | First text | Complete |
| --- | --- | --- | --- | --- |
| Study in USA | Revision 1, browser Qwen 4K | Ask for date and time, explicitly request local_date | 31.84 s | 38.43 s |
| Study in USA | Same | Ask for time without naming a tool | 41.59 s | 48.54 s |
| VPS | Revision 4, Docker Qwen | Ask for date and time, explicitly request local_date | 4.88 s | 6.77 s |
| VPS | Same | Count to ten, no tools | 1.04 s | 3.10 s |
| VPS | Revision 4, browser Nano 8K | Ask for time without naming a tool | 7.51 s | 8.50 s |

All four time turns showed one local_date call, a result and a second model pass. Nano reported MiniLM ready. Study in USA fell back to granted tools both times. Settings reproduced HTTP 502 on its MiniLM tokenizer, including after Retry. The three static worker and runtime assets matched local bytes. The tokenizer itself matched its public pin when fetched from the development machine. Edge response metadata was not observed directly. The [isolated tokenizer repair and signed-in retest](frontagent-tokenizer-recovery.md) subsequently restored MiniLM on Study in USA.

Study in USA had no ready remote source. Lightning endpoints were blocked or rejected. The Kaggle API reported QUEUED for over ten minutes. Frontbase recorded a stop request. The latest visible version on Kaggle was dated December 5, so neither a new execution nor its cancellation could be verified. Both original browser selections were restored. No profile revision was published.

A separate run with a disposable local workspace and live Workers AI GLM 4.7 Flash returned two HTTP 200 responses, called pages_list once, streamed the synthetic title in 19 updates and returned 403 for pages_update. This exercise used an in-memory SQLite workspace, a temporary provider connection and an adapter limiting output to 512 tokens. It does not establish a remote turn through either production host.

## What to exercise

Open the editor with the existing administrator shortcut in Settings → FrontAgent. Use Prompt, Loop and Settings to edit one draft. Test with free text before publishing. Change permissions, save, publish and roll back. Run the same request using each source. An unavailable feature should be explained or hidden. The rendered prompt, permissions, model input and recorded events should agree.

| Module | Current behavior | Remaining acceptance work |
| --- | --- | --- |
| 0A | Native browser, Docker and remote drafts and published turns share the runner. Hosted drafts require an administrator. The server rebuilds the available catalog and intersects draft requests with published grants. | Verify provider-specific controls on live accounts, text-only paths and visitor parity. |
| 0B | Reorder instruction groups with a pointer or keyboard. Preview an example, edit tool guidance and reset order. Role and screen use approved labels. Tool guidance is omitted when no tool is offered. | Broader retrieval and history placement, supported template overrides and exact hosted input inspection. |
| 0C | Direct, Tool loop and Smart preserve grants. Model pass and tool call limits are independent. Reads serialize by default. Opt in to native batches of up to four reads. Writes and unknown operations run alone. | Broader failure policy and comparable discovery quality. Hosted Smart uses keywords. Browser Smart can use MiniLM. |
| 0D | Shared temperature, output limit, Top P and up to four stop phrases where supported. wllama adds Top K, Min P, repetition penalty, threads, prefix reuse and 0–15 minutes of parked session retention. | Fallback chain, provider-specific validation and empirical sampler verification. |
| 0E | Short-lived single-use review binds the principal, tenant, revision, operation, arguments and connected installation. All connected MCP tools require review, regardless of remote hints. Only explicit transient reads retry. | Recheck cancellation and in-flight permission changes against real installations. |
| 1 | Published grants constrain semantic selection. Device-only opt-ins cover notes, saved page names, view titles and component descriptions. Local references disable tools for that turn. | Quality, deletion and cross-account tests on actual personal catalogs. |
| 2 | Compact text using a conservative UTF-8 estimate and output reserve. Retain recent exchanges, excerpts and identifiers. | Tokenizer measurements, image budgeting and durable tiered memory. |
| 3 | Browser Qwen can use the existing Smart complexity signal. | Independent complexity classification, ambiguity testing and enforceable thinking budgets. |
| 4 | Restricted OpenUI statements render Card or Metric. Title edits persist locally. | Reactive bindings and safe additional components. |
| 5 | A visual condition can select a direct reply for a first turn, follow-up or image. Steps show event times. Stats shows browser context use or hosted token counts per pass when reported. | Editable general graph, timing and token attribution per node. |
| 6 | A temporary read-only WebMCP screen tool is opt-in and revocable. | Native browser integration, scoped DevTools commands and visual verification. |
| 7 | Opt-in second opinion sends one explicitly reviewed text message to a selected hosted model. | Authorized automatic fallback, durable queue, cancellation and restart. |
| 8 | A human can delegate one reviewed message to a published Docker visitor persona using its public instructions. No inherited history, skills, tools or nested calls. Server rechecks the selected revision. | General agent delegation, child-run tracing, collaboration, scheduling and management. |

## Verification boundaries

- [All 13 GitHub checks at 37d3240b](https://github.com/drmoyassine/frontbase-framework/actions/runs/49453538323) passed, including the mutation jobs. [The workflow](../../.github/workflows/contracts.yml) uses an isolated PostgreSQL service. Local SQLite and loopback PostgreSQL tests cover workspace drafts and personal sync. Test principals stand in for a live identity provider.
- Local Chrome with synthetic workspace accounts exercised draft publication, direct branching, responsive layout at 375 CSS pixels and real wllama Nano generation at 4K. One run recorded the branch at 23 ms, first visible text at 4.44 s and completion at 4.77 s with zero tool calls. This is a smoke check with semantic selection disabled. It does not establish general latency or routing quality.
- Backend tests use controlled model streams, real application routes and test databases. They check native tool execution, one-shot approvals and stale reviewer rejection. The live VPS check used its existing deployment for a Nano greeting and a time request. The branch has not been deployed to the VPS or Study in USA.
- Offline browser tests inject a quota failure during promotion, simulate cache loss and exercise a narrow Chromium viewport. Physical phones, actual disk pressure, disconnected live builder edits on both hosts, two signed-in devices and offline live-layout submissions remain open.

## Studio follow-up

- [Browser harness](../../packages/agent/src/browser-turn_test.ts) checks the last pass against a provider that disregards the request to stop using tools. [Dispatch tests](../../packages/console/src/components/agent/workspaceDispatch.test.ts) cover the read limit, write barriers, cancellation and malformed settings.
- [Docker binding fixture](../../packages/backend/test/workspace-agent-profiles.mjs) and [provider fixture](../../packages/backend/test/workspace-models.mjs) check draft permissions, publication and rollback, instruction order, stop parameters and a native read against a workspace page. Provider responses are simulated. A draft cannot add a tool, override a published Direct policy or use the handoff route.
- [Studio acceptance](../../scripts/test-frontagent-studio.mjs) uses Vite, Chromium, a disposable SQLite database and a synthetic owner. It checks ordering, 375-pixel and desktop layouts, draft isolation, published limits and settings. An optional local Nano file adds a 4K turn with no external downloads. A branch on the first message is part of this fixture only.
- A separate local Worker and disposable D1 exercise checked wrong and correct passphrases after an offline restart. A private draft and note survived a browser restart and reached the server after review. When another client changed the server page, the operator created a distinct private copy. Both pages remained private and the original retained the other client's edit. Inference was excluded from this recovery run.

### Combined builder and model exercise

With the compiled Worker on loopback and a fresh D1 database, a signed-in owner downloaded Nano and MiniLM on first use. With the origin stopped, Chrome rejected an incorrect passphrase and reopened with the correct one. A new offline page survived reload. A search for “photo gallery” returned Gallery first. Nano answered “Hi” offline. Both the note and chat reopened after restarting Chrome. After reconnection, explicit review created a private server page. Two conversation records and two memory records reached the server. Turning off sync survived reload.

The conflict rerun used this new page in the same disposable Worker database. After the first client edited the page offline, a second signed-in browser changed the server title. The first client saw a conflict. Explicit review returned HTTP 201 for a separate private page. The API confirmed that the original stayed private with the second client's edit intact.

In the Studio fixture, a separate 4K Nano turn on a published profile took 4.16 seconds to first text and 4.57 seconds overall. With “How” as a stop phrase, the observed reply ended after “Hello!” instead of continuing with “How can I assist you today?”. This comparison establishes that stop phrases reached wllama. Repetition penalty was checked at the adapter boundary.

## Signed-in sync

[The application test](../../scripts/test-frontagent-offline-app.mjs) passed against in-memory SQLite and isolated PostgreSQL 16. Two Chromium contexts got separate opaque HttpOnly session cookies for the same app principal through loopback sign-in. The first wrote a record. The second read it, went offline and edited it. The first made a conflicting change. The second reconnected, selected its local version and the first retrieved it. Both saw the same saved conversation. Revocation returned 401. A new principal saw neither the record nor the conversation. The real Frontbase app session and API paths were used with a simulated upstream identity service and hosted model. No external account was modified.

On 37d3240b, 201 console tests, four native harness tests, the agent package checks, both hosted adapter fixtures, all 11 package budgets, the host smoke suite, workspace check and build, staged asset validation, SQLite sync and offline builder tests passed locally. Earlier checks also covered the live layout, native form, workflow and translation suites. The GitHub workflow reruns the app test on both database engines.

## Serial offline browser runs

The [visitor model test](../../scripts/test-offline-visitor-model.mjs) serves pinned decoder files on loopback and runs one profile in an isolated Chrome context. The server fixture simulates a lost acknowledgement, keeps its operation ledger and changes the guest identity. Each passing test installs the decoder once, closes the page, reopens offline, saves a note, generates another reply without downloading again, reopens while disconnected, reconnects and confirms two distinct turns and one note after retries. The new identity sees no saved records. Opting out survives reload.

| Browser profile | Starting available RAM | Lowest sampled available RAM | Result |
| --- | --- | --- | --- |
| Nano | 7,604 MiB | 6,438 MiB | Passed |
| Mini | 7,539 MiB | 6,265 MiB | Passed |
| Vision | 7,570 MiB | 6,274 MiB | Passed with text |
| Qwen | 7,571 MiB | 5,632 MiB | Passed with text after a separate download and reopen |

These are the serial results for 37d3240b. Free RAM is machine-wide. The short responses test storage and recovery. The output cap cut off some replies, so the tests do not establish conversational quality. Nano, Mini and Vision previously passed with roughly 3 GiB free at start. An earlier Qwen prefetch run started with 3,266 MiB free and completed installation. The browser closed at the 1,400 MiB guard when the sample reached 1,389 MiB during inference. The test now asks for 3,840 MiB available before starting Qwen. This is a test precaution, not a measured minimum for the product. Image inference, a physical mobile device, a live identity provider and the production sync backend are outside this test. The backend replay and isolation checks run separately.

The [live renderer fixture](../../packages/backend/test/live-layout-serving.mjs) checks the published guide, cookie and authorization exclusions, audience state, list, preview, form and record-backed routes. The ordinary visit stays on the existing no-store policy. Only the explicitly requested anonymous representation can be stored for offline reading.

## Repeatable checks

Run the workspace checks and build first. Stage and check the example console. Use one test worker on low-memory machines.

```sh
pnpm -r --workspace-concurrency=1 check
pnpm -r --workspace-concurrency=1 build
pnpm console:build -- --skip-build
pnpm console:check
node scripts/test-frontagent-studio.mjs
# Optional real Nano inference with the pinned GGUF
node scripts/test-frontagent-studio.mjs /path/to/lfm230.gguf
pnpm --filter @frontbase/console exec vitest run --maxWorkers=1 src/components/agent --testTimeout=15000
node packages/backend/test/workspace-agent-profiles.mjs
node packages/backend/test/workspace-models.mjs
node packages/backend/test/offline-sync.mjs
node packages/backend/test/offline-builder.mjs
node scripts/test-frontagent-offline.mjs
node scripts/test-frontagent-offline-app.mjs
node scripts/quality/package-sizes.mjs
pnpm --filter @frontbase/backend test:live-layout
```

For real inference, run the following command once per profile with matching files. Use the local Chrome executable via `CHROME_EXE` or install the Playwright browser. The test uses local files only. Replace `nano` with `mini`, `vision` or `qwen` and change the decoder accordingly.

```sh
node scripts/test-offline-visitor-model.mjs nano /path/to/decoder.gguf /path/to/model_int8.onnx /path/to/tokenizer.json
```

## Rechecking private context before use

On December 15, a controlled ranking test reproduced a forgotten note appearing in the assembled browser prompt at `26d92371`. The note was removed while a second source was being read. The follow-up checks the selected records by local key after ranking. Only unchanged excerpts enter the prompt. The same check protects search and note insertion. Storage keys stay out of the ranking request and prompt.

- [Retrieval tests](../../packages/console/src/components/agent/localReferenceTurn.test.ts) exercise a simulated semantic ranking and the keyword path, including a deleted note, changed note, deleted view, cancellation, workspace switch and unchanged transcript.
- [History tests](../../packages/console/src/components/agent/WorkspaceHistory.test.tsx) cover insertion, Forget, and stale clicks on both the note and a search result.

All nine cases passed locally. These checks apply after a change reaches the current device and before insertion. A disconnected device cannot observe a deletion elsewhere until sync. Removing a note does not rewrite messages or recall an already-dispatched prompt. No inference benchmark or production identity was used for this fixture.
