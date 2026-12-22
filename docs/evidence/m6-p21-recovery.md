# M6 P21 · browser recovery and rollback

2026-12-22 · Based on `0febd97a`. All accounts, translations, datasets, databases, browser profiles and Docker volumes used in these tests were synthetic or disposable. No production operations, hosted deploys, DNS, plan or billing changes. These results extend the [P20 and initial P21 matrix](m6-sync-compatibility.md).

## WebKit and hardware

- **Playwright WebKit 26.5 on Windows** passed the full [two-profile test](../../examples/cf-full/test/offline-checkpoints.mjs). Both a narrow touch-capable profile and a desktop profile visited English and Arabic. Only the three displayed records were retained. The fourth remained unseen. Each locale had its own checkpoint.
- With browser processes restarted and the loopback server dropping sockets, the viewer reopened, read both languages and searched locally. Connectivity signals were supplied separately. Initial offline viewer restart took 21.75 s on this run. First saves of each profile took about 42 and 44 s. Treat these as local observations on a busy workstation. They do not establish mobile latency or Safari support.
- Reconnect produced two scope checks and two unchanged responses with no bodies. An Arabic approval changed only the Arabic checkpoint. The quota exception injected after upsert and the interrupted transaction preserved the previous rows and checkpoints. Retry applied edits, a deletion and a filter exit. The independent profile recovered. A Saved View change invalidated stale copies. A tenant replacement on the same origin received no retained IDs.
- **Native input.** Only the Windows touchscreen was available. Chrome detected ten touch points. The operator reported tapping both fields on the first attempt. The combined focus check timed out on English. In a second run, separate instrumentation recorded focus and mouse pointer events, with no trusted touch event. The field stayed orange and the test never advanced to Arabic. This does not identify the physical input device or the source of event conversion. Keep Windows finger input unverified. Use a local session with native touch delivery for the next check.
- **Unverified hardware.** No iOS or Android phone was connected. Test Safari and Chrome on real phones with an isolated HTTPS deployment. Include process termination, suspended tabs, low memory, persistent storage eviction and a prolonged radio outage. Use actual finger taps for search and refresh, check Arabic direction and scope expiry, and verify a changed account never inherits the old copy. Record OS, version, available space and elapsed time without device identifiers.

## Prolonged outage and pressure

The [resilience test](../../examples/cf-full/test/offline-resilience.mjs) sets a seven-day grant for one Viewed Saved View and uses a controlled browser clock. A partial append keeps the first authorized expiry. Each offline launch disconnects the browser and drops all origin sockets. The system clock is unchanged.

| Check | Observed |
| --- | --- |
| Hour 24 in EN, hour 144 in AR | Both restarts returned the original saved payload and checkpoint. No requests reached the fixture. |
| Reconnect on day six | Revalidated the changed source and approved Arabic text. Both appeared and renewed their timestamps. |
| Storage pressure | The Chromium origin quota was set to measured usage plus 512 KiB. A bounded Cache Storage write hit a real `QuotaExceededError`. The test cleared its temporary cache and override. Rows and checkpoints remained identical before and after offline restart. |
| Day 12, then day 14 | Renewed copies remained usable at day 12. After expiry, both disappeared and stayed absent after a restart with the clock moved back. |

This covers logical time passage and actual browser quota enforcement. No physical disk was filled. The separate WebKit transaction fault proves the rollback path using an injected exception. Actual PGlite disk exhaustion and continuous multi-day mobile suspension still require device evidence.

## Deployment and publication rollback

**Chrome, same origin and database.** The test published a second manifest, then restored the original hash with a new generation. It rejected stale expected pointers at both transitions. Online revalidation removed copies from the replaced publication. After visiting again, both languages regained the original grants and only current records, including the English edit and approved Arabic update made while the second version was active. A rollback must never undo a live record edit.

The first fixture revision changed the title sort order, making an additional record visible during seeding. The test now keeps the first title first. A concurrent build also temporarily removed browser assets during an intermediate run. The recorded passing run used the completed build.

The separate [PGlite upgrade test](../../examples/cf-full/test/pglite-upgrade.mjs) passed seed, upgrade, interrupted migration recovery, retry and rollback to the `8a98952f` client for EN and AR. It checked restored page data, exported JSON, notes and vector lookup. The two-tenant protocol also passed on local D1.

[Package check](../../packages/backend/test/offline-package-rollback.mjs) used local Docker Desktop with networking disabled, no published ports, a single temporary volume and a fresh container at each transition. The installed npm proof image was `sha256:63d0455df2668b6c8500007f9466c46a59c918265bbd5feacc6afebb74985fce`. The middle run mounted the current package's Node entry, console assets and backend, edge-core and edge-infra builds read-only on its installed Linux dependency layer. The last run used the original image with the same data. The probe compares the initial and restored observations, including language, visibility, status and the presence of the grant.

| Surface | Installed → current → restored |
| --- | --- |
| HTTP EN | 200 → 200 → 200 |
| HTTP AR with provider unreachable | 503 → 503 → 503 with no fixture record text |
| Package renderer with synthetic translation service | 200 → 200 → 200 for both, correct EN/LTR and AR/RTL text, excluded row absent |
| Viewed record grant | Absent → present → absent. The current package returned only permitted ID 1 and distinct EN/AR checkpoint scopes. |

**Rollback boundary.** The installed package predates public offline lists. A runtime downgrade returns the earlier online behavior. It does not promise continued availability of the new offline feature. A disconnected device cannot be recalled immediately. Revoke before retiring a deployment and account for existing expiry windows.

The network-disabled host cannot reach its configured translation provider. Successful Arabic rendering used the real package renderer with a synthetic provider at its external fetch interface. The actual HTTP Arabic outage is a failure case, never a successful bilingual HTTP qualification. A clean Dockerfile build could not resolve the registry frontend. The installed fallback builder did not recognize `COPY --parents`. Repeat with the two clean images and a reachable isolated provider before claiming clean-image or hosted parity.

## Reproduce from a built checkout

```powershell
$env:P21_ENGINE = 'webkit'
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs
$env:P21_ENGINE = 'chrome'
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs --resilience
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs --native-touch
node --expose-gc examples/cf-full/test/offline-checkpoints.mjs --protocol --d1
$env:CHROME_CHANNEL = 'chrome'
node examples/cf-full/test/pglite-upgrade.mjs
node --expose-gc packages/backend/test/offline-package-rollback.mjs frontbase-npm-proof-bdd6d484db-cms:latest
```

The WebKit test needs OpenSSL and uses a temporary certificate for loopback. Native touch needs an operator. Touch the orange search field once per language. The check waits for trusted touch and focus separately. The test checks a trusted touch event on the focused field and automates the following search. The Docker test requires the local package image and Docker Desktop. It does not pull an image.

Passed `pnpm -r check`, `pnpm -r build`, `node scripts/ci/vercel-snapshot.mjs`, the FrontAgent viewed-checkpoint, browser-storage and offline-replication tests, backend offline-sync and offline-builder tests, live-list consistency, translation live-list and Saved View query mutation suites, offline database assets and compiler service-worker no-leak check. The Vercel snapshot check verifies artifact consistency only.

**Follow-up on `f910d29c`.** [Clean-image and hosted HTTP rollback](m6-p21-http-rollback.md) passed with a reachable translation fixture in both languages. Read the hosted storage and routing limits before applying this result to another deployment. Physical mobile testing is deferred by the owner. The intermittent closed-channel observation, lost-device policy and private synchronization eligibility remain open. No expansion of multi-tenant Cloud scope.
