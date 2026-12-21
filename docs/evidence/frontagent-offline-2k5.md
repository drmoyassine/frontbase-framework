# Sprint 2K.5 · Offline qualification

## Disposable acceptance run after 82f28c6b

19 December 2026 · Tests used disposable accounts, synthetic data and published assets. The candidate cache change was tested separately from the existing deployments. No production credentials, profiles or customer records were used for the application checks.

### 1 · Personal data on independent devices

A temporary site on the VPS ran the deployed CMS image (`sha256:fbc070d9da98…`), a separate PostgreSQL 17 database, Supabase Auth v2.199.0 and a private HTTPS gateway. Windows Chrome and Linux Chromium on the VPS independently obtained password grants for the same disposable user. Frontbase validated the bearer through the deployed provider and issued secure HTTP-only app cookies. The gateway restricted test access. It did not supply a Frontbase identity. The model directory was mounted read-only. Both temporary services were removed after verification.

| Probe | Observed result |
| --- | --- |
| Offline restart | Windows edited two app records, saved a personal note, asked Nano to say hello, closed the process and reopened disconnected. The note, question and edits survived. The reply before restart was “Hello! How can I assist you today?” No successful non-worker response was needed for recovery. |
| Conflict resolution | Linux independently read the seed values and changed both records. Windows saw two conflicts and kept its own value for one and the server value for the other. Linux read both final values, the conversation and the note. |
| Lost acknowledgement | Windows discarded an HTTP 200 after the upstream commit. Two sends used the same operation ID. PostgreSQL contained exactly one receipt for that ID. Linux read the value once and a fresh Windows client verified version 1. |
| Deletion and boundaries | Linux observed note removal. A clean sign-in read the tombstone. An expired session and an explicitly revoked session each returned 401. Logout, a different user and a clean guest returned no private rows. |

The first Linux browser failed in `Cache.put` while staging the ONNX runtime. Its quota estimate was 2,073 MiB with 25 MiB used. A direct read of the same asset returned all 13,479,978 bytes. HTTP/1.1 alone did not help. Full Chromium with a paced connection completed the paired test. A second fresh profile reproduced the error without pacing. This isolates the failure to the streaming cache write without establishing a specific Chromium defect.

The candidate [installer](../../packages/frontagent/src/offline/prepare.ts) retries a WASM cache write once after a network exception, rechecking the public response and bounding the copy to 16 MiB. It refuses encoded, missing-length, oversized and incomplete bodies. It leaves model downloads, snapshots, quota errors and authorization failures alone. On unpaced Linux Chromium, the compiled candidate encountered one failed cache write, recovered all 13,479,978 bytes and opened the deployed SDK against an empty second account. [Regression checks](../../packages/frontagent/test/offline-cache.mjs) cover the retry and refusal cases.

### 2 · Builder and application recovery

A fresh local site served the deployed VPS console files. The builder enrolled without downloading a model and saved an encrypted note before the operator enabled passphrase reopening. After preparing Nano and MiniLM, the test stopped the origin, closed Chrome and reopened offline. A wrong passphrase failed. The correct passphrase allowed a private edit, a new local page and another note. They survived a second restart. Note access was explicitly enabled in the published profile. Nano returned Kyoto for the projector without selecting Oslo from the printer note. In the earlier run without that permission, the note was visible to its author and the model abstained.

A second signed-in client changed the original server draft. Review detected the conflict. Losing sign-in blocked the copy and an unauthorized direct create. Fresh sign-in allowed exactly one reviewed private copy. The server edit survived and the unreviewed local page stayed local. Both private routes returned 404 anonymously. Minimum sampled free memory in the successful combined run was 2,581 MiB. An earlier attempt stopped at the memory guard. The repeat used low-memory WASM compilation and disabled back-forward caching.

The companion application test used deployed Frontbase Cloud visitor files with disposable Supabase Auth and PostgreSQL. The form restored only eligible values, required a fresh ticket for the online path and never called the signed submission endpoint from offline replay. Deletion and both conflict choices passed. A repeated personal submission produced one inbox copy. A 403 removed the previously cached editor. A revoked app session could neither write an eligible collection nor read the prior records. These tests did not send an external inquiry or grant arbitrary data-source access.

### 3 · Simulated loss and storage pressure

Two earlier attempts stopped at the RAM guard (2,277 and 2,295 MiB available). The repeat released the guest page before switching identities and ran signed-in cases in separate mobile Chromium contexts. It kept the assertions and used 59 successful Supabase Auth validations. The minimum sampled free RAM was 2,545 MiB.

- An interrupted upgrade retained the prior install, pending form, collection edit and receipt.
- A 390 × 844 touch viewport held 47,912,447 origin bytes with an acknowledged version and an offline replacement. With the client disconnected, clearing only that disposable origin reduced one IndexedDB database, three caches and one local storage key to zero. A clean profile signed in and recovered the acknowledged record in 12,858 ms including the new sign-in and initial sync. The conversation and note returned. The pending edit was absent from the server. Total local erasure cannot reveal the contents of unsynced edits. The candidate visitor UI warns about that risk before clearing storage.
- With the Study in USA assets, an enforced 8 MiB quota produced the storage-full message. Restoring quota and retrying prepared Nano and both MiniLM files. The restarted browser answered the clock query offline using 23 cached responses, no outside requests and no successful network responses. Minimum free RAM was 2,656 MiB.

Physical phone storage pressure, operating-system eviction and real mobile latency remain unverified. The two independent devices in step 1 were desktop Windows and a Linux VPS. These simulations do not qualify a specific mobile OS.

### 4 · Published revision across runtimes

A local comparison combined the [browser](../../scripts/test-frontagent-records.mjs) and [server](../../scripts/test-frontagent-record-runtimes.mjs) checks against the same [disposable fixtures](../../packages/backend/test/record-parity.mjs). Each application published its own revision 2 with an approved field, text-identifier instructions, temperature 0, a 512-token output cap, no tools and personal notes disabled. A writer seeded a rival record, an older value and a replacement. The reviewer was granted the selected record on the three destinations. All three clients used that application's same revision, question order and records. The two-question pilot was excluded from the following results.

| Application | Browser Nano | Docker Qwen3.5-0.8B | Workers AI Gemma 4 26B A4B |
| --- | --- | --- | --- |
| Equipment servicing | 20/20 · 2,951 ms | 20/20 · 835 ms | 20/20 · 451 ms |
| Order fulfillment | 20/20 · 2,478 ms | 20/20 · 642 ms | 20/20 · 494 ms |
| Project delivery | 20/20 · 2,460 ms | 20/20 · 699 ms | 20/20 · 451 ms |

Each cell gives correct answers and median latency. Browser timing ends at visible text. Docker and Workers AI timing ends at the validated response. Do not compare these as identical first-token measurements. The local profiles started at 4K and six CPU threads. The remote service controls its own resources. Only one model ran at a time. Minimum sampled free system memory was 2,368 MiB.

All nine banks selected the expected field and returned the exact current digits without a rival or superseded answer. This measures short identifier extraction. It cannot establish broad conversational accuracy. Browser use did not call the hosted model. The server fixture checked streaming, model identity, temperature, output limit and exclusion of unrelated history and tools. Each destination refused a missing grant. In a separate interruption on each destination, cancellation and grant removal prevented the protected answer from appearing. All three applications published a change and rolled back from revision 3 to a new revision 4. The stale assignment failed until explicitly rebound.

A separate read-only profile allowed `pages_list` once and denied `pages_update` with 403. Both hosted models returned the disposable page title. Qwen streamed 14 text deltas for ordinary chat and 10 for the page read (first text 2,390 and 1,901 ms). Workers AI streamed 20 and 9 (1,014 and 1,086 ms). The separate Docker visitor streamed 26 deltas with first text at 370 ms. The browser visitor produced an offline reply in step 1. Remote visitor inference remains unsupported. A hosted model still requires connectivity.

A supplementary routing check used one published Reader revision 2 in Smart mode for all three runtimes. Each streamed the compass explanation with no tool calls, then used `pages_list` exactly once in a new chat and returned “Orchid Observatory”. The write probe returned 403. Nano showed 28 and 10 visible updates. Qwen streamed 19 and 10 text deltas and Workers AI streamed 20 and 7. First text took 6,864 and 5,146 ms on Nano, 1,963 and 6,773 ms on Qwen and 33,531 and 939 ms on Workers AI. The initial remote response was slow. These two requests per runtime cannot establish typical latency. Minimum sampled free memory was 2,346 MiB.

In the earlier explicit Tool Loop control, Nano read the page list unnecessarily when asked to explain a compass. This mode bypasses semantic tool selection and offers the granted tool directly. The read was authorized and irrelevant. The control stopped on that assertion. Preserve this failure for Module 3A separately from the record and memory accuracy tests.

### Acceptance gates and repeatability

The separate 80-question Nano check used 128 notes with the index 25% prepared. The [95% gate](../../scripts/report-frontagent-memory-evidence.mjs) passed with 40/40 correct source selections, 40/40 supported literal answers and 40/40 abstentions or clarifications. No wrong source or unnecessary reference was selected. Median first text took 649 ms on supported prompts. Browser private memory measured 1,452 MiB and the lowest sampled free RAM in this check was 2,420 MiB. The 80 questions are independent of the 180 published-record replies.

The [offline app test](../../scripts/test-frontagent-offline-app.mjs) now clears an isolated origin while disconnected, checks that the pending edit never reached the server, and attempts a write after revocation. The low-memory path releases the guest page between identities and restarts Chromium before the signed-in cases. In the rebuilt application suite the minimum observed free memory was 2,858 MiB.

The following checks passed locally after the implementation change.

- Serial workspace check and build, console pin (32 JS files and one stylesheet) and all 11 package size budgets.
- Offline cache, replication and vector transport through 1,000 records. Backend sync, builder and record connection tests included account, role and tenant restrictions, revocation, reassignment, deletion, expiry and rollback. All 60 controlled source checks passed.
- Rebuilt Chromium shell and application tests with the real quota override, existing shell recovery, public exclusions and interrupted upgrade. The independent-device proof above used the deployed build. The Linux recovery probe ran the compiled candidate installer against those assets. No production services were upgraded.
- For a repeat, use the [commands below](#reproduce) and the [record test fixtures](../../packages/backend/test/record-parity.mjs). The local comparison used one in-memory fixture per application across all three destinations. Independent invocations of the repository runners generate different random record values. Use the same fixture and revision when comparing replies. Keep any provider adapter private and use synthetic fields only.

The tested software paths meet this sprint’s acceptance criteria. Physical phone testing remains open. The runs do not constitute general release approval, support for arbitrary offline writes, or verification of every identity provider.

## VPS visitor installation at 6ba2120f

18 December 2026 · [PR #76](https://github.com/drmoyassine/frontbase-framework/pull/76) merged at [6ba2120f](https://github.com/drmoyassine/frontbase-framework/commit/6ba2120fefe55b9f7ae23951c14d264c4f6e3ad5). The merge tree matched 23ad8198. [All 14 PR checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/50368902304) and the [main run](https://github.com/drmoyassine/frontbase-framework/actions/runs/50371260309) passed. Only the single-site VPS was redeployed. The two Workers stayed at the previous rollout. No npm publication.

### What visitors can use

The [single-file Compose entry point](../../docker-compose.visitor-host.yml) includes the standard stack and the visitor overlay. With the host proxy override, the services, networks and volumes matched the two-file configuration. A missing media setting failed validation. All six long-running services were healthy after deployment. Only the application received the read-only public bind. It survived removal of the temporary download service.

The host verified the pinned SHA-256 digests of four GGUFs (Nano, Mini, Vision and Qwen), the MiniLM encoder and its tokenizer, totaling 1,168,233,247 bytes. Published profiles determine which files can be read. The production profile still selects Qwen without the clock. No public profile was added or changed. This test covers text inference. Image projectors and private workspace media were excluded.

### Two independent installations

| Check | Public VPS over HTTPS | Network-isolated copy on the VPS |
| --- | --- | --- |
| Starting point | Fresh Chrome profile on Windows. Only the public site was reachable during installation. | Fresh Chromium profile on Linux. Same application image (`sha256:fbc070d9da98` prefix), same read-only directory, disposable database and accounts. Host and browser shared a loopback-only network from the start. |
| Preparation | The profile fetched a 532,517,120-byte Qwen range from the VPS. The browser stored the same size in OPFS. | Qwen and both MiniLM files installed with the clock enabled. Chrome reported no network even when it could reach the local server. |
| Access control | Nano, MiniLM and a tenant query returned 404. The private model route returned 401. | Separate disposable Nano, Mini and Vision profiles each served their selected GGUF range and denied Qwen and ungranted MiniLM. |
| Cold restart | Closed Chrome and restarted it offline. Qwen returned 4 for two plus two. | Closed Chromium, stopped the isolated server, verified it was unreachable and restarted Chromium offline. The clock answer contained the current date and time. |
| Network and storage | 22 service worker responses, zero successful network responses after restart and zero outside requests. Minimum sampled free system memory was 2,475 MiB. | 23 service worker responses, zero successful network responses after restart and zero outside requests. Browser container capped at 2 GiB. |

Both runs showed offline license notices and saved the answer locally. The isolated browser still attempted same-origin profile and sync requests while disconnected. Those requests failed as expected. The temporary test service was removed. The production host kept serving traffic.

### Reproducing the regression

A fresh visitor failed before service worker registration because the application treated the browser connectivity flag as proof that the site was unreachable. The fix tries registration on the actual origin if no active worker exists. An already prepared offline browser keeps its existing worker.

Run the following after the workspace build with approved media from the [offline guide](../guides/offline.md). Run one model at a time.

```sh
node scripts/test-frontagent-offline.mjs
FRONTBASE_TEST_MODEL_MEDIA="$MEDIA" node --test scripts/self-host/model-media.test.mjs
node scripts/test-offline-visitor-model.mjs nano "$MEDIA/LFM2.5-230M-Q4_K_M.gguf" "$MEDIA/model_int8.onnx" "$MEDIA/tokenizer.json" --clock --isolated
node scripts/test-offline-workspace.mjs "$MEDIA" qwen --visitor
```

The local simulated connectivity check passed on Nano, Mini and Vision, including clock inference, sync replay, account isolation and opt-out. On Qwen two same-process retries stopped at the free-memory gate before reopening. The full process restart passed locally with 2,865 MiB free at minimum and in the two installations above. The full workspace checks, serial build, console validation, both media tests and all 11 package budgets passed.

Physical mobile storage eviction and live authenticated cross-device use remain separate checks. This evidence does not qualify arbitrary apps or first-time installation without any reachable copy of the site.

## Deployment and offline checks at 7cab94a7

18 December 2026 · [PR #75](https://github.com/drmoyassine/frontbase-framework/pull/75) merged the visitor installer into [main](https://github.com/drmoyassine/frontbase-framework/commit/7cab94a7aeba389e6a9d35716c15fb612324718b). The merge tree matched `5f4ed57c`. [All 14 PR checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/50255511532) and the [post-merge run](https://github.com/drmoyassine/frontbase-framework/actions/runs/50257651625) passed. No npm release.

| Host | Live build | Verification |
| --- | --- | --- |
| Study in USA | `0ac32659-4eff-4ed0-a4d0-4f2f7f16ac14` | 100% traffic, 23 bindings preserved. Workspace entry SHA-256 begins `1061ea31584b`. |
| Frontbase Cloud | `2edf0a09-1dfc-4d02-abcc-76f7a07fff92` | 100% traffic, 17 bindings preserved, including existing billing settings. Platform entry `ef87429fdd77`, workspace `1061ea31584b`. No payment. |
| Self-hosted VPS | EasyPanel main build for PR #75 | The deployment call timed out. The original job finished successfully. The logged CMS image digest matched running image `sha256:9514d3c96c0d82dc24324a0a10468409a1da2b6beba826243069c1eb07968452`. All six services healthy. Linux workspace entry `bf71d1848c77`. |

Both Workers passed candidate checks at zero traffic before promotion and live checks afterward. The Worker bundle SHA-256 begins `c58082a5cd91`. All three hosts returned 200 on health, reported setup closed and returned 401 for anonymous access to linked memory, the private Nano weights and a random unknown visitor's model route.

Each live workspace supplied 78 files. All matched the staged files on both Workers. The Linux rebuild matched 42 of 78 Windows files. All **32 visitor files** matched across the three workspace paths, including manifest version `88734b9fc14d0d1a0746b52a`. Cloud's separate platform console matched 55 of 58. The only differences were the expected editor script added to three HTML responses.

### What a fresh visitor can install

The [visitor directory](../guides/offline.md#install-a-published-visitor-agent-without-internet-access) is optional on single-site Node and Docker. Neither Worker mounts a filesystem directory. The VPS has no dedicated visitor directory configured. The live sites continue to use the Hub for new browser model downloads. Private workspace media stayed private.

Private tests used unmodified assets downloaded from these sites, disposable identities and local databases. Each fresh installation used the merged Node host on loopback with verified visitor media, outside requests blocked, a published test profile and an empty browser. The test then stopped the host and restarted Chrome offline. These results cover the deployed clients in a configured installation. They do not imply that public production visitors can already install offline.

| Source of the browser files | Fresh Nano installation | Cold restart | Lowest free RAM (MiB) |
| --- | --- | --- | ---: |
| Study in USA | Chrome enforced an 8 MiB quota. The visitor reported full storage and succeeded after the limit was removed. | Clock reply, 23 cached responses | 3,488 |
| Frontbase Cloud workspace | First message “Hi” installed the files and produced “Hello!” | Clock reply, 23 cached responses | 3,009 |
| VPS | The missing model and a corrupt tokenizer failed locally. Repair and retry succeeded. | Clock reply, 23 cached responses | 3,005 |

Each browser fetched only the selected decoder, MiniLM encoder and tokenizer from the installation for model preparation. Each test observed zero external requests and zero successful network responses on the disconnected restart. The [installer test](../../scripts/test-offline-workspace.mjs) used the archived workspace as the test console root. For the quota variant the test set Chrome's origin limit before **Install** and cleared the limit before retrying.

A separate [interruption test](../../scripts/test-offline-visitor-model.mjs) with the VPS visitor files and `--local-media` resumed a 503-interrupted Nano download at byte 262,144. The offline clock reply and history survived. Replaying a lost acknowledgement synced two conversations and one memory without duplication. Account isolation and opt-out passed. Minimum sampled free memory was 3,304 MiB.

### Public pages and the offline builder

**Live pages.** Fresh Chrome profiles used **Save offline** on each live visitor page. The VPS homepage was marked `public-v1`. It reopened from the service worker with HTTP 200 after a cold restart without network access. The Study in USA page at `/dominican-university-of-california/` returned `no-store`. The Cloud root returned a 302 redirect. Both declined to save and remained unavailable offline. No successful network responses on any disconnected reopen.

**Private records.** The disposable builder conflict test used the VPS workspace files. The offline browser rejected an incorrect passphrase, recovered an edited draft, a new local page and a note across a restart, and detected a second browser's competing edit. Explicit review created a private copy (201). The original server edit stayed intact and the unreviewed page stayed local. Minimum sampled free memory was 3,295 MiB.

The [workspace check](../../scripts/test-offline-workspace.mjs) also ran Nano separately with each deployed workspace. It used private test media, two offline Chrome launches per site, two saved notes, a clock read and a local draft containing a button. Publishing stayed disabled offline. All three tests rejected the wrong passphrase, recovered the notes and draft, and served 71 cached responses with no external requests or successful network responses.

| Workspace files | Offline restarts | Automatic / explicit recall (seconds) | Lowest free RAM (MiB) |
| --- | ---: | ---: | ---: |
| Study in USA | 2/2 | 11.74 / 8.56 | 3608 |
| Frontbase Cloud workspace | 2/2 | 12.77 / 8.14 | 3199 |
| VPS | 2/2 | 11.25 / 7.56 | 3262 |

All six recall answers selected the projector in Kyoto with the Oslo printer present. The three unsupported requests received clarification. These are repeated smoke tests on one machine, with full response times. They measure local browser inference. The separate 80-question Nano memory bank below is the accuracy check for this build.

### Signed-in recovery on PostgreSQL

The [application fixture](../../scripts/test-frontagent-offline-app.mjs) ran with the downloaded VPS SDK, a disposable PostgreSQL 17 application database and an isolated Supabase Auth v2.199.0 service. A test adapter forwarded the configured user-info request to the local GoTrue endpoint. Password sign-in, invalid-token rejection and 57 successful user validations ran against the real service. Frontbase issued the application session cookies. A fixture supplied the hosted model's reply. The test exercised persistence and recovery of that reply only.

- Chrome and Edge ran as independent clients on the same Windows machine with touch emulation at 390 × 844. All nine application test groups passed, including a failed upgrade with pending work, protected forms, both conflict resolutions, revocation, memory deletion on reconnect, opt-out and account isolation.
- With a pending unsynced edit and the browser disconnected, Chrome site data was cleared for the disposable origin. IndexedDB databases, caches and local storage keys went from 1, 3 and 1 to zero. A clean client recovered the acknowledged record, note and chat. The pending change had never reached the server and could not be recovered.
- The minimum sampled free memory was 3,007 MiB. The three isolated containers and private PostgreSQL cluster were removed.

Physical phone behavior under real disk pressure and OS eviction remains unverified. No customer login, independent physical device pair or live tenant identity provider was used. Keep those separate from browser quota enforcement, forced site-data removal and the two-browser test.

## Visitor installation from local media

18 December 2026 · Local source candidate after `0b3629ca`. The deployment results below describe the older build. No production profile, storage directory or public host was changed for this check.

[Setup guide](../guides/offline.md#install-a-published-visitor-agent-without-internet-access) · [Host and browser test](../../scripts/test-offline-workspace.mjs) · [Recovery fixture](../../scripts/test-offline-visitor-model.mjs) · [Access checks](../../packages/backend/test/workspace-models.mjs)

### What ran

- The Node host used a new SQLite database, a disposable API login and an explicitly configured public directory. The original workspace test operator belonged to a secondary tenant. Its profile correctly returned 404 on the root site. The final visitor test creates the profile on the root site, closes the operator session and uses a new unauthenticated Chrome profile. No workspace account, prefilled browser cache or rewritten model URLs. The test browser blocks non-loopback traffic. The host uses the same local file reader exercised separately in the network-disabled container.
- The anonymous browser requested the selected decoder, MiniLM and tokenizer from the profile route. Each cold restart stopped the host, checked it was unreachable, launched a new Chrome process offline and blocked requests outside the service worker. A real clock read had to supply the answer. No external HTTP requests and no successful network responses on restart.
- With a missing Nano file the endpoint returned 503. An equal-length invalid tokenizer failed preparation locally. Replacing the test file with the verified tokenizer and retrying succeeded. In a separate clean profile, sending “Hi” produced “Hello!” and prepared the same three files. Both reopened after shutdown. A preliminary run stopped on the RAM guard during preparation. No result from that run counts as a pass.
- The separate interruption fixture used the built SDK with `--local-media` and no URL substitution. A new tab resumed the failed GGUF at byte 262,144 after 503. A real offline clock answer, note and history survived. A lost acknowledgement replayed without duplicating the two conversations or single note. A different account received no history or note. Opt-out survived reload. Minimum sampled free memory was 3,181 MiB.
- The current CMS and package outputs ran read-only in a temporary 440 MiB Docker container with `--network none`, loopback only, no published ports and no inference service. The operator published Nano with the clock enabled. Anonymous requests returned 206 and the correct four-byte ranges for Nano and the two MiniLM files. The unselected decoder returned 404 and the private workspace URL returned 401. This tested the Linux server independently of the Windows browser. The container was removed. Compose configuration validated with the visitor overlay alone and with both overlays.
- API tests switched between all four published browser profiles. Drafts never granted new reads. Publication denied other decoders. Clock-off profiles denied MiniLM. The server checked ranges, tenant selectors, cross-site requests, unknown profiles and files, unconfigured and Cloud hosts, and filtered response headers. Media tests checked missing, short, wrong-digest and replaced files, cancellation, invalid ranges and directory aliasing.

### Results

| Fresh Chrome profile | Installation | Cold clock answer | Lowest free RAM (MiB) |
| --- | --- | --- | ---: |
| Nano | Explicit, repair and retry | Passed | 2,374 |
| Nano | First message | Passed | 3,495 |
| Mini | Explicit | Passed | 3,008 |
| Vision | Explicit, text only | Passed | 2,683 |
| Qwen | Explicit | Passed | 2,904 |

Qwen first stopped on memory pressure while answering. The repeat waited for the installer process and its buffers to exit before starting the next browser. The 2,230 MiB test stop stayed enabled. Vision and Qwen used text only. These checks covered the same real clock question once per fresh profile, plus Nano’s first-message case. They do not establish general answer accuracy for all four models.

The separate Nano memory regression used 4K, six threads, 128 records and a 25% populated index. A partial attempt stopped after 20 questions when the RAM guard tripped. The fresh, complete 80-question run passed `--require-95`. All 40 supported cases retrieved exactly the intended source and included the expected value. All 40 unsupported cases asked for clarification with no retrieved source. Zero wrong sources, zero extra references. The median first text arrived in 1.47 s. Minimum sampled free RAM was 2,411 MiB. This measures the existing workspace memory bank, separate from the visitor clock checks on the four profiles.

After updating the visitor routing assertions and adding local source checks, all 349 focused tests passed across 33 files on one test worker. The serial workspace check and build, host smoke, console pin, 11 package budgets, both file integrity tests, API and profile checks, offline replication and sync, 110 memory-access mutations, and four conformance fixture mutations passed. The conformance gate measured 252 of 334 operations with no violations. Its remaining categories were 31 disabled external operations, 50 expected refusals and one blocked fixture.

### Reproduction

Run from a built checkout with the verified files described in the guide. Set `CHROME_EXE` to the installed Chrome executable as needed. Run one browser at a time. The repair flag writes only to a disposable test directory.

```sh
FRONTBASE_TEST_MODEL_MEDIA="$MEDIA" node --test scripts/self-host/model-media.test.mjs
node packages/backend/test/workspace-models.mjs
node scripts/test-offline-workspace.mjs "$MEDIA" nano --visitor --repair
node scripts/test-offline-workspace.mjs "$MEDIA" nano --visitor --first-send
node scripts/test-offline-workspace.mjs "$MEDIA" mini --visitor
node scripts/test-offline-workspace.mjs "$MEDIA" vision --visitor
node scripts/test-offline-workspace.mjs "$MEDIA" qwen --visitor
node scripts/test-offline-visitor-model.mjs nano "$MEDIA/LFM2.5-230M-Q4_K_M.gguf" "$MEDIA/model_int8.onnx" "$MEDIA/tokenizer.json" --clock --natural --interrupt-install --local-media
```

This is a local source qualification. Real application identities, independent physical devices, mobile storage loss and deployment of the new profile route remain separate checks. The regular service needs local connectivity for the initial installation. Network isolation, browser data retention and permission to distribute the selected models remain the operator’s responsibility.

## Deployment and offline checks at 01dabbf4

On 17 December 2026, [PR #74](https://github.com/drmoyassine/frontbase-framework/pull/74) merged 2K.1–2K.5 into [main](https://github.com/drmoyassine/frontbase-framework/commit/01dabbf4f1a30055a7f48779a02a8601489b0df9). [All 14 PR checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/50143515960) passed, including PostgreSQL sync, browser acceptance and memory mutations. [Main checks](https://github.com/drmoyassine/frontbase-framework/actions/runs/50146655179) also passed. The merge tree matched the reviewed head `748692ce`. The Worker, Node and admin index hashes matched the local candidate in the table below. No npm release.

| Target | Live version or job | Deployment verification |
| --- | --- | --- |
| Study in USA | `188a62c4-6d59-4630-9c89-3759a39588f0` | 100% traffic, all 23 binding definitions preserved. Production workspace entry SHA-256 starts with `667298b14baa`. |
| Frontbase Cloud | `c038a7f6-792b-4d94-b1aa-a11e5cfd0d50` | 100% traffic, all 17 binding definitions preserved. Platform and workspace entries start with `74c762e86591` and `667298b14baa`. Existing billing configuration retained. No payment test. |
| Self-hosted VPS | EasyPanel `cmxrzuicj078b08p7eh2k3sbk` | Main build for #74. Running CMS digest matched `sha256:1eb33d9bf817…` from the deployment log. All six persistent services healthy. Linux workspace entry starts with `c53dc1fab715`. |

Both Worker candidates were tested at zero traffic before promotion. Early probes intermittently failed to match the new shell or bundle. Retests with revalidation confirmed the exact bytes. Normal live reads without version overrides then passed on both. The EasyPanel call timed out at 300 seconds. Its original job continued to success and required no second deployment. All three sites returned HTTP 200 for health, reported setup closed and denied anonymous linked-memory requests with 401. On 18 December a repeat check matched the same GitHub main revision, both active Worker IDs, all four browser entry hashes, the offline database worker and the healthy VPS services.

### Production assets and test boundaries

- Read the live workspace shell at `/frontbase-admin/`, its two manifests and every listed file, including the visitor SDK and PGlite. Study in USA and Cloud each matched all 78 local files. The independent VPS Linux build served all 78, with 42 identical to the Windows build. All 32 visitor files, including the manifest, matched across the three workspace paths.
- At the separate Cloud platform route `/admin/`, 55 of 58 files matched. Only the three HTML responses differed. In each one, the server inserted exactly its deferred frontend editor script before the closing body. The platform and tenant consoles have different builds. Workspace tests below use `/frontbase-admin/`.
- Live page tests used an empty Chrome profile, the deployed visitor's **Save offline** action, a closed browser process and a network-blocked restart. The VPS homepage returned `public-v1` for a snapshot request, was saved and reopened from the service worker with HTTP 200. The Study in USA school page at `/dominican-university-of-california/` returned `no-store` and the Cloud root redirected to the admin portal. Both declined installation and remained unavailable offline. The Study in USA homepage also returned `no-store`. These exclusions are expected.
- For private tests the operator specified disposable accounts and deployed assets only. The retrieved files were served on loopback with the merged backend and fresh databases. No signed-in production user, payment, live form, personal passphrase or production draft was used. The [workspace test](../../scripts/test-offline-workspace.mjs) used the archived shell directory as the disk asset root. It kept the model catalog and verified local media, stopped the server, disabled HTTP cache, blocked external requests and used two new Chrome processes per model.

| Archived workspace | Browser model | Cold reopens | Automatic / explicit replies (seconds) | Minimum sampled free MiB |
| --- | --- | ---: | ---: | ---: |
| Study in USA | Qwen3.5-0.8B | 2/2 | 30.88 / 20.61 | 3,264 |
| Cloud workspace | Nano | 2/2 | 9.15 / 6.04 | 3,465 |
| VPS | Nano | 2/2 | 19.92 / 16.81 | 3,820 |

These are individual full response times on the same Windows machine, one model at a time. They include browser inference. They cannot be used to compare server speed. All three rejected a wrong passphrase, restored two notes and the button in a private draft with publishing disabled, and read the clock offline. Each used 71 cached responses, zero successful non-service-worker HTTP responses while offline and zero external requests. Automatic and explicit lookup returned Kyoto for the projector with the Oslo printer present (6/6). Unsupported alarm code questions received three clarifications. No competing source was selected. These are repeated regression probes. The independent 80-question acceptance results appear below.

- The isolated builder check using the VPS files signed into a disposable local workspace with no prepared model. A saved encrypted note survived disconnection. The test installed Nano and MiniLM, rejected an incorrect passphrase, restored an edited page and a new local draft after restart, and detected a competing edit by a separate browser. Explicit review returned HTTP 201 for a new private copy. The other client's original remained unchanged and the unreviewed local page was absent on the server. At least 3,962 MiB free in the samples.
- The [application fixture](../../scripts/test-frontagent-offline-app.mjs) used the retrieved SDK with independent browser stores, disposable application sessions, a synthetic identity provider and a simulated hosted reply. All nine groups passed against SQLite, including both form conflict choices, account isolation, permission changes, lost-client recovery, signed-in chat history and memory deletion after reconnect. The lowest sampled free memory during this SQLite run was 3,216 MiB.
- On 18 December all nine groups also passed against a temporary loopback-only PostgreSQL 17 cluster with the VPS SDK. The signed-in browser clients used touch emulation and a 390 × 844 viewport. The database stopped and the private test directory was removed. This run was serial with no model loaded. It had spot checks of available RAM, without the continuous low-memory sampler used for SQLite.
- The [visitor recovery test](../../scripts/test-offline-visitor-model.mjs) used the retrieved SDK with the test fixture's loopback model URL substitution. A 503 interrupted Nano. A fresh tab resumed at byte 262,144. It answered the local clock question offline, recovered history and a note, then replayed a lost acknowledgement without duplicating the two conversations or memory record. Account isolation and opt-out survived. At least 3,763 MiB free.
- **PR #74 required the Hub for a fresh visitor installation.** A separate empty browser with a touch viewport ran the unmodified Study in USA visitor assets on loopback. With Hugging Face unavailable, the visitor attempted the external model request and reported installation failure. It offered retry and never reported a prepared device. The authenticated workspace model directory is private. Do not expose it to visitors as a workaround. A fresh site needs an explicitly configured, licensed visitor source for all required assets, with a new installation test before claiming this capability.
- **Outside this verification.** No real identity-provider or tenant accounts, physical phones, mobile OS eviction or low-device-disk tests. Browser emulation, quota enforcement and Linux ENOSPC exercise different conditions. No new multi-machine production sign-in was performed. See the [prior independent client test](frontagent-memory.md#sprint-2k3) for its separate scope.

## Local qualification before promotion

Candidate based on `8b3c0a9b`, committed as `748692ce`. These local checks predate deployment. The following sections describe that fixture only.

## What was exercised

- **Fresh workspace.** [The test](../../scripts/test-offline-workspace.mjs) launches the built Node host with a new SQLite database, a generated administrator and a new persistent Chromium directory for each model. The host uses the verified local media adapter. Chrome can reach the loopback app, with an invalid proxy and DNS rules for external destinations. It uses the real authenticated workspace route, PGlite, IndexedDB, OPFS, Cache Storage and wllama. No model responses are stubbed. The initial host is a local Node process, without an OS firewall test. The Docker case separately tests isolation.
- **Cold restart.** Shut down the app and browser. Confirm the host refuses a connection. Start the browser with offline networking and intercept external requests to disable the normal HTTP cache. Leave the service worker enabled. Reject an incorrect passphrase. Unlock, save two offline notes, insert a button in a new private draft and confirm publishing is disabled. After another cold restart, restore the notes and button, read the local clock, retrieve the target with a competing note, repeat using `/notes`, and request information that neither note contains. For Vision the first request after the first restart is a newly attached red PNG.
- **Source selection.** The first Nano attempt retrieved the saved rows after restart but refused a supported question. The benchmark fed the higher-precision selection and short extract prompt into the test runner. Ordinary chat had used a broader ranking path and a generic reference block. The fix reuses that selection and extract format for semantic profiles with exactly one personal-note slot and no other reference categories. Other categories and multi-reference configurations keep their original handling. The explicit browser command takes only the current question, requires a profile grant and has no general chat or tool fallback on missing evidence.
- **Cache keys.** The initial Vision test reached the UI's ready state after downloading all four assets but failed on the first cold image turn. The installer used a combined decoder/projector key and Liquid's loader opens each separately. Setup now uses two independent keys for Liquid, preserving the existing Qwen protocol.
- **Attachment timing.** Fixing installation uncovered a second issue. With fast input, the first solid red PNG produced “blue” (59 tokens). Later red, green and blue turns passed. Removing the clock tool still gave 59 tokens and the wrong answer on the first turn, versus 141 tokens for an image turn without tools. During cold discovery the picker initially advertised text-only OCR. Resolving the saved profile then cleared the pending file. Waiting for Vision before attaching restored all four image inputs at 213 tokens with the clock granted. The picker now waits for discovery, and a model change clears the old attachments before paint. The final test checks that the enabled picker supports images and the file is still present at submission.
- **Network evidence.** A first counter treated ordinary HTTP cache hits as server responses even with the server stopped. The acceptance runs disable this cache and fail on a successful non-service-worker response or an external origin. Browser figures count responses observed by the test, not operating system packets.

### Candidate fingerprints (SHA-256)

| File | Digest |
| --- | --- |
| Node bundle | `e8e213708fd6f54eb35b70b32fd5c79e29b6a60caf4e9b931f87850a60ea57e8` |
| Worker bundle, built only | `780c82be0c7fe817ceab6b6736aad884e5bdb1c84c79fc7a842abc176edc27f3` |
| Staged admin index | `37517a137eebd916641cfb6c8fb66248958240103ffe86cd045722531ba65a89` |

## Browser results

Windows 10 x64 Chrome user agent (headless Chrome 159), Node 26.7.0, local Windows host, one model at a time. Local browser profiles used 4,096 tokens. OS background work varied during the run. The table gives one end-to-end sample per action, including waiting for the full reply, and the minimum available system RAM sampled during each final profile. It is not a throughput comparison or a first-token latency test.

| Profile | Clock | Automatic note | Explicit note | No supporting note | Cached responses offline | Free MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Nano | 0.92 s | 11.62 s | 7.07 s | 2.43 s | 71 | 3,958 |
| Mini | 0.90 s | 13.25 s | 6.55 s | 1.93 s | 71 | 3,856 |
| Vision | 0.38 s | 8.49 s | 5.97 s | 2.40 s | 94 | 3,516 |
| Browser Qwen | 0.91 s | 21.68 s | 12.16 s | 1.93 s | 71 | 2,976 |

All four fresh installs and eight disconnected reopens passed. Each browser saw zero outside origin requests and zero successful network responses during offline use. All four clock questions returned the current year and a time, all eight location replies used Kyoto instead of the unrelated printer location in Oslo, and all four missing-code questions prompted clarification. The image check identified red, blue, green and red in sequence (9.10, 8.66, 8.07 and 9.09 s). These are repeated functional checks of four profiles, not independent evidence of 95% general vision or reasoning quality. Qwen's optional image projector was not installed.

One earlier Vision attempt was stopped by the RAM guard at 2,155 MiB before inference. During the first full Vite build a separate spot check briefly showed about 1.1 GiB free on this shared machine. No model was running during that build. The final model checks used a higher start threshold and a stop guard, with no concurrent model runs.

### Evidence selection

The stored acceptance bank exercised Nano at 4K and six compute threads with 128 memories, starting at 25% index coverage per question. This is a regression run of the established bank. Across 80 unique questions, the scorer checked the selected record ID and quoted evidence independently of the reply.

| Gate | Result |
| --- | ---: |
| Correct first source | 40/40 |
| Correct literal answer using that source | 40/40 |
| Unsupported requests clarified | 40/40 |
| Wrong source, unnecessary references | 0, 0 |

The minimum was 95% per bank and no wrong-source selections. The median first visible text on supported questions was 630 ms with the benchmark runtime prepared. Median prefill was 228 ms. The process recorded a 1,506 MiB browser private-memory snapshot and at least 3,754 MiB available system memory. The benchmark uses the explicit notes-only route. Its measurements do not represent the app's cold restart times or the other three models. The separately checked page and style requests still selected their correct tools.

### Isolated Docker and media

- **Node media tests.** Both tests passed including the real pinned tokenizer. Requests outside the catalog, damaged media, a same-size replacement after an earlier valid read and invalid ranges failed closed. Cancellation of one stream left another intact. The [preparation test](../../scripts/test-offline-media-space.mjs) filled only a private 26 MiB `tmpfs` while copying a decoder. Linux returned ENOSPC. The output contained no partial files. Retry on a 184 MiB mount succeeded, and rerunning over an existing directory was rejected.
- **Isolated inference.** The [Docker test](../../scripts/test-offline-docker.mjs) mounted the current entrypoint and pinned Qwen read-only in Docker 26.1.4. Standalone network mode `none`, no published ports, 4K, six CPU threads, 1,400 MiB cap. It returned the current identifier on 20/20 streamed requests with alternating order and no retired values. The lowest free system memory sampled was 3,237 MiB.
- **App and inference together.** The same inference image and a 480 MiB CMS ran on a throwaway internal bridge without published ports. The CMS used the new manifests, built packages, staged console and local model media, with SQLite on a temporary filesystem. The older Linux image alone had outdated package exports. The non-root workspace did not see the hosted binding. A disposable root administrator accessed it. Anonymous requests received 401. Authenticated byte ranges returned the GGUF header. This covers the two services, with a separate Compose configuration check. The full default stack was not started.
- **Important failed controls.** An unconstrained Docker chat requested clarification instead of copying a supplied number. In another attempt a generic extraction prompt produced the retired 9217 instead of 4625. Both values were in one message, with no private retrieval. This was a generation error. It failed the same wrong-source rule. We retained the exact message as the first regression, including the misleading value. The test profile now explicitly names the current field and excludes retired fields, with zero temperature and no tools. No production prompts were changed.
- **Published profile retest.** [Workspace Agent API](../../scripts/self-host/offline-probe.mjs), actual server harness and streamed text deltas. Direct control 20/20, regression 20/20, new bank 20/20. The second bank reverses the field order and places the current value above the retired value numerically. No retired values selected in the final banks. The lowest free RAM sampled between steps was 3,422 MiB. This qualifies the specific profile on these records. It does not prove that a general prompt reliably selects arbitrary source values. Use authorized, scoped data for high-consequence decisions.
- **Images.** `frontbase-frontagent:local` at `69f9b91b29fb25724938205811c0ea5fb14aef15751eaad4484f4f20aa35a17a`. CMS base `frontbase-phase456:4bd7134a` at `d247e28427f8f3cd5d634ff4064cf54114f95c362ab57d798b6c181144fa0d7b`. A final independent inventory found no remaining test containers or networks.

## Recovery and boundaries

- **Chromium storage.** Enforce an origin quota only 64 KiB above measured usage. Attempt to install a larger shell using a real Cache Storage write. The upgrade failed, the old shell remained addressable and installation succeeded after restoring the normal quota. This complements the earlier injected failure at the final pointer write and tests the previous shell offline. No real user profile is involved.
- **Application records.** The local two-browser fixture uses a synthetic sign-in provider, real application sessions, PGlite, encrypted sync and a test database. While disconnected, commit a new value to the disposable client, read it back locally and discard the whole client. Sign in to the same test account in an empty browser. Only the last synchronized data recovers. This demonstrates why the warning matters. A lost, unsynced edit has no server copy.
- **Authorization.** Local tests include privileged and anonymous downloads, ranges, invalid ranges, digest mismatch, same-size replacements, cancellations, offline unlock with a wrong key, permission changes, conflicts, deletion and unrelated accounts. None is permission to redistribute model assets publicly.
- **Remaining at the end of local testing.** See the deployment results above for follow-up. Include real identity-provider accounts and independent devices, prepared private draft review and reconnect, application submissions and signed-in visitor chat. Obtain physical mobile browser and real device storage pressure evidence. The Linux installation check and Chromium quota cap cover different layers. Neither simulates mobile OS eviction. Initial visitor model downloads from the public Hub are separate from the private workspace transport. A new visitor profile has not demonstrated installation on an isolated LAN. Keep these rows open.

### Other gates

- The interrupted Nano visitor installation used the local visitor fixture. It stopped on HTTP 503, resumed at byte 262,144 in another tab, reopened offline, read the clock, replayed a lost acknowledgement, preserved isolation and honored opt-out. At least 3,773 MiB remained available in its samples. The nine application groups passed with at least 3,442 MiB available.
- The recursive checks and build passed with one package at a time. After the final Vision attachment fix the console checks, console, example host and framework staging were rerun, including the console pin (32 JS and 1 CSS), all package budgets and local host smoke. Windows used Node 26.7.0 and pnpm 10.15.1, which warned that the example requests Node 22. The Docker CMS used Linux Node 22.24.0.
- The first Vitest run timed out at five seconds on the existing legacy prompt editor test. Running all 33 files again with a single thread worker and a 20-second test timeout passed 346/346. This changed no test assertions or repository timeouts. Browser profile, selection grants, offline builder API, the ten policy tests, offline sync, lost acknowledgement and bulk vector replication passed. All 110 memory mutations were rejected and all four conformance fixture mutations were detected. The existing backend contract gate recorded 252 conforming operations and zero violations out of 334, with 31 external operations disabled, 50 expected refusals and one blocked fixture. The 95% target applies to the answer banks, not contract coverage.
- No release was cut and no production instance was changed. The local Docker proofs use egress isolation, not a live credential or production tenant. No authorization rule was relaxed for these checks.

## Reproduce

Use the repository's build and [local media instructions](../guides/offline.md#prepare-the-workspace-from-local-media). Keep model files and test profiles outside the checkout. These commands target local fixtures. Use one process at a time. Set `CHROME_EXE` if the browser is outside Playwright's installation.

```sh
pnpm -r --workspace-concurrency=1 check
pnpm -r --workspace-concurrency=1 build
pnpm console:check
node scripts/quality/package-sizes.mjs
FRONTBASE_TEST_MODEL_MEDIA="$MEDIA" node --test scripts/self-host/model-media.test.mjs
node scripts/test-offline-workspace.mjs "$MEDIA" nano
node scripts/test-offline-workspace.mjs "$MEDIA" mini
node scripts/test-offline-workspace.mjs "$MEDIA" vision
node scripts/test-offline-workspace.mjs "$MEDIA" qwen
pnpm --dir packages/console exec vitest run src/components/agent src/lib/offline-builder --maxWorkers=1 --no-file-parallelism --testTimeout=20000 --pool=threads
node scripts/test-frontagent-offline.mjs
node scripts/test-frontagent-offline-app.mjs --low-memory
node scripts/test-offline-visitor-model.mjs nano "$MEDIA/LFM2.5-230M-Q4_K_M.gguf" "$MEDIA/model_int8.onnx" "$MEDIA/tokenizer.json" --clock --natural --interrupt-install
node scripts/test-offline-media-space.mjs "$MEDIA"
node scripts/test-offline-docker.mjs "$MEDIA/Qwen3.5-0.8B-Q4_K_M.gguf"
node scripts/test-offline-docker.mjs "$MEDIA/Qwen3.5-0.8B-Q4_K_M.gguf" "$MEDIA"
```

For Docker, preload the images first. Set `FRONTBASE_CMS_IMAGE` and `FRONTBASE_AGENT_IMAGE` to local image tags if different from the Compose defaults. The two-service probe mounts the current dist directories over the Linux runtime image with the installed dependencies. It uses an internal Docker network, temporary SQLite and no host ports. It excludes Redis, Garage and PostgreSQL. The standalone Qwen probe uses `--network none`. The out-of-space check requires a cached `node:22-slim`.

For the 80-question evidence check, use the [browser fixture](../../scripts/test-frontagent-profiles.mjs) filenames, which differ from the operator media filenames. Test the same model once per run.

```sh
FB_QUALITY=acceptance FB_SIZES=128 FB_FILL=25 node --expose-gc scripts/test-frontagent-profiles.mjs "$FIXTURES" --catalog --system1 --memory-notes --note-policy=scale-partial --memory-nano > "$LOG"
node scripts/report-frontagent-memory-evidence.mjs --require-95 "$LOG"
```
