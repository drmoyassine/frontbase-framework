# M4 item 10 · Builder package repair

2026-12-20 · Local repair `a3765baf` · [Distribution baseline](m4-distribution.md) · [Active plan](../history/plans/framework-architecture-performance.md#item-10-and-release-qualification) · [Size policy](../../scripts/quality/package-sizes.json)

The [pinned baseline](https://github.com/drmoyassine/frontbase-framework/commit/777c924b952463b3bb788143f3bf7109896f9a03) records the same package code as `f9d41c22`. Standalone Builder exceeded both reviewed ceilings. The five new descriptor files explained 42,646 of 42,900 extra extracted bytes relative to main. The controls themselves are used by the offline panel.

## What changed

Keep one synchronous [generated descriptor](../../packages/builder/scripts/build-descriptor.mjs). A second wire format would require a decoder in the browser and another way to reconstruct user controls. Instead, [Builder's build](../../packages/builder/package.json) avoids shipping implementation comments a second time in JavaScript. First TypeScript checks the project and emits documented declarations. Only if that succeeds, the same compiler emits JavaScript and matching maps with comments removed, skipping a redundant type check. The generator still runs last. The source files, declarations, mappings to TypeScript, license and package limits are retained. No dependency or loader was added. The extra compiler invocation has a build cost. This is a size fix with no build-speed claim.

## Size results

| Standalone Builder | Baseline | Repaired | Ceiling | Remaining |
| --- | ---: | ---: | ---: | ---: |
| Packed bytes | 108,559 | 93,591 | 103,493 | 9,902 |
| Extracted bytes | 570,955 | 517,926 | 543,548 | 25,622 |

A real npm 11.19.0 archive and the npm 12.0.2 dry run on Node 22 agreed. The latter also reproduced the original numbers against the previous staged distribution. Standalone SHA-256 was `1bd6a0155aceea583f31988aaaa1e6733d8cc7d01cebd561c654c512651a51fa`. Savings were 14,968 bytes compressed and 53,029 extracted. The package size guard and reference file are unchanged.

## Verification

Use a clean copy of the pinned baseline plus the repair. Windows x64, Node 22.23.5, TypeScript 5.9.3 in Builder and pnpm 10.15.1. Both archived consumers ran outside the workspace. Any npm installation used the local registry for unpublished standalone dependencies. No hosted data, production deployment, DNS or package publication.

1. Run `pnpm install --offline --frozen-lockfile`, `pnpm -r build`, `pnpm -r check` and `pnpm quality:packages`. All passed including all 11 size checks. A separate negative fixture using the same checked declaration pass rejected an invalid function return with TS2322 before JavaScript emission.
2. Compare workspace Builder, staged full Builder and staged standalone Builder separately with the prior distribution. Each had the same file set, 28 identical declarations, 28 equivalent JS modules when parsed and reprinted with TypeScript comments disabled, and 27 map files targeting the same sources. Generated built-ins matched byte for byte. The first map check expected mapping segments even where only comments had been emitted. After verifying both type-only files emit just `export {}` plus their map links, require nonempty mappings for executable modules. Those checks passed. This compares emitted content and map targets, without claiming every debugger position was tested.
3. Run `pnpm --filter @frontbase/builder test`. All 39 registry tests, the [panel test](../../packages/builder/test/panel.mjs), canvas performance and browser exclusion passed. The panel check now asserts component key order as well as complete property arrays and values. The canonical registry, embedded and offline descriptors agree for 44 component types and 242 property definitions.
4. The Console Vitest run covered `src/lib/builder`, `src/components/builder/canvas`, `src/components/builder/PropertiesPanel.test.tsx`, `src/lib/offline-builder` and `src/lib/sessionRecovery`. All 146 tests in 25 files passed. The [descriptor tests](../../packages/console/src/lib/builder/registryDescriptor.test.ts) cover cold 503 fallback, malformed metadata, whole-type overrides, reconnect and project isolation.
5. Use the pack and clean install stages of the [consumer harness](../../packages/frontbase/test/release-consumer.mjs) for Builder with its edge-core and translation dependencies and for the full package. All 8 standalone and 102 full runtime imports passed, plus strict NodeNext and Bundler types. In each clean install, register stock components and compare the projected serialized agent export to the public built-ins subpath. Both matched all 44 types. The full archive was 26,729,725 packed and 103,443,533 extracted bytes. Other downstream consumer runs from the baseline were not repeated.
6. Repeat the [cold restart exercise](m4-restarts-touch-and-published-pages.md#editor-recovery) in Chrome 159 with the rebuilt Console and a local SQLite fixture. The first attempt in each language stopped before restart because a secondary fixture script was missing. Restoring that helper and rerunning in fresh profiles passed English LTR and Arabic RTL. Each draft survived a full browser restart during the outage, made one authorized PUT after reconnect and matched the expected server layout. Both widgets recovered their 12 rows.

The next bounded comparison is FrontAgent SDK reuse. Preserve the standalone SDK, Console packaging and offline manifests. Hosted deployments, registry publication, Docker and Vercel runtime checks remain outside this repair.
