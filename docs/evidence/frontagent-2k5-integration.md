# 2K.5 offline release integration

20 December 2026 · Local candidate on `8c605704` in `codex/frontagent-2k5-integration`. Isolated from the routing experiments. The offline changes originated in `e6fc56d6`. No change to billing, public model selection, live tenants, npm tags or hosted revisions.

## Installed behavior

- [Cache preparation](../../packages/frontagent/src/offline/prepare.ts) tries normal Cache Storage first. After a WASM cache write raises a DOM NetworkError, the installer requests a fresh public same-origin response once. The response must have an explicit positive byte length of at most 16 MiB and no content encoding. A shorter or longer stream fails. A quota error, denial, non-WASM resource or failed second write cannot enter a retry loop. The [test](../../packages/frontagent/test/offline-cache.mjs) covers error names, status codes, cache directives, response size and body mismatch.
- The [visitor installer](../../packages/frontagent/visitor.html) warns that clearing storage or losing device data can remove unsynchronized edits. Use a successful sync before relying on recovery.
- The [replication test](../../packages/frontagent/test/offline-replication.mjs) initially observed only the five records of the second page. The local 650 ms debounce was still scheduled after a successful manual flush. Under load it could fetch the first 16 records before the test started counting. Inserting an 850 ms gap between remote batches reproduced a third exchange with a zero-length outgoing batch. [OfflineStore](../../packages/frontagent/src/offline/store.ts) now cancels the scheduled timer after success only if it still belongs to that run. Failed exchanges and timers scheduled by newer writes retain their retry. The delayed check requires exactly the original two outgoing batches and both subsequent remote pages, with all 21 records present.
- [Browser tests](../../scripts/test-frontagent-offline-app.mjs) run with disposable accounts and real local app sessions. A simulated identity provider establishes sessions. Low-memory mode reduces concurrent browser resources. It retains the sync assertions.

## Verification record

Use the [source manifest](frontagent-2k5-integration.json) for the local base and SHA-256 hashes. It fingerprints the seven changed implementation, fixture and test files. The manifest records the reviewed files before submission to CI. Local checks cover this candidate only.

| Check | Result and scope |
| --- | --- |
| Dependency and quality checks | Frozen offline installation, dependency audit and eight quality guard tests passed. |
| Build | Serial recursive workspace build passed before the timer fix. Recursive checks passed again after it. The full rerun waited for headroom and expired before starting. The affected console, agent SDK, host and distribution were rebuilt separately with a lower heap limit. Vite reported chunk size warnings. |
| Replication | The original pull check failed. The delay test reproduced it and passed twice after the timer fix. Both runs ran the bounded retry and rejection tests. |
| Browser and builder | Browser storage quota, prior shell preservation, interrupted upgrade, simulated mobile Chromium restart, opt-out, logout, revocation and private draft checks passed locally. |
| Visitor with model | Fresh Nano using synthetic application data and local weights. HTTP 503 interrupted setup. The GGUF resumed at byte 262,144. The offline clock response streamed with 24 frames. Two conversation changes and a memory synced after reconnect, including replay after the lost acknowledgement. Identity isolation and opt-out after reload passed. Minimum observed free memory was 3,953 MiB. |
| Runtime artifacts | The first host smoke failed because Vercel staging was deliberately skipped during the initial build. Rebuilding with staging restored the tracked function. Local host smoke and Vercel configuration checks passed. The function was byte-identical to the build. |
| Staging order | The first manual incremental package build preceded the host refresh and differed from the host on 27 files. A normal dependency-ordered build puts the host first. After rebuilding the standalone agent and restaging the packages, 87/87 console files matched the verified host, 14/14 standalone SDK files matched their build and the same 14 files matched the console SDK. The console includes 21 additional offline manifest and PGlite files. Final package budgets passed. |
| Isolated PostgreSQL 17 | Private, loopback-only temporary cluster with a dedicated application role. Backend sync, private notes, builder drafts and signed-in browser flows passed. Two isolated browser contexts chose both conflict resolutions. Deletion, reconnect, storage loss, replay after a lost acknowledgement, revocation and isolation passed. Unsynced edits were lost as expected. Minimum observed free memory during this app run was 2,567 MiB. The test cluster was stopped and removed. |

### Local reproduction

Run from the integration tree with installed workspace dependencies. Leave Vercel staging enabled. Run one command at a time. For the PostgreSQL repetition, set `FRONTBASE_TEST_POSTGRES_URL` only to a disposable local test database with an isolated application role. The first local run uses SQLite. The visitor test also requires a local Chromium executable and the Nano GGUF and MiniLM assets.

```powershell
pnpm -r --workspace-concurrency=1 check
pnpm -r --workspace-concurrency=1 build
node scripts/quality/package-sizes.mjs
node packages/frontagent/test/offline-replication.mjs
node packages/backend/test/offline-sync.mjs
node packages/backend/test/offline-builder.mjs
node scripts/test-frontagent-offline.mjs
node scripts/test-frontagent-offline-app.mjs --low-memory
node scripts/test-offline-visitor-model.mjs nano "$env:B_MODELS/lfm230.gguf" "$env:B_MODELS/mini.onnx" "$env:B_MODELS/mini.tokenizer.json" --clock --natural --interrupt-install
pnpm --filter @frontbase/example-cf-full smoke:host
pnpm --filter @frontbase/example-cf-full test:vercel-config
```

After an incremental console rebuild, stage the host before `node packages/frontbase/stage.mjs`. Recheck package sizes after staging. Compare full browser assets excluding the nested tarball, and compare the standalone SDK with its own distribution.

## Rollout boundaries

The tests use local builds, a loopback server, disposable databases, simulated mobile Chromium and isolated browser profiles. The prior live results in [2K.5](frontagent-offline-2k5.md) describe earlier revisions. A physical phone, OS-driven eviction, a real identity provider on separate devices, clean public package installations and a new production rollout remain independent checks.

For release, freeze the reviewed diff on top of the current main branch and run GitHub contracts on that commit. Record each target's existing deployment ID or Docker image digest and preserve database, model media and volumes. Verify the same artifact on a disposable signed-in client on Study in USA, Frontbase Cloud and the VPS before advancing. Test recovery, read revocation and isolation independently. On failure, return traffic to that target's previous revision, keep the previous usable shell and preserve pending edits. This change requires no database migration.
