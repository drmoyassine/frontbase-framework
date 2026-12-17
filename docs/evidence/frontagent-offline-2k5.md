# Sprint 2K.5 · Offline qualification

Local candidate based on `8b3c0a9b`, 17 December 2026. This is engineering evidence for the source checkout. It makes no claim about npm, a deployed revision, mobile hardware or an external identity provider.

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
- **Scope remaining.** Repeat the pinned revision after promotion on Study in USA, Frontbase Cloud where supported and the VPS. Include real identity-provider accounts and independent devices, prepared private draft review and reconnect, application submissions and signed-in visitor chat. Obtain physical mobile browser and real device storage pressure evidence. The Linux installation check and Chromium quota cap cover different layers. Neither simulates mobile OS eviction. Initial visitor model downloads from the public Hub are separate from the private workspace transport. A new visitor profile has not demonstrated installation on an isolated LAN. Keep these rows open.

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
