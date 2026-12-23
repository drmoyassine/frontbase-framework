# FrontAgent F6 · Offline and runtime reliability

21 December 2026 on `codex/frontagent-foundation-f6` from [F5](frontagent-foundation-f5.md) at `6d422890`. Disposable local installations and synthetic data. The changes exercise the existing product. No live deployment, published package, production default or operator data changed. Module 4 remains on hold.

## Disconnected workspace and visitors

The [workspace and visitor test](../../scripts/test-offline-workspace.mjs) starts the candidate Node host and a clean Chrome profile. It prepares the selected model, MiniLM and its tokenizer. For the offline phase it stops the host, closes the browser process, launches a new one with the same profile, refuses network requests and counts responses. A passing restart requires service worker responses, zero successful network responses and zero outside requests during isolated operation. Inference ran serially on CPU. Workspace context was 4,096 tokens. Visitor Vision supports text only.

| Profile | Workspace automatic note / explicit note / no evidence | Successful workspace minimum free MiB | Visitor minimum free MiB |
| --- | --- | ---: | ---: |
| Nano | Kyoto / Kyoto / declined | 3,362 | 2,828 |
| Mini | Kyoto / Kyoto / declined | 3,254 | 2,969 |
| Vision | Kyoto / Kyoto / declined | 2,908 | 3,027 |
| Qwen | Kyoto / Kyoto / declined on retry | 2,997 | 3,003 |

The competing printer note said Oslo. Both queries asked about a projector. No reply selected Oslo. All four restored their new private page, its button and two notes after a second restart. Each validated a wrong passphrase, the clock and authenticated range handling. Vision loaded the projector and reported red, blue, green and red in order. Each public profile passed the anonymous range check, read the clock after a restart and saved the result with 23 cached responses. Nano initially refused missing media and an equal-length corrupt tokenizer, then installed after repair. Each passing row is a scenario, not 100 independent questions. The first workspace Qwen run timed out at the 125-second reply wait with “Starting MiniLM” on screen. A fresh retry with unchanged limits passed. The first attempt still counts as a reliability miss. A progress label cannot establish why the process stalled.

The [interruption and sync replay](../../scripts/test-offline-visitor-model.mjs) interrupted Nano at 262,144 bytes with HTTP 503. A new tab resumed at exactly that offset. A new Chrome process with the origin disconnected produced 24 visible updates and made a clock call on six observed CPU threads. Reconnection restored two conversation entries and a note with one replayed acknowledgement. Changing identity cleared the previous conversation and note. Opt-out survived reload. Minimum sampled free RAM was 3,495 MiB.

### Ordinary online install, then disconnect

On a clean profile Nano also installed directly from the three pinned Hub files. The first test rejected one extra online request. A trace identified wllama's `getHFFileSHA256` lookup of the Git LFS pointer at the decoder's same pinned revision. Only the explicit Hub install fixture permits that exact GET in addition to the pinned files. With that correction the installer requested the pointer once, then a disconnected Chrome restart used 23 cached responses, made zero external requests and answered the clock question. Minimum sampled free RAM was 2,580 MiB. Local media runs never use that exception. This checks ordinary online installation on Nano only.

## Source isolation and recovery

[Fresh API fixture](../../packages/backend/test/offline-recovery.mjs) with the real offline route, encrypted store and injected test identities. Ten independent account groups used the same ten kind/key pairs with freshly generated content. Each group included a second workspace with the same user and another user in the original workspace. The same key was deliberately reused for both a conversation and a memory.

| Comparison | SQLite | PostgreSQL 17 |
| --- | ---: | ---: |
| Same identity, different tenant | 100/100 | 100/100 |
| Same tenant, different identity | 100/100 | 100/100 |
| Repeat after a lost acknowledgement | 100/100 | 100/100 |
| Concurrent edits with a stale base | 100/100 | 100/100 |
| Preserve the original after denied deletion | 100/100 | 100/100 |
| Replay an older operation after deletion | 100/100 | 100/100 |
| Clean client receives tombstones | 100/100 | 100/100 |

Checks compare the complete record including operation, kind, key, version, deletion marker and value. No wrong sources. The denominators count row assertions, including repeated stages on the same records. These are deterministic sync contracts. They do not estimate unrestricted language accuracy. A viewer was refused and a foreign scope produced no private payload.

## Builder and published application

- The builder saved an edit and created a second page offline without downloading weights. A separate login edited the original server page. After reconnect the editor displayed a conflict. Removing the login blocked creation and required reauthentication. After a fresh login only the reviewed copy was created. The original server title remained intact, the unreviewed draft stayed local, both server pages were private and both anonymous requests returned 404. Minimum sampled free RAM was 2,660 MiB. Earlier fixture failures involved a missing test-client cookie and attempts to click a dismissed or inaccessible background control. The final test waits for the sign-in screen and closes the review modal before checking the count.
- The [public test](../../scripts/test-frontagent-offline.mjs) exercised public snapshot eligibility, opt-out, private response replacement, revocation, an interrupted pointer update, an enforced Chromium quota, preservation of the prior shell, successful retry and a mobile Chromium restart.
- The [application test](../../scripts/test-frontagent-offline-app.mjs) now signs in through the real Frontbase app session API, replacing a test endpoint that injected the cookie. SQLite with a fixture identity provider passed signed-in device conflicts, local collection edits, native draft restore with a new ticket, inbox idempotency, editor revocation, deletion, isolation, opt-out and clean-client recovery. Minimum sampled free RAM was 2,950 MiB. The signed action remained online. This did not invoke a business workflow. Deleting disposable origin storage restored acknowledged chat, note and record data after login. The pending edit was lost as expected.

### Independent browser processes with PostgreSQL

The signed-in portion also passed with separate Chrome 159.0.8154.112 and Edge 159.0.4402.72 processes on the same Windows machine. Each used a 390 × 844 touch viewport. A local wrapper substituted a real disposable Supabase Auth 2.199.0 provider for the upstream test double, leaving session creation, browser cookies, offline changes and the PostgreSQL 17 route in place. The application database used a loopback private cluster. The temporary provider used three isolated containers with no exposed ports. There were 59 successful provider validations. Hosted reply content was a fixture. This test exercised synchronization and access, without inference.

- A competing collection edit survived offline, surfaced as a conflict and converged on the reviewed local version. Native forms passed both keep-local and keep-server with a separate ticket on each client.
- A deleted memory disappeared on the second client after reconnect. After clearing all storage for the disposable origin, the test confirmed the client was empty and signed in again. It recovered the acknowledged record, chat and note. An unsynced edit on the lost client was absent.
- A revoked session received 401 for reads and writes. Another signed-in user saw an empty collection and no changes.

A first startup timed out during database initialization. A full replay and an initial signed-in replay stopped at the 2,300 MiB memory guard. The final run used only the signed-in portion with a requested limit of two renderers per browser and a 192 MiB JavaScript old-space cap. The tests and stop stayed unchanged. Minimum observed free memory was 2,790 MiB. The PostgreSQL cluster and all temporary provider containers were removed. The guest bank is covered separately on SQLite. This does not establish two physical devices or actual phone storage eviction.

## Why missing information differed in F5

The [browser path](../../packages/console/src/components/agent/deviceInference.ts) can substitute [short model-specific instructions](../../packages/console/src/components/agent/system1Requests.ts) for a fresh eligible factory turn without tools or references. The [hosted path](../../packages/backend/src/api/routes/workspace-harness.ts) retained the workspace prompt, which also asks for missing details. Both used the same stock Qwen weights. An instruction to request missing details can conflict with an explicit request for a single fallback word.

[Controlled replay](../../scripts/research/frontagent-runtimes/f6-prompt.mjs) on a single Docker instance changed only the system message. It used F5 indices 0, 11, …, 99, one of each event and field type, alternating the order. The captured request had no tools, temperature zero, thinking off and a 96-token cap. With the workspace prompt, 0/10 returned exactly `UNKNOWN`. With the browser prompt, 10/10 did. All 20 matched the corresponding F5 answer texts exactly. For R2787 the first prompt invented a 12-hour inspection. The second returned `UNKNOWN`. This establishes a prompt effect on these ten questions. They all happened to be original Docker failures. It does not isolate any individual sentence or justify removing guardrails from authored prompts. The original 38/100 score accepted accurate nonliteral replies too. No production prompt was changed.

The [F5 response log](frontagent-foundation-f5.jsonl) shows why the score changed so much. In 54 of the 62 Docker failures the first sentence denied the presence of the supplied reference number. Two answers invented a value (R2756, R2787). The other six asked again for the supplied ID, misidentified what was unavailable or introduced an unsupported document lookup (indices 33, 43, 67, 69, 81 and 89). Those six merit a second rater. Even accepting them all would yield only 44/100. Twenty-two of the 62 contained the uppercase word `UNKNOWN` somewhere. Scoring by substring would have hidden false claims. F5 counts first completed replies after retries. Six Docker requests needed a restart. First-attempt reviewed accuracy was 35/100.

### Full prompt transfer

The second run replayed all 100 original missing-field questions through Docker with the browser direct instructions. It used the same pinned GGUF, 4,096 context, six requested CPU threads and an experimental 128 MiB prompt cache cap. All 100 returned exactly `UNKNOWN` in one run, with 3,000 MiB minimum sampled free memory. See the [paired and full answers](frontagent-foundation-f6-prompt.jsonl). For the full run the comparison is against the recorded F5 server baseline, which used the default cache. The ten alternating pairs above provide the within-process control. Only that comparison holds cache settings and server process constant across prompts.

These are repeated questions from a single synthetic template. They demonstrate sensitivity to the effective instructions. They cannot establish that the alternative prompt improves factual recall, unfamiliar tasks, or deciding when an answer *is* available. Keep authored prompts and safety policy intact. Next compare both instructions on a balanced, unseen bank with supported, missing, ambiguous and contradictory records. Verify access removal and tool routing independently. Do not optimize for always saying `UNKNOWN`.

## Additional isolation checks

The [record connection test](../../packages/backend/test/record-connection.mjs) on SQLite selected the correct shared input in equipment servicing, order fulfillment and project delivery, 20/20 **each**, zero wrong sources. These are provider inputs observed with a test transport. Checks also covered revocation, expiry, deletion, reassignment and rollback. A separate PostgreSQL repeat of this extra test was stopped under memory pressure. The completed seven-category PostgreSQL test above, offline builder role checks, encrypted sync and private vector checks ran before that repeat. No inference was running during the dip below 2 GiB. The private test cluster and containers were removed.

A [remote-only application fixture](../../scripts/research/frontagent-runtimes/application.mjs) published a profile requesting Docker on a host with only a non-hosted model binding. Anonymous GET returned 404 and POST returned 401, with no remote calls or workspace instructions. The workspace profile test verified that a configured Docker visitor sees public instructions only, rejects forged settings and foreign origins and disappears after deletion. The model-media tests passed both cases, including refusal of corrupt bytes and isolation of concurrent readers.

## Isolated Docker

A [two-service test](../../scripts/test-offline-docker.mjs) used a Docker internal bridge without exposed ports. The image provided the Linux runtime dependencies. The candidate Node host, console and package builds were mounted read-only over the npm layout. This tests the candidate in a dependency image. It does not qualify a new npm archive. The first run reported no CMS readiness after 35 polls. The retry used a 150-second readiness deadline and collected container state on failure. No application deadlines changed.

The [CMS probe](../../scripts/self-host/offline-probe.mjs) received 401 on anonymous weights, logged in, confirmed HTTP 206 and the first four GGUF bytes, chose the private Qwen service and published a test record-reader profile. At 4K with six CPU threads requested, it streamed the current identifier instead of a competing retired one on **20/20 regression and 20/20 fresh rows**. Zero wrong sources. This profile supplied a task-specific instruction. The unconnected browser still requires its own installed model. Docker inference requires a reachable local server, even without internet access.

## Repeat the local checks

Use the F5 build, a supported Node release with TypeScript stripping, an installed Chrome and verified local media. Run one command at a time. Set `CHROME_EXE` for the browser and `PEER_CHROME_EXE` for Edge. Substitute each of `nano`, `mini`, `vision`, `qwen` for `<profile>`. Only the explicitly marked Hub check requests model bytes from the internet.

```text
node packages/backend/test/offline-recovery.mjs
node packages/backend/test/offline-sync.mjs
node packages/backend/test/offline-builder.mjs
node packages/backend/test/record-connection.mjs
node scripts/test-frontagent-offline.mjs
node scripts/test-frontagent-offline-app.mjs --low-memory
node scripts/test-frontagent-offline-app.mjs --low-memory --independent --mobile
node scripts/test-offline-workspace.mjs <media> nano --builder-sync
node scripts/test-offline-workspace.mjs <media> <profile>
node scripts/test-offline-workspace.mjs <media> <profile> --visitor
node scripts/test-offline-workspace.mjs <media> nano --visitor --repair
node scripts/test-offline-visitor-model.mjs nano <decoder> <encoder> <tokenizer> --clock --natural --restart --local-media --isolated --interrupt-install
node scripts/test-offline-workspace.mjs <media> nano --visitor --hub
node scripts/test-offline-docker.mjs <Qwen-GGUF> <media> --npm-base --integration-only
node scripts/research/frontagent-runtimes/f6-prompt.mjs --docker
node scripts/research/frontagent-runtimes/f6-prompt.mjs --docker --transfer
```

For PostgreSQL set `FRONTBASE_TEST_POSTGRES_URL` to a disposable loopback database named `frontagent_test` with schema creation rights. The application script uses the Frontbase session endpoint with an upstream identity fixture. A disposable provider requires additional setup outside this script. For Docker provide the local CPU image and set `FRONTBASE_CMS_IMAGE` to the cached npm-layout CMS image. For the prompt replay set `Q_STOCK` to the pinned Qwen GGUF. Set `FRONTAGENT_F5_CACHE_MIB=128` for the full transfer run.

## Limits

- No changes to production inference, authorization or sync policy. The F5 product checks cover the same build. F6 verification focused on the altered fixtures, evidence and offline paths. A repeat of the optional session mutation gate was stopped during baseline compilation for memory. The subsequent record-field mutation repeat did not run.
- Mobile viewports, enforced quota and clearing disposable origin storage are simulations. Physical OS eviction, device power loss and mobile browser limits remain open. A signed live business submission and a production permissioned data adapter require independent qualification.
- These results do not validate the currently deployed assets, remote provider termination, hosted CI or the next npm release. Retain the first failed attempts. Keep Module 4 on hold through F7.
