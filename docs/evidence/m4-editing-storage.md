# M4 item 9 · Builder editing and local storage

2026-12-20 · [Pushed control](https://github.com/drmoyassine/frontbase-framework/commit/8fcf44e887e1ec30dfbf186e9e94f88aef13c27b) · [Individual trials](m4-editing-storage.csv) · [Stage baseline](m4-builder-stages.md) · [Plan](../history/plans/framework-architecture-performance.md#next-comparison)

**Retain the edit index for review on the planning branch. Leave storage unchanged.** The first edit improved in both languages and both run orders. The Arabic pairs cleared the noise threshold. One English pair did. The repeat edit and Save measurements do not support a general speed claim. Stop here under the [pause rule](../history/plans/framework-architecture-performance.md#when-to-continue-or-pause). Production and DNS are unchanged.

## Control and decision rule

Each comparison used its own control visits to the same pinned build. The [earlier study](m4-builder-interactions.md) compared older versions. We reused its protocol and measured fresh controls. We ran 20 fresh, serial Chrome sessions with no concurrent build during timing. All 20 had the expected edited layout, title expression, untouched alternate version, 499 editable text instances and exactly one successful page PUT. No uncaught page errors were observed.

- A uses the unchanged Console. Samples 01–04 repeat A in EN, AR, AR, EN order to establish noise.
- B changes only [edit target discovery](../../packages/console/src/lib/builder/editableText.ts). Samples 05–12 run A/B in each language, then B/A in reverse language order. Primary measure is the first automation action through the first matching frame. Check delay before DOM input, input through frame, main-thread long tasks, prepared edits and saving separately.
- C is a disposable storage prototype built from A without B. Samples 13–20 repeat the same order with C. Primary measure is Save click through the confirmation appearing in the DOM. Do not combine the two experiments.
- Require a structural reduction and test the two differences independently against the largest of 50 ms, 10% of the paired A time and the absolute A/A difference for the operation and language. Both differences must exceed that threshold in the same direction to call a repeatable change. Any functional failure takes precedence. The threshold for first action was 266.3 ms EN and 133.0 ms AR. For Save it was 363.3 ms EN and 397.4 ms AR. Descriptive means use two observations per build and language. Individual trials show the range. These samples do not support a p95 estimate.

## Editing

Each plain text component used to search the same frame for all marked roots. B creates a map from authored ID to all matching elements on the first simple text lookup in a pass. The map becomes unreachable when the pass ends. The next pass reads the current document, including newly hydrated rows and alternate versions. The root fallback, nested labels, preview behavior, binding exclusion and 120 ms timer remain intact.

| Language | First edit A → B, forward (ms) | First edit A → B, reverse (ms) | Mean A → B (ms) | Prepared mean A → B (ms) |
| --- | ---: | ---: | ---: | ---: |
| EN | 353.5 → 293.3 | 617.6 → 263.1 | 485.6 → 278.2 | 190.5 → 199.6 |
| AR | 550.6 → 287.5 | 471.9 → 294.7 | 511.2 → 291.1 | 199.1 → 217.6 |

Across the observed final frames the count of document-wide `[data-fb-id]` queries fell from 1,000–1,500 to 4–6. This includes rectangle measurement and varying numbers of passes. The [regression test](https://github.com/drmoyassine/frontbase-framework/blob/356e2b4ee2a52e36a0e04be1253a92eddee146e0/packages/console/src/lib/builder/editableText.index.test.ts) asserts one scan for a stamping pass, no stale references after replacing an instance, and no scan in preview.

Average time before the input event changed from 35.9 to 41.5 ms EN and 44.5 to 50.5 ms AR. Time overlapping long tasks during the first action fell from 288 to 96.5 ms EN and 298 to 100 ms AR. These are overlapping intervals and include work outside the marker code. The benefit was after input. Prepared edits were 9–19 ms slower on average, below the agreed floor. One Arabic B Save took 1,951.1 ms versus 1,100.3 ms on A. In the opposite order B took 908.4 ms versus 1,186.2 ms. No repeatable Save regression was established.

## Storage

The prototype fetched the encrypted page snapshot and its pending journal in one parameterized query under the existing lock. The journal opened only after the owner check. The pending write still preceded session validation and PUT. A separate revision read, snapshot replacement and journal removal still followed acknowledgement. The test changed no live schema or account.

| Language | Save A → C, forward (ms) | Save A → C, reverse (ms) | Mean A → C (ms) | Mean preflight storage A → C (ms) | Mean PUT A → C (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| EN | 1,697.6 → 1,262.0 | 1,434.1 → 1,214.3 | 1,565.8 → 1,238.2 | 874.5 → 594.8 | 17.8 → 17.9 |
| AR | 1,168.8 → 1,284.2 | 2,142.7 → 1,335.0 | 1,655.8 → 1,309.6 | 869.4 → 557.7 | 19.9 → 20.5 |

The device-item read count fell from three to two including acknowledgement. The apparent mean saving of about 21% in each language hides a 115.4 ms Arabic slowdown and an unusually slow reverse control. Only one pair per language cleared the Save threshold. The preflight interval improved in all four pairs, but acknowledgement time varied. Overlapping local calls occupied most of each Save window. Concurrent local writes were visible. The traces cannot assign every write to a particular feature. Any future test should isolate that contention before changing durability or batching acknowledgements. The prototype and its temporary tests were excluded from the planning branch.

## How to repeat and interpret the CSV

1. Follow the [signed-in local fixture](m4-builder-interactions.md#how-to-repeat) with Chrome 159 on Windows at 1500 × 950, pnpm 10.15.1 and Node 26.7.0. The example declares Node 22. Use one local CMS engine, in-memory SQLite owner, fresh browser context and new origin for each run. Block external requests. Use production-mode community assets. Change only the specified Console code. Keep the same backend and browser.
2. Seed a bound Heading followed by 499 plain Text components, with an alternate on the last. Match browser locale and authored strings. The ordinary page has no language metadata, so this measures English and Arabic editing on the same LTR shell. The separate routed EN/LTR and AR/RTL recovery checks use a localized mixed layout.
3. Wait for the resolved title and sibling order. Start before finding the property without prefocusing. Change the prefix, keep `{{ page.title }}`, then measure to the animation frame with the updated heading and sibling order. Wait for preparation and 700 ms, restore the prefix, wait 250 ms and repeat. Read the final frame scan count after 800 ms. Save once. Read back the full server layout independently.
4. All durations are ms. First and repeat columns record action to input, input to frame, total, timer delay and iframe delivery. First long is overlap with browser long tasks. Save includes queue to lock, prior to session check, authentication up to dispatch, PUT, after-response reconciliation through unlock, and time to toast. Engine time lies inside PUT. Transaction count and busy time come from local database worker IndexedDB completion events. Busy is the union clipped to Save. In the storage experiment only, instrument the device-item query boundary in the served test asset. Calls count all observed device-item operations in the lock window. Read calls count SELECTs. Store time unions their elapsed intervals including writes. Blank values indicate unmeasured data. Do not add nested times or equate elapsed waits with CPU or disk time.
5. Use the [restart procedure](m4-restarts-touch-and-published-pages.md#editor-recovery) on B for mixed layouts and real direction. Keep the server unavailable across restart, reauthorize the owner and require the correct heading, all twelve records in both widgets and one recovered write.

## Verification

- Retained code and tests are in `0f4c84e6`. The measured build and verification used the isolated local workspace. The three committed source and test files matched the verified copies by SHA-256.
- The focused marker and canvas run passed 38 tests. The disposable C trial passed 45 offline tests before removal. These counts overlap the wider suite.
- The first wider run passed 143 of 144. The same Card duration assertion failed on `8fcf44e8`. The localization display contract passed via `node packages/edge-core/test/localization-surfaces.mjs`. Corrected the [Card inventory test](../../packages/console/src/lib/builder/recordDetailTemplates.test.ts) to assert that ordinary translation discovery excludes source-only duration and the editor can explicitly request it with record identity intact. Both paths exclude unrelated data. No change to runtime translation policy.
- The corrected Card suite passed 16 of 16. The final Console Vitest run passed all 144 tests across 24 files covering Builder, canvas, offline drafts and session recovery. Both Chrome restart checks on B passed with one authorized PUT each after reconnect and the expected localized layouts.
- `pnpm -r check` and `pnpm -r build` passed on the retained implementation with `FRONTBASE_CI_INCREMENTAL=1` before the test-only assertion repair. The example emitted a Node engine warning. Hosted, credential-gated and production checks were outside this local comparison.
