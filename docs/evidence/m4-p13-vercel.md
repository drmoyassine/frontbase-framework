# M4 P13 · Vercel deployment reproducibility

2026-12-21 · Local evidence on main `17a000c8` and candidate `d2fcf171` (`codex/p13-vercel-artifact`). The earlier startup branch `131b12c8` has different migration code and remains separate. The [restart conclusions](m4-p13-restart.md) stand.

## What drifted

A normal build rewrites `examples/cf-full/api/cms.mjs` before checking it against `dist/vercel.mjs`. That proved staging was consistent but allowed a previous Git upload entry to survive in a commit. Vercel discovers the function from the upload, so keeping a tracked entry matters. There is no evidence here of which bytes a past hosted deployment executed.

| Before | Function bytes | SHA-256 prefix |
| --- | ---: | --- |
| Git entry at main, last refreshed at `7707726f` | 6,622,636 | 5a11c3e400fd |
| First clean Windows checkout | 6,660,947 | 07cdb3d0b1d3 |
| Second clean Windows checkout | 6,661,012 | dc9620bc1537 |
| Linux target build | 6,660,944 | f4575d5d918d |
| Same Linux inputs, repeated function build | 6,660,957 | 7ffd5c7159fe |

The two Windows outputs contained 697 and 702 strict-mode directives. Ignoring those directives **for diagnosis only** resolved the entire 65-byte difference. The Linux pair differed by one directive. Redirecting workspace aliases through the bundler resolver still produced three different hashes. That experiment was discarded.

## Changes

- Give the Vercel ESM emit one explicit compiler configuration. ESM already runs in strict mode. Type checking and other host emit settings stay in place. No output comparison strips directives or accepts ignored differences.
- Hash relative Console source paths with forward slashes and a consistent sort locale. The previous Windows and Linux version stamps differed, which changed the Console shell embedded in the function.
- Refresh the tracked entry. In the full contracts build, compare the committed Git blob, staged entry and rebuilt distribution before archiving. The check runs on the neutral build. A native setup build can intentionally embed validated project metadata.
- The local deploy preflight now builds the target's workspace dependencies even when old dist files exist. Import the two operation dependencies after compiling. The fresh Linux dry run originally failed before the build because the generated edge-core deployment module was absent.
- The downloadable SDK was the only static file that differed after fixing the entry. Docker copied five package documents with executable bits. A direct Console build also copied the nested notices file with that bit. An offline repack changing only the document modes reproduced the Windows archive. Normalize those generated copies to 0644. Source permissions stay unchanged.

## Acceptance evidence

Windows used Node 22.23.5 and isolated frozen pnpm 10.15.1 installs. Linux used the local, pinned Node 22.24.0 slim amd64 image (`sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e`) and frozen workspace dependencies. Linux contexts used Git archives of main with candidate build inputs overlaid, without local dist trees. The root dry run covered the SDK handoff path. The last notice-mode change was exercised in the independent direct build that copies the notice and in the final Windows workspace build. Use identical source, lockfile, community mode and no provider or timestamp overrides.

| Path | Check |
| --- | --- |
| Windows workspace | Recursive build, function and staged copy compared with the committed blob |
| Linux workspace deployment | Root deploy dry run from clean source, followed by a second function build and host gate |
| Linux Git project | The build command from `examples/cf-full/vercel.json` on clean source, followed by a second function build and host gate |
| Packaged CLI | Two dry runs using the staged distribution and generated project configuration. The importing wrapper exposes `default.fetch`. All 100 files match between runs, including the same function, 95 static files and four staging files. The distribution excludes the downloadable SDK archive by design. |

Function size is 6,658,252 bytes. SHA-256 for each neutral function is `1a42aadaa44b94cf2327669c02a56896bd6bd10a357c4916a8a7ec664bc24383`. The 96-file static manifest, including the SDK archive, hashes to `c899ecacaaa7364ae837527cf1025236bfe0164fec311b225d6dd2bbbbfab01c` on both systems. For the same manifest, run the following from `examples/cf-full` with a POSIX shell.

```sh
find console-dist -type f -exec sha256sum {} + | LC_ALL=C sort -k2 | sha256sum
```

## Recheck before integration

Run the following from the candidate workspace. Run the last two commands in separate fresh checkouts after installing frozen dependencies to test clean startup. The Git entry check intentionally fails before a changed function is committed.

```sh
pnpm install --frozen-lockfile
pnpm -r check
pnpm -r build
node scripts/ci/vercel-snapshot.mjs
node --test scripts/ci/*.test.mjs
pnpm test:deployment-gates
node examples/cf-full/test/vercel-config.mjs
node scripts/verify-host-artifact.mjs --host vercel
node packages/compiler/test/full-deploy.mjs
pnpm run deploy:vercel -- --dry-run
(cd examples/cf-full && node build.mjs --target vercel)
```

Local checks passed, including 10 CI tests, the previous stale Git entry refusal, changed staging refusal, upload exclusions with three mutations, 25 deployment scenarios, six deployment stop mutations, boot recovery, administrator setup and session continuity. The dry run stopped before provider calls.

No remote CI, credentials, hosted upload, live routing, production or DNS changes. Rebuild and commit the entry again if integrating changes to the inputs, including the held startup work. Next, qualify HTTP libSQL in isolation and retain separate target and clean consumer checks. No M5 promotion.
