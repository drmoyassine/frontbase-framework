# Cloud Workspace Agent pilot

## Cloud v97 console editor fix, 2 January 2027

Worker source `d75d75fe` on `codex/cloud-console-editor-exclusion` builds from main `69b3b248`. The Cloud /admin shell, deep links and inference frame were receiving the frontend editing script. The middleware now skips the Cloud console path before processing HTML. Public site editing and the self-hosted path rules are unchanged. The new Cloud check failed on the old implementation. Serial workspace checks and build, the committed Vercel snapshot check, 31 Cloud checks, the self-hosted smoke suite, 15 frontend editing groups and 5 browser error tests passed on the fix.

All 216 static files and the PostgreSQL module matched v96. The 23 bindings, runtime and handlers also matched. Zero-traffic deployment `0242db78-cc60-425a-a31b-7b04f7abdffd` verified that ordinary traffic had the editor while the v97 override excluded it. Deployment `97f03a1b-1ed1-47b5-bf62-9624a967c8ba` moved 100% to `1d824a45-fdf9-41f7-9f19-21e239fb96ba`. Twelve checks passed both before and after promotion, including the admin HTML, bundle digest, inference frame isolation, SDK, anonymous agent denials and edit capability. No signed-in production changes, SQL, domain changes or other host deployments. Rollback point is v96 `63c5ffac-2cfe-4a2a-ab8f-7ac6411d19bd` after verifying the active version is still v97. A rollback would restore the unwanted script.

### Separate browser inference investigation

Replayed a question about the Site Editor using staged Cloud assets, the local workspace fixture and pinned Nano and MiniLM files with no external requests. The live console runs without cross-origin isolation. The existing six-thread test enables it. In local Playwright WebKit with both ephemeral and persistent profiles, the private filesystem API (navigator.storage.getDirectory) was absent. MiniLM files loaded. The wllama cache constructor raised “No supported storage backend found” before requesting the GGUF. The workspace wrapper emitted the generic reply failure. Chromium with the API loaded the GGUF but reached the output limit for the same question in the fixture. The editor script was absent during reproduction. Neither run establishes the cause on a physical iPad. Keep mobile qualification open and distinguish storage, model load and generation errors with safe user-facing messages in follow-up work.

## Cloud v96 deployment, 2 January 2027

[PR #114](https://github.com/drmoyassine/frontbase-framework/pull/114) merged at `9f7a638e`. [Fourteen PR checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/53270857919) and the [post-merge gate](https://github.com/drmoyassine/frontbase-framework/actions/runs/53274098985) passed. The merge tree matches the PR head. The first archive run exceeded the backend compressed limit by 150 bytes. Reusing an existing type instead of expanding it in the declaration brought the backend to 2,479,968 bytes against 2,482,624 allowed locally. All 11 package budgets passed unchanged. Installer JavaScript matched before and after. Five installer mutation controls passed.

The v96 upload preceded that type-only fix. Clean serial workspace checks, builds, Vercel snapshot and 29 Cloud smoke checks passed. Repeated Worker builds differed at redundant strict-mode directives. A final rebuild reproduced all 218 upload files byte for byte, including the Worker (SHA-256 `d8a12ec9fb7231fa02de9c3950c01337f73d83400337781df62b67d5a71fc5f6`). Build determinism remains worth tracking.

Two fresh signed-in owners tested the 0% candidate with the real Cloud database. Both had a working starter without an assignment. Each could read its own Home page. Cross-project requests, the other owner's page ID and stale tags were rejected. The editor opened all seven tabs. Real browser Nano and MiniLM returned the requested test word and executed an exact page read. Revocation blocked both the previous tag and a new read. Both owners signed out. One disposable workspace was removed. Cleanup of the other expired at the database confirmation step. It had no published pages or billing records.

Deployment `c90b6430-2bcb-4b9b-8b28-c56fac93607f` moved 100% to v96 `63c5ffac-2cfe-4a2a-ab8f-7ac6411d19bd`. The only additional binding was the browser switch. Ordinary requests verified the console bundle hash, Pages, AI Agents, inference frame and SDK. Anonymous agent and profile requests both returned 401. Signed-in verification ran on this same version before promotion. The conditional heading edit used a local disposable project. No hosted model was enabled.

Rollback to v95 `281a9cb8-7257-45e5-845b-63f173a16464` only after checking that the active release still matches. Verify the prior console bundle, agent availability and protected routes again. Preserve project data and active profiles. Independent self-hosted deployments have separate release records.

## Browser startup and guided drafts, 2 January 2027

Set `FRONTBASE_WORKSPACE_BROWSER=1` on Cloud to offer a browser starter to authenticated project managers. Remove the switch or restore the prior Worker version to roll back. Explicit project assignments remain authoritative. A malformed assignment fails closed. GET does not persist a profile. Existing saved states, including a disabled agent, take precedence. Editors require an explicit grant. Impersonation, platform administration and visitors remain outside this route.

The starter uses Nano and MiniLM after device consent. It exposes only page listing and exact reads through the shared profile. A slow catalogue holds the first message in the composer. Hosted inference needs separate assignments and consent. This change does not enable a provider.

Studio Test, docked Copilot and floating Copilot share the chat controller and OpenUI renderer. The supplied chart fixture exercises all three. The browser test uses Chrome and the native document API. Sharing a screen check on Pages grants no editor actions. Stopping and sharing again invalidates prior handles. The existing editor approval path remains separate. There is no debugger or AG-UI dependency in the tenant app.

The coach uses a selected plain Heading and renders the model reply as editable text. It never executes instructions in a reply. The browser rechecks the agent revision and the existing Builder draft API checks the account, page hash and timestamp. A saved result must be read back. Undo requires the same checks. Publication remains a separate Builder operation. Test with `node scripts/qualify-cloud-workspace.mjs <pinned-media>` and `node scripts/test-cloud-copilot.mjs`.

The signed local test used two project tabs and real Nano with MiniLM at 4,096 context. It delayed the model catalogue through the first Enter, generated a reply, resolved an exact page among competing titles and refused it after revocation. A selected fixture heading exercised decline, explicit editing of the proposed text, conditional save, persisted readback, undo and a competing save. The Cloud smoke separately publishes and withdraws disposable pages for two owners. No live customer page was published. Chrome with WebMCP enabled passed editor read, decline, one approval, stale handle and no mutation (`node scripts/qualify-cloud-workspace.mjs --native-ui-only`). A controlled provider exercised per-turn consent. These functional checks do not measure writing quality or qualify live hosted inference.

### Earlier pilot evidence

2 January 2027 · Developer Preview · Local verification against the source branch based on `e1fb1380`. The initial [review](../plans/frontagent-cloud-architecture-review.md) and [failure probes](frontagent-cloud-architecture-probes.md) describe the earlier implementation. The original source checks ran in isolation. The Cloud rollout below followed those checks.

## Cloud rollout on 2 January 2027

[PR #111](https://github.com/drmoyassine/frontbase-framework/pull/111) reconciled the pilot with #109 and #110. [All 14 checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/53206034184) passed. Merge `769d3f2e` has the same tree as `8d355676`. [Main CI](https://github.com/drmoyassine/frontbase-framework/actions/runs/53208416605) passed. Serial local checks and builds, the neutral Vercel snapshot, 29 Cloud smoke checks, 121 console tests, conformance, four fixture mutations and authorization checks passed.

| Cloud version | Scope |
| --- | --- |
| v91 · `07ab1900-7f7d-4cc5-b1f5-14a7780d9e78` | Previous production version. Retained for rollback. |
| v93 | Temporary version override at 0% with a single disposable project. Never promote this QA version. |
| v92 · `4a6fb1e6-8b37-46f4-a7c5-ef6987cedb15` | Deployed at 100% on app.frontbase.dev. All 22 original binding names and types, resource identifiers, plain variables, runtime and handlers matched v91. No pilot assignment or hosted inference added. |
| v94 | Inactive clean copy so later uploads inherit the production settings without the disposable grant. |

**Signed verification on v93.** The same code and console were used on v92 and v93. A synthetic owner signed up, opened all seven Studio tabs and used the Pages Copilot. The API saved and published an agent revision for this test project. Chromium downloaded the public Nano GGUF and MiniLM assets, returned the requested code word and made a verified page read. Anonymous access, an unknown project, a missing routing tag and a nonexistent page were denied. Revoking the tool rejected the old routing tag and denied a new request. The unassigned baseline refused the same signed session. Logged out and confirmed zero remaining test owners, identities, projects, pages, settings and tenant records.

**Test corrections.** The homepage shortcut excludes untouched starter pages. Use the Pages list. Passing the model through the browser test pipe exceeded its message limit, so the successful run used the real model URLs. Sending while the catalogue is loading can show an unavailable message. Waiting for the catalogue resolved it. Distinguish loading from missing permissions before widening access.

**Release verification.** Checked v92 at 0% first. After promotion the ordinary dashboard response selected the expected bundle and the JavaScript digest matched the local build. Pages, Studio, the isolated inference frame and SDK assets responded successfully. Unauthenticated workspace requests returned 401. The rollout left DNS, billing, the marketing Worker, customer projects and downstream deployments unchanged. To revert, verify the current deployment is still v92 and restore v91 to 100% on the Cloud Worker alone. Recheck login, the dashboard bundle and anonymous denials.

## P0.1 through P0.4

| Checkpoint | Source and evidence | Remaining boundary |
| --- | --- | --- |
| P0.1 · Harness | [Project host](../../packages/backend/src/api/routes/cloud-workspace.ts) mounts [workspace profiles](../../packages/backend/src/api/routes/workspace-agent-profile.ts) and [hosted turns](../../packages/backend/src/api/routes/workspace-harness.ts). The [panel](../../packages/console/src/components/agent/WorkspaceAgentChat.tsx) calls the existing browser generator or hosted harness. The original failing Cloud profile request is still a negative control without an assignment. | No fallback to the old echo handler, root workspace, a different provider or a cached offline grant. The legacy API remains for compatibility. |
| P0.2 · Studio | Prompt, Capabilities, Knowledge, Memory, Loop, Channels and Settings use the shared Workspace Agent editor. Chromium opened the seven tabs, saved and reopened a private draft, and loaded another project simultaneously. API checks cover publish, concurrent version refusal, revoke and rollback. Personal model selection and legacy preferences are scoped separately. | Only authorized project managers edit. Assigned editors see the active definition. Knowledge and Memory explain unavailable functions. The only supported chat channel is signed-in workspace chat. Draft previews are browser-only and cannot add grants. |
| P0.3 · Isolation | [Signed controls](../../packages/backend/test/cloud-workspace-agent.mjs) and [destination controls](../../packages/backend/test/cloud-workspace-hosts.mjs) exercised two tenants with two projects each, same-named pages, owners, admin, editor, viewer, missing identity, operator, reassignment, stale revision, denied write and workflow, private draft separation, cancellation, model selection, late revocation and quota. SQLite and an isolated PostgreSQL 17 container passed. Chromium refused another read after disabling the assignment. | No writes, history sync, cross-project references, linked memories, attachments, skills, external tool servers, visitor exposure or hands-off delegation. These remain separate qualifications. |
| P0.4 · Runtime | The built Cloud console ran local Nano with MiniLM. Signed Cloud API fixtures exercised Docker Nano, Docker stock Qwen and an existing Workers AI test binding with the same published instructions and grants. The built panel separately exercised approval and refusal with a controlled streaming provider. | Disposable signed sessions, local app composition and synthetic data only. No claim of end-to-end production identity, an installed Docker service bridge, provider-wide parity or model accuracy. |

## Operator guide

The pilot defaults to off. On an isolated Cloud Worker, a host operator may set `FRONTBASE_WORKSPACE_PILOT` to a JSON array. Example for a single project with no server-side model:

```json
[{"tenant":"demo","project":"default","editors":[],"generation":"1"}]
```

- Use the actual tenant slug and project ID. List individual user IDs under `editors` only after granting project editor membership. A role alone cannot activate an editor. Operator and root workspaces cannot run this pilot. Missing, malformed and ambiguous assignments fail closed. Change `generation` when assignments or bindings change, including replacement under an unchanged alias.
- Optionally bind `FRONTBASE_WORKSPACE_DOCKER` to a private service that can return OpenAI-compatible SSE for `POST /v1/chat/completions` and pin its model with `dockerModel` on that project. Alternatively or additionally assign `workersModel` with the existing `AI` binding. Only the host supplies these bindings. A customer cannot enter an inference URL here. Verify endpoint policy, usage limits and availability before assigning any hosted destination.
- In AI Agents → Workspace Agent, review the prompt, choose the allowed tools, save a draft and publish that agent revision. This does not publish the site. New Cloud drafts start at temperature 0 and 128 output tokens. Browser Nano is the starting choice for this pilot. The user approves loading model assets. No bundled weights or automatic background installs. Published prompts and tool descriptions are visible to authorized clients. Never place secrets in them.
- For assigned hosted models, approve each turn separately. The conversation and authorized tool results can be sent to the selected destination. A shared project ceiling of 12 admitted hosted requests per UTC minute includes direct outcomes and failed turns. It is a burst limit, not a billing cap. Responses are held up to 512 KiB for a final authorization and selection check. This trades progressive display for a revocation boundary. Completed responses include a random run ID, destination kind, dispatch count, estimated model JSON bytes, elapsed time and remaining capacity in `x-frontbase-run`. No raw prompt or credential is included in that header.
- To withdraw one grant, publish an updated revision. To disable the agent, publish the empty draft. Remove the project assignment to stop new requests, or remove the variable to withdraw the entire pilot. Retain the previous Worker version for rollback. The pilot uses existing project KV stores and requires no schema change. Previously delivered text and data already sent to a provider cannot be recalled.

## What changed during testing

1. Direct profile replacement bypassed version comparison. Cloud requires the existing versioned draft and revision commands. The catalog is manager-only. The runtime sees only granted metadata tools and local time.
2. Browser Nano followed a custom instruction while Docker Nano sometimes missed it with unspecified sampling. Explicit temperature zero produced the requested answer in the repeat. No existing profile was rewritten. This is a smoke observation.
3. Docker Qwen produced an unsupported page title with a custom prompt. The shared Smart router previously required the factory prompt. The Cloud host now opts into [verified page reads](../../packages/agent/src/control-plane/workspace-routing.ts) for a whole, single page-title request by ID. Both engines still intersect the same published grants. Direct mode, Tool loop, explicit tool or response guidance, attached context, mixed requests and arbitrary paraphrases do not gain this shortcut. Missing and competing IDs fail without a second provider attempt. Neither the model nor the browser acquires new authority through this routing hint.
4. The first loopback browser fixture served module JavaScript with the wrong MIME type. MiniLM fell back to keywords even though both files arrived. The corrected fixture exercised semantic search. A later malformed simulated stream omitted its finish reason. The controlled provider test now checks the shared stream reader and the browser rejects unexpected stream errors.

## Measured smoke cases

Each fixture publishes the same logical revision 4. The prompt contains a code word distinct from the private page title. The competing project has the same page name and a different title. No dates, names or forms from customer sites enter the tests. The browser harness uses synthetic dashboard data and injects a locally issued signed cookie into actual workspace API requests. It leaves the console-generated project header intact. The browser fixture substitutes a loopback origin for upstream model URLs in served JavaScript and blocks outside requests.

| Path | Generated reply | Verified page title | Measurement |
| --- | --- | --- | --- |
| Browser Nano + MiniLM | TULIP | Orchid | Chromium Builder, 4,096-token context, isolated origin with at least six logical CPUs. Six threads requested by the browser default, no native thread counter recorded. |
| Docker Nano | TULIP | Orchid | 1,752 ms then 29 ms. CPU at 4K and six observed threads. |
| Docker Qwen3.5-0.8B stock | TULIP | Orchid | 3,647 ms then 45 ms. CPU at 4K and six observed threads. |
| Workers AI Gemma 4 26B A4B IT | TULIP | Orchid | 1,405 ms then 50 ms. One remote dispatch, 222 measured input JSON bytes and a 128-token output cap. Provider CPU settings are opaque. |

Times are individual local API wall-clock observations. Browser and hosted answers passed the two targeted checks. This sample cannot establish a category pass rate, a 95% quality threshold or a latency percentile. Docker used the local image identified by `sha256:69f9b91b29fb25724938205811c0ea5fb14aef15751eaad4484f4f20aa35a17a` and verified the stock model hashes. The independent Docker runs were sequential and the temporary PostgreSQL and model containers were removed. Docker Desktop returned to its original stopped state. The [remote test adapter](../../scripts/research/frontagent-runtimes/provider.mjs) uses the existing remote binding and requests thinking off. The account's daily aggregate returned no rows before the call. After reporting caught up it showed one request and 0.4364 neurons. Confirm quota immediately before any rerun under the [Workers AI pricing policy](https://developers.cloudflare.com/workers-ai/platform/pricing/). Do not infer a final invoice from analytics.

## Verification record

- Recursive package checks and builds passed serially. The Cloud console build and its separate Pages / Builder panel walkthrough passed. The combined Chromium check passed with real local generation and a controlled remote response. It checked editor tabs, draft reopen, a concurrent project, revocation and decline/approve behavior. The independent hosted fixtures used disposable login cookies, real Docker and one real Workers AI call. They did not use production login credentials.
- 121 console tests passed across nine files. Cloud project, Cloud workspace, self-hosted workspace profile and model tests, hosted bootstrap, F6.1 parity, authorization and compatibility security checks passed. The signed Cloud workspace test runs in the existing contract workflow on subsequent PRs.
- Strict API conformance recorded 252 conforming operations out of 334, zero violations and zero unreachable operations. Of the remainder, 31 were externally disabled, 50 were expected refusals and one was a blocked fixture. All four conformance fixture mutations and eleven exact-field review mutations were rejected. The mutation gate restored the original fixture hash. The full independent CI mutation matrix remains a PR check.
- The working Vercel entry and built function matched at Git blob `a5abed9108b80d0a7d377a1a54ec41a1e35d48e6`. The generated entry is included for review. Verify the committed snapshot against the neutral CI build before merge. No Vercel deployment or hosted migration ran.
- The hosted checks initially asserted the text deltas themselves. The runner now uses the shared UI stream reader, which also rejects unfinished streams. The controlled adapters and the panel passed with completed streams. No further live inference was used to repeat that assertion.

## Reproduction

Use a disposable checkout with the pinned lockfile, existing Chromium installation and cached model files. Do not run the remote test without an explicitly approved free test binding. Run one model at a time. The console's normal build replaces Cloud assets, so run browser checks immediately after the Cloud build.

```sh
pnpm --workspace-concurrency=1 -r run check
pnpm --workspace-concurrency=1 -r run build
node packages/backend/test/cloud-workspace-hosts.mjs
node scripts/qualify-cloud-workspace-postgres.mjs
pnpm --dir packages/console run build:cloud
node scripts/test-cloud-copilot.mjs
node scripts/qualify-cloud-workspace.mjs /path/to/local-model-files
node scripts/qualify-cloud-workspace.mjs --host-ui-only
```

For Docker set `FRONTAGENT_TEST_THREADS=6`, `Q_STOCK` to the absolute path of the stock GGUF and `FRONTAGENT_IMAGE` to the preloaded compatible image. The existing provider defaults to Qwen. Set `FB11_DIR=pilot` and `FB11_MODEL=nano` together to select Nano. Run `node scripts/qualify-cloud-workspace-host.mjs docker`. For the separately approved isolated remote fixture set `FRONTAGENT_AI_CONFIG` to the local Wrangler binding file and `FRONTBASE_PILOT_REMOTE_APPROVED=1` and use `remote` as the argument. The fixture caps dispatches to one. No credential or account ID belongs in source control.

## Integration checkpoint

The checkout started at `e1fb1380`. During the run, `origin/main` moved to `40913669` via #109 and #110. Upstream edits in the Worker and API composition are in different hunks. Preserve the reporting and connected-account changes on integration, combine the three history logs and regenerate the Vercel entry from merged sources. Rerun the gates on that exact tree. This report applies to the isolated working tree only.

## Remaining rollout work

Keep this opt-in and the wider launch gate open. Rehearse removal and rollback in an isolated deployed Cloud candidate with real login and two distinct principals. Verify private service bindings, provider-specific cancellation, live role and account changes, reopened tabs and offline/reconnect behavior. A request already accepted by a remote provider may continue consuming compute after the local stream is cancelled. Repeat on a fresh category bank before making quality claims. Mini, Vision, low-storage recovery, full prompt and tool matrix, visitor agents and a wider customer rollout were outside this check. P0.5 covers the remaining protocol and browser inspection work. P0.6 covers guided, reviewed and reversible changes.
