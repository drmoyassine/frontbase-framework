# Form validation and dynamic rendering CPU

2026-12-19 · [Performance plan](serving-performance-p0-p1.md) · [All 504 attempts](form-render-cpu.csv) · [Local profiles](form-render-cpu-samples.csv)

**Hold promotion.** The candidate reduced average English CPU by 18.2% on the 12-card page. Arabic averaged 7.4% lower, with more uncertainty. Neither reached the 8 ms p95 target. All 504 requests on a single KWI isolate passed the content checks with successful traces and no 1102s. The test covered fixed data and one region.

## Worker CPU in milliseconds

A is the previous HTML shell implementation. B adds immutable display validation reuse, shorter Liquid lookups and a fast path for HTML escaping. Only Washington State had enough pairs to report p95. Counts above 8 and 10 are per arm.

| Page | Language | Arm | Pairs | Mean | Median | p95 | Max | Above 8 | Above 10 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Washington | EN | A | 100 | 11.9 | 11.0 | 20 | 28 | 80 | 53 |
| Washington | EN | B | 100 | 9.73 | 9.0 | 15 | 21 | 57 | 30 |
| Washington | AR | A | 100 | 13.41 | 12.0 | 23 | 32 | 91 | 72 |
| Washington | AR | B | 100 | 12.42 | 12.0 | 19 | 33 | 87 | 60 |
| Dominican | EN | A | 10 | 9.7 | 7.5 | — | 19 | 3 | 2 |
| Dominican | EN | B | 10 | 7.7 | 7.0 | — | 12 | 3 | 2 |
| Dominican | AR | A | 10 | 8.6 | 8.0 | — | 11 | 4 | 3 |
| Dominican | AR | B | 10 | 9.9 | 9.0 | — | 16 | 6 | 3 |
| Advertising | EN | A | 10 | 7.9 | 8.0 | — | 10 | 2 | 0 |
| Advertising | EN | B | 10 | 6.9 | 6.5 | — | 13 | 1 | 1 |
| Advertising | AR | A | 10 | 9.2 | 9.0 | — | 14 | 6 | 3 |
| Advertising | AR | B | 10 | 7.6 | 7.5 | — | 13 | 2 | 1 |

- English B won 62 pairs and tied 13. The paired mean difference B minus A was −2.17 ms (approximate 95% interval −2.93 to −1.43), with −2.28 ms for A first and −2.06 for B first. The p95 difference was −5 ms (−8 to 0).
- Arabic B won 51 and tied 12. The mean difference was −0.99 ms (−1.96 to +0.03), with −0.98 ms for A first and −1.00 for B first. The p95 difference was −4 ms (−8 to +4). Only the English mean interval excludes zero.
- Dominican Arabic averaged 1.30 ms higher in the smaller sample. Repeat with at least 100 pairs before concluding whether this is a regression. Both Advertising controls averaged lower. Do not compare absolute p95 across deployments.

Next isolate dynamic component rendering and the Arabic display-field pass locally, keeping data live. The 12-card candidate still exceeded 8 ms on 57 English and 87 Arabic requests. Reducing occasional outliers alone cannot meet the target.

## What changed

- The form label pass and HTML renderer used to run the full schema on every visit. Appointment time zone validation was visible under both call stacks. [Display validation](../../packages/edge-core/src/forms/public-form.ts) now checks the schema once per deeply immutable input identity per isolate, including distinct label and renderer inputs. It keeps only successful, frozen schema output in a weak map. An edited draft, replacement publication, nested mutable object or accessor must revalidate. The renderer still resolves current copy and choices and uses the current ticket. Submission validation, offline eligibility and authorization are unchanged.
- [Liquid](../../packages/edge-core/src/liquid-core/sync.ts) resolves the last one or two path segments without temporary arrays and writes compiled fragments directly. Flat own keys keep priority over nested fields. [HTML escaping](../../packages/edge-core/src/ssr/components/lib/utils.ts) avoids a global replacement when no escape characters exist.
- Both arms use the [published row skeletons](repeater-html-shell.md) from d544fcb1. Washington State retained 12 cards and 220 filled shells, Dominican three cards and 32 shells, Advertising no list. The test changes no schema or published markup.

## Where CPU went

Local workerd sampled the full layouts with the V8 inspector at a requested 200 µs interval. Per page and language, 20 alternating warm-ups preceded four 36-request blocks in ABBA or BAAB order. The [sample counts](form-render-cpu-samples.csv) count each JavaScript stack with a bundle leaf once, in column order. Native work, idle time and GC are excluded. Percentages describe local sampled stacks. Cloudflare Tail measures whole invocations separately.

| Washington State | Form validation | Other form work | Condition context | Localization | Bindings | Component rendering | Document | Other |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| EN A | 10.4% | 8.4% | 4.2% | 0% | 13.6% | 25.0% | 1.8% | 36.7% |
| EN B | 0% | 9.8% | 4.7% | 0% | 12.9% | 28.4% | 2.1% | 42.0% |
| AR A | 8.7% | 8.0% | 3.2% | 15.4% | 11.2% | 21.6% | 1.5% | 30.5% |
| AR B | 0% | 7.6% | 4.0% | 17.1% | 10.9% | 23.8% | 1.9% | 34.7% |

No warm form-validation samples remained in B across the six cohorts. First use still pays validation. Direct path-resolution leaf samples fell from 115 to 47 EN and 121 to 53 AR. Escaping fell from 296 to 157 EN and 246 to 200 AR. The remaining work includes live form HTML, dynamic attributes and conditions, and Arabic translation processing. The combined test cannot assign a hosted CPU saving to any individual change.

## Comparison protocol

- One authenticated Free Worker, version `d2221028-4b66-4037-ad61-e412aefeea68`, bundle SHA-256 `f4e1df42f1ddfa2cd31c88bc0b308388adc83f618c5841e68669993de44c0a41`. Daily analytics showed 5,623 requests before deployment. Only a temporary benchmark token was bound. No production credentials, writes, custom domains or DNS changes.
- A uses ordinary schema parsing and the previous Liquid and escape functions. B uses the changes above. Test instrumentation selects the paths inside one bundle. Both arms read [the same pinned publication](repeater-html-shell.md#measurement-design) with HTML caching disabled. The adapters supply fresh reads of fixed, production-sized fixtures. This measures rendering, excluding production database and network variability.
- Require no-store, matching publication, one detail read, one list read on Institution, one translation batch only on Arabic, the expected rows and the pinned response digest. The first warm-up changes the twelfth course title and Arabic Advertising translation in both arms and checks for the modified HTML. Subsequent requests verify restoration. No forms were submitted remotely.
- Two warm-up rounds, then 100 planned paired Washington State rounds per language and one paired control per language every tenth round. Serial pacing of at least 1.14 seconds between starts. Arm order alternates within language and reverses between languages. Stop on failure or excessive trace loss. Report all attempts. For CPU pair only successful, verified adjacent hits in one isolate within one route, language and measured round. Report nearest-rank p95 only with 100 pairs. Approximate paired 95% intervals resample ten blocks of ten rounds with replacement 5,000 times per language using Python Random(261219).choices and nearest-rank percentiles. This single deployment does not establish cross-region reliability.

## Verification


- Local commit `a1fd3c8a`, Node 22.23.4. Passed `pnpm -r check`, `pnpm -r build`, `pnpm --filter @frontbase/edge-core test`, `node packages/backend/test/live-layout-serving.mjs` and `node packages/edge-core/test/public-form-draft-mutation.mjs` (three detected mutations and a clean restoration).
- [Form regression tests](../../packages/edge-core/test/public-form-draft.mjs) cover deep immutability, nested changes, accessors, invalid configuration, language-specific labels and independent tickets. A separate Node counter covered five published forms from the pinned layouts. For each, the source and prepared copies incurred two parses on first use, zero more across 100 repeat passes and 200 parses with mutable copies. All rendered HTML matched.
- [Slot regression tests](../../packages/edge-core/test/repeater-instructions.mjs) cover flat and nested resolution, fallback, falsy data and escaping. A local comparison with the prior compiled functions also matched 50,625 four-character HTML inputs and 2,925 interpolation cases across path depths, projections and values. The local Worker completed 984 verified requests.
- The temporary Worker was removed and a read of its settings returned 404. The full backend suite, live provider latency, production reliability and a cold-start p95 were outside this comparison. No release, production or DNS change.
