# Frontbase architecture, engineering quality and performance

Reviewed 2026-12-20 · main `c3405c00` · planning branch pushed through `8e71bf92` · integration code `fc666b62` · [Audit](../PUBLIC-RELEASE-AUDIT.md) · [Milestones](../MILESTONES.md) · [Engineering decision](../DECISIONS.md) · [P0/P1 evidence](../../evidence/serving-performance-p0-p1.md)

## Resume here

**M4 · selective integration assembled.** The 14 selected changes are together on `codex/m4-selective-integration`. Review [combined evidence](#integration-check) before moving to browser measurements. The next experiment depends on a fresh baseline. M1–M3 decisions stand, the 8 ms CPU goal remains directional and M5 owns the three unresolved CPU stops.

The [shared bundle measurements](../../evidence/m4-shared-bundles.md) describe the earlier planning build. The local integration has its own correctness results below. Main, production, DNS and release scope are unchanged.

| Milestone | Status | Decision |
| --- | --- | --- |
| M1 · P0–P1 | Closed | [Six-package audit](../../evidence/p1-architecture-audit.md) and ten priorities established. Keep the same measurement rules. |
| M2 · P2–P6 | Closed on the branch | Separate query and directory ownership, keep defensive copying and the [current localized reader](../../evidence/m2-localized-reads.md). Live English reads skip translation SQL. Separate stores use one extra Arabic batch per tested operation. |
| M3 · P7–P10 | Closed with two holds | Keep the existing writer, reader and renderer. Review the cycle fix separately. [Restoration passed 28/28](#m3-exit-review). Carry three earlier CPU stops to M5. |
| M4 · P11–P13 | Active | [Builder and recovery](#m4-item-9) passed the listed local checks. Editing trials paused. [Distribution](#item-10-and-release-qualification) has local size gains and mixed speed results. See the [integrated result](#integration-check). |
| M5 · P14 | Queued | Pin one candidate and rollback target. Require [independent qualification](#qualification-checklist) per host before any release recommendation. |

### What can move forward

**Use the isolated candidate for review.** Merging the entire planning branch would also enable two held experiments. Both remain excluded, as does the optional first-edit index. Each included commit has an independent Git provenance line and can be reviewed separately.

| Review order | Source commits in order | What to verify before inclusion |
| --- | --- | --- |
| 1 · Foundations | `61dcdbb0`, `764c338f`, `0891f553`, `8e7151b8` | [Query parity](../../evidence/m2-query-boundaries.md), [directory boundaries](../../evidence/m2-directory-boundaries.md), [row isolation](../../evidence/m2-row-ownership.md), [publication error identity](../../evidence/m3-publication-errors.md) and rollback with the existing writer. |
| 2 · Builder and recovery | `2cf6a8e3`, `8dbae72e`, `72a0e663`, `44e740ae` | [Descriptors](../../evidence/m4-shared-descriptor.md), [mixed previews](../../evidence/m4-preview-recovery.md), authorization, Retry, identity and language transitions. Test the combined sync behavior below. Include the Builder size repair before package qualification. |
| 3 · Distribution | `a3765baf`, `2d47f9ff`, `55593826`, `52c12eab`, `d2028fe5`, `c430e96c` | Builder budget, SDK reuse, Docker install invalidation, pruning, target selection and ONNX. Repeat all archive gates, full and targeted builds, host smoke, latest Smart routing and real browser inference before and after an offline restart. |
| Separate decision | `0f4c84e6` | [First-edit index](../../evidence/m4-editing-storage.md) remains optional. Verify bindings and version parity. Exclude from the initial control. No further storage trials. |
| Hold | `e3094651`, `c09017b0` | [Incremental publication](#1-hosted-publication-review) sent 79% fewer bytes for one edit but timing changed direction. [Saved View reuse](../../evidence/m3-view-reuse.md) reduced round trips without consistent CPU gains. Preserve original code paths unless separately reopened. |

### Integration check

On 2026-12-20 both planning commits (`e3b9f856`, `8e71bf92`) reached origin. A separate worktree started at the verified remote main `c3405c00`. All 14 source commits above applied with `git cherry-pick -x` in order through `fc666b62`. Compared each patch body with its source and verified nine held-path checks against main. The complete mapping and test record are in `docs/evidence/m4-selective-integration.md` on the integration branch at `f76d916a`.

- **Offline ownership.** The same five store tests passed 2/5 using the main store and 5/5 on the combined branch. Both timer cases passed on main. Main closed storage prematurely in three controlled handoffs. The combined code passed revocation while queued, during a query and during batching. Both EN and AR recovered across role, account and project changes and a full offline Chrome restart, with one authorized save per recovery.
- **Current main behavior.** [FrontAgent 3B.4](https://github.com/drmoyassine/frontbase-framework/blob/12dc2e7e/docs/evidence/frontagent-workspace-3b4.md) remains in the candidate. Local Smart routing passed 1,282 cases with zero wrong selections using synthetic provider responses. All 11 archive limits held. The Docker image measured 729,127,077 bytes and passed real embedding, OCR and English speech checks online and after an offline restart.
- **Scope.** This is a combined local test run. Only the offline store had a paired main control. No per-group speed comparison, clean whole-main timing run, live provider retest or hosted rollout took place. Earlier dry-run overlap counts at `12dc2e7e` are historical. The initial Console run passed 1,332/1,335. After test-only repairs in `9fd070b1` and `84b0bca7`, all 22 tests in the three affected files passed together. No change to profile logic, translation policy or edit traversal.
- **Decision.** Local integration checks passed after test-only corrections. Review the isolated branch and run clean CI before merging.

### Remaining M4 work

| Order | Work and owner role | Decision that ends the step |
| --- | --- | --- |
| 1 | Framework maintainers · review the combined revision | Compare the isolated branch with the latest main and run clean CI before merging. Retain the existing writer, reader and edit traversal. Recheck the base and any intervening changes before merge. |
| 2 | Browser maintainers · establish fresh P11–P12 measurements | Repeat desktop and mobile EN/AR simple, KPI, chart and mixed pages, late insertion in Builder, longer editing sessions and offline restart. Record JS transfer, first usable widget, LCP, INP and CLS with device details. Separate lab interactions from field data. Record missing hardware or field coverage explicitly. |
| 3 | Browser maintainers · one chart-only experiment if the cost persists | Compare matched builds in both orders. Require a repeatable reduction in initial JS on non-chart pages with correct chart, mixed, late-inserted and offline behavior. Check first chart readiness against control variation. Keep the public entry URL and verify new chunks on all four hosts. Apply the [pause rule](#when-to-continue-or-pause) and keep the old path if inconclusive. |
| 4 | Distribution maintainers · P13 startup and packaging | Separate Node imports, SQLite, migrations, engine and first healthy response on fresh and persistent Docker volumes. Retest budgets, default and per-host outputs and Vercel HTTP libSQL. Record startup and reproducibility decisions independently of image size. |
| 5 | Release owner · review the [M4 exit criteria](#five-milestones) | List retained changes, reverted trials, gaps and rollback. Require evidence or an explicit deferral with its limits. Select a candidate for M5 only when the remaining risks are understood. |

**Backlog after the chart decision.** Console sign-in splitting, shared authoring modules, AI SDK and PostgREST alignment, Undici packaging, PDF variants and API contract loading are [ranked opportunities](../../evidence/m4-shared-bundles.md#ranked-opportunities-and-safeguards). None is required just to exhaust the list. Preserve DNS-pinned HTTP and the portable offline SDK. The [cleanup checklist](framework-cleanup-and-optimization.md) remains separate. No new experiment starts automatically.

## M3 decisions and sequence

### 1. Hosted publication review

**What changed for an editor.** Imagine editing the homepage of a six-page site and clicking Publish. The existing writer recompiles all six pages. The candidate checks whether it can safely reuse the other five. On this fixture it rebuilt one page, reduced insert attempts from seven to three and sent 34,409 bytes instead of 162,401. That 79% saving measures data sent to storage. Checking for reusable work also increased reads from 11 to 13.

**What the clock showed.** These are median preparation times for the same edit, with 40 comparisons per run. Activation is measured separately. Neither timer measures visitor page loads.

| Hosted run | Existing writer | Incremental writer | Change in preparation time | Time spent waiting on storage calls during activation, existing → incremental |
| --- | ---: | ---: | ---: | ---: |
| 1 | 227 ms | 265.5 ms | 17% slower | 30 → 51 ms |
| 2 | 340 ms | 217.5 ms | 36% faster | 86 → 43 ms |

Even activation, where the two writers read the same amounts of data and made the same number of reads, changed direction. We alternated which writer went first, but each writer kept its own database within a run. Switching to fresh databases for run 2 changed the comparison. We cannot tell how much of the difference came from the writer, the stores or the network. Only one of the 80 single-page comparisons had CPU readings for both writers.

**Decision.** [All 320 timed pairs](../../evidence/m3-hosted-publication.md) produced matching releases. Permissions, bindings, older readers and rollback passed. The only scenario that consistently improved both median and p95 was publishing without edits. The single-page target below was missed. Stop here and keep the candidate out of unrelated releases. Item 7 was verified separately.

**If the owner reopens this question**, use fresh equivalent data on two isolated stores. Run the existing writer on A and the candidate on B, then swap them. Compare both writers on A and both on B, keeping the same workload and timing rules. Check that CPU traces cover both sides before drawing CPU conclusions. Prefer disposable D1 for a D1 rollout. The account had no available D1 slot, so the completed tests used Cloudflare SQLite Durable Objects with synthetic layouts. Production performance remains unverified.

#### Earlier local results

The [paired sample file](../../evidence/m3-incremental.csv) contains two independent runs of 40 timed pairs per fixture and scenario. Across both fixtures all 640 measured pairs produced equal release hashes. The starter results below compare local preparation only. Activation and visitor requests were outside the timer.

| Six-page starter | Pooled median, baseline → candidate | Pooled p95 | Mean process CPU change, runs 1 and 2 |
| --- | ---: | ---: | ---: |
| Select one edited page | 41.79 → 27.52 ms | 79.80 → 54.61 ms | −28.3%, −23.1% |
| Select all, no edits | 45.36 → 27.42 ms | 75.14 → 44.68 ms | −35.2%, −45.8% |
| Select all, one edit | 45.76 → 30.36 ms | 71.54 → 61.29 ms | −39.7%, −31.7% |
| Edit all six | 46.92 → 45.63 ms | 77.08 → 71.01 ms | +18.5%, −5.9% |

A single edit saved five compiles and 79% of bytes sent. Reuse adds two reads and a receipt write. When all pages changed, pooled mean CPU rose 4.7% and the direction reversed between runs. Treat full rebuild performance as unresolved. The candidate also consolidated input validation, so this comparison measures both changes together.

#### Comparison criteria and outcome

The [original proposal](https://github.com/drmoyassine/frontbase-framework/blob/2841bf3e/docs/history/plans/framework-architecture-performance.md) required at least 10% lower single-edit median preparation and better p95 in both rounds, without repeated regressions above 10% in other scenarios. Round one missed both single-edit criteria. Incomplete CPU coverage also prevents a verdict on the CPU guardrail. Keep the 8 ms visitor reference separate.

### 2. Remove the publication import cycle independently

**Item 7 complete and pushed.** [Runtime](../../../packages/backend/src/api/site-publication-runtime.ts) still dispatches to [chunk resolution](../../../packages/backend/src/api/site-publication-chunk-runtime.ts). Both readers now import [one error class](../../../packages/backend/src/api/publication-request-error.ts). The original runtime export still works. The backend scan found zero cycles, down from one. A fresh-process test prevents chunk resolution from loading the dispatcher again.

[Verification and rollback](../../evidence/m3-publication-errors.md) cover legacy and chunked responses, error identity, review, activation, rollback and compatibility. The structural result is independent of the paused writer. Keep these commits separately reviewable. Serving performance remains an item 8 question.

### 3. Measure visitor serving before selecting a renderer

**Initial item 8 comparison.** [Uncached EN/AR comparison and samples](../../evidence/m3-serving.md) extend the [earlier dispatch control](../../evidence/worker-dispatch-control.md). Direct and initialized directory serving were close. The first Saved View lookup had to boot the CMS. Even after boot, the Saved View path consumed more CPU in all 34 matched direct comparisons, with a median difference of 10 ms. Synthetic layouts and SQLite storage limit generalization.

The hosted run ended at 176 correct pages in 177 measured attempts. Cloudflare returned 503/1102 on the Arabic Washington State first-fallback probe and recorded `exceededCpu`. Six completed requests changed entry state and one CPU trace was missing. Separate local checks covered 54 fresh workerd launches and 2,400 warm-process Node measurements. Cold hosted CPU and a reliable per-route p95 remain unknown. Keep 8 ms as a direction for improvement.

**Scoped read follow-up pushed and retained for review.** [Implementation and measurements](../../evidence/m3-view-reuse.md) compare `c09017b0` against `bd418622`. One fresh tenant-scoped lookup replaces datasource enumeration and a separate view lookup. Retain every permission, publication, schema, filter and projection check. Saved View reads avoided one state operation and two decryptions in these fixtures. Of 32 matched hosted pairs, 27 improved elapsed time and 16 improved CPU. Reused Arabic CPU rose by a median 2 ms. The scheduled baseline hit 503/1102 on an Arabic Advertising request that booted the CMS, stopping the run at 81 measured requests. The 40 successful candidate requests cannot qualify the change.

**Owner decision.** Retain the scoped read on the planning branch. Production adoption remains undecided. The existing permission and active-publication checks stay on the request path. No further tuning or rollout is authorized.

The [isolated renderer experiment](../../evidence/p1-architecture-audit.md#experiment-record-and-decision) improved average English CPU with 12 cards. Arabic remained uncertain and the three-card Arabic sample slowed. Keep the row, form and Liquid proposals isolated. Retain the existing renderer for the next verification. Do not start another tuning loop on inconclusive results.

### M3 exit review

[Criterion-by-criterion review and sample accounting](../../evidence/m3-exit-review.md). Publication integrity, old readers, refused activation and rollback passed on isolated SQLite storage. All 39 same-isolate direct and initialized EN/AR pairs matched on visible text and card counts. Only 38 had CPU on both sides. The two original dispatch and reuse stops remain in the record. The subsequent staging run recorded a third stop.

**Staging review on [fe03c875](https://github.com/drmoyassine/frontbase-framework/commit/fe03c875c4deec89180805e4e0be727c59ea244f), pushed to the planning branch.** [Results and trace accounting](../../evidence/m3-staging-checks.md) cover uncached synthetic EN/AR layouts and independent PostgreSQL checks. The temporary Worker and fixture namespace were retired. Production is unchanged.

1. **Tickets passed.** All 14 hosted tickets opened, all 42 negative checks passed and six private previews issued none. No submission.
2. **Restoration passed.** All 112 local PostgreSQL and 84 hosted baseline, revocation and replacement reads passed. Cloudflare stopped the first restored Washington State EN request with 503/1102. The [separate hosted run](../../evidence/m3-staging-checks.md#final-hosted-restoration) matched 6/6 edited controls and 28/28 restored pages with 60 valid tickets and no resource failure. Preserve both results.
3. **Startup measured.** Sixteen confirmed cold/next workerd pairs passed. Separate hosted first observations, later CMS boots and reused entries. Hosted process-cold CPU is unavailable. Matched Saved View samples saved wall time but used more median CPU. Keep item 8 for review only.

**M3 closed on 2026-12-19.** GitHub confirmed `2e566d46` before the isolated run. Keep the three earlier CPU stops in M5 reliability testing. The 8 ms p95 goal remains a design reference. No production or candidate promotion follows from this verification.

M5 owns the refreshed URL inventory, independent crawl, bilingual soak, cross-host qualification and rollback. The historical 2,532 URLs are a comparison point. Hosting changes, DNS and release remain separate decisions.

## M4 item 9

**Completed on the planning branch.** The [baseline](../../evidence/m4-builder-parity.md) at `8fb0e34f` found matching preview output but 14 missing offline control sets. The [follow-up](../../evidence/m4-shared-descriptor.md) restored panel, canvas performance and browser no-leak verification. All 44 stock types and 242 properties now use the same projection. Host definitions override a whole type. Remote custom controls still need a successful fetch. The 96 Console tests, 20 EN/AR Chrome visits and 1,200 paired HTML comparisons passed locally.

**Open performance questions.** The 100-node edit and preview p95 increased from 1.992 to 2.363 ms and from 2.754 to 2.888 ms. The fixture bypasses the registry and uses neither Input nor Avatar. The Arabic variables-ready marker also rose on desktop and mobile in a separate 32-visit bundle comparison. Each cell had only four visits. That event precedes some handlers. Neither test measures a user's full edit or establishes the cause. Preserve both observations.

**Signed-in Builder results · 2026-12-20.** [Chrome evidence and individual trials](../../evidence/m4-builder-interactions.md) cover the actual property control, iframe, layout move, undo, online save, reload and offline reconnect. All 24 online trials and 12 prepared reconnects passed. No repeated 100-node slowdown crossed the comparison threshold. The first 500-node Arabic edit was slower twice. Prepared sessions did not reproduce that difference. Ordinary Arabic pages defaulted to en/LTR in both builds. Localized record previews passed in both directions. The engine handled the page PUT in 23–38 ms across the eight paired 100-node visits. The corresponding Save interactions took 4.80–7.65 seconds. See the separate follow-up below.

**Startup and Save follow-up · 2026-12-20.** [36 edits and 12 saves](../../evidence/m4-builder-stages.md) covered 500-node layouts. The slower first Arabic edit did not repeat in both orders. Chrome showed repeated full-frame scans in both languages. Six browser database calls occupied 93.7–95.8% of Save time in the eight primary sessions. All four Form, Repeater and count drafts recovered. Both builds rejected the Saved View DataTable preview in both languages. Cleanup on a clone succeeded in diagnostics only. Both builds lost RTL on offline edits. Candidate remains under review.

**Mixed preview follow-up · 2026-12-20.** [Local repair and checks](../../evidence/m4-preview-recovery.md) at `8dbae72e` restored the table preview and kept the current locale through disconnect. The DataTable and count variants recovered in both languages. All four conflict and expired-session checks blocked writes. One server-only 422 in a conflict trial did not recur in two instrumented repeats. Monitor it separately. No change to performance conclusions or promotion status.

**Offline identity review · 2026-12-20.** [English and Arabic trials](../../evidence/m4-offline-identity.md) blocked queued writes after account and workspace changes and fresh viewer login. The original session accepted a write after the stored role changed in both languages. Old content stayed visible on the open canvas. All six blocked primary trials recovered exactly once after authorized reopening. Cross-project API checks passed separately. Cloud does not mount browser offline recovery.

**Offline authorization and Retry · 2026-12-20.** [Repair evidence](../../evidence/m4-offline-recovery-repair.md) supersedes the failure status above. The signed-session test covers stale roles and membership removal. All eight identity scenarios locked the editor and refused the wrong session. Each original authorized login then recovered one exact draft before reload. Ordinary sync, undo, conflict and expired-session checks passed in both languages. Cloud project isolation was tested at the API only.

**Cold unlock and identity transitions · 2026-12-20.** [Cold language and browser evidence](../../evidence/m4-cold-language-and-browsers.md) covers six cold reopen cases in Chrome, Edge and Firefox and four open-tab controls across Chrome and Firefox. Saved edits reached the original layout exactly once after verification. WebKit passed both online transitions and both cold reopen checks with an actual origin outage. The automated offline toggle caused a separate navigation and script loading failure. Check full browser restarts, physical touch and published pages before promotion. The hosted and physical-device checks are separate.

**Browser restart and physical touch · 2026-12-20.** [Restart, touch and published-page checks](../../evidence/m4-restarts-touch-and-published-pages.md) covers eight offline process restarts with exactly one authorized save each, four operator taps on Windows Chrome and 44 published visits across four browsers. The first working programmatic tab activation followed the variables event in all twelve timing probes. Arabic timing varied by viewport. Keep the current hydration path. The tests used isolated publications and synthetic data.

**Editing and storage · 2026-12-20.** [Editing and storage evidence](../../evidence/m4-editing-storage.md) compares each candidate independently to `8fcf44e8` across 20 local Chrome sessions. On 500 nodes the first edit through frame averaged 486 → 278 ms EN and 511 → 291 ms AR. Both Arabic pairs and one English pair cleared the control spread. A fresh index per pass removes repeated scans. Repeat edits had no clear gain. The separate storage trial reduced reads from three to two, but one Arabic Save took 115 ms longer and neither language cleared both Save thresholds. Discard the storage trial. Keep the recovery and write ordering intact. Review the index before further work. Each build has only two observations per language per comparison.

### Next comparison

Item 9 timing work is paused. Use this protocol for the [current integration and browser checks](#remaining-m4-work) before considering further edit or storage changes.

Keep the [paired protocol](../../evidence/m4-builder-interactions.md#how-to-repeat) for follow-up work. Separate cold workspace setup from an already prepared session. Preserve the same-build repeats and reverse order. Keep English, Arabic, desktop and touch results separate. Record every failure and stop for a decision if gains stall.

| Order and owner | Exercise | Evidence needed to decide |
| --- | --- | --- |
| 1 · Current access | Passed locally at `72a0e663`. Retain the [signed cookie and tenant checks](../../evidence/m4-offline-recovery-repair.md). | Repeat after any resolver or adapter change. Keep hosted adapter tests in qualification. |
| 2 · Builder and offline preview | [Restart, touch and published-page checks](../../evidence/m4-restarts-touch-and-published-pages.md) passed after the [cold unlock repair](../../evidence/m4-cold-language-and-browsers.md). Cloud offline editing stays disabled. | Retain zero unauthorized writes, one authorized recovery, exact bindings, both directions and conflict review. Repeat after any storage or identity change. |
| 2a · Language | Verified scoped cold language, ordinary untagged defaults and inert inquiry hints. | Preserve authored language and direction, separate previews by origin and path, and verify the full saved layout. No locale guessing from the URL. |
| 2b · Builder performance | [Editing and storage evidence](../../evidence/m4-editing-storage.md) records the index, pending writes, local storage and acknowledgement intervals. The timing budget is spent. | Review the index separately from Save. Preserve the two mixed-layout restart passes. If storage work resumes, isolate concurrent writes first and retain revision, identity, crash and quota safeguards. |
| 3 · Browser | [Restart, touch and published-page checks](../../evidence/m4-restarts-touch-and-published-pages.md) covers responsive media, live widgets, keyboard, pointer and touch. | Collect longer sessions on target hardware and separately qualify field INP and CLS. The Arabic readiness signal remains unresolved. Do not infer regression from a single build. |
| 4 · Review | Compare results with the agreed noise and user-impact bounds. | Keep, revert or pause for an explicit decision. A repeatable regression or unverified recovery blocks promotion. Do not start a hydration rewrite from the marker alone. |

### Item 10 and release qualification

**2026-12-20 · Original distribution baseline.** [Build and distribution baseline](../../evidence/m4-distribution.md) compares clean `8c605704` with `f9d41c22`. Build elapsed 183.16 → 128.94 s, partly from overlapping backend and Console. One observation per revision cannot establish a repeatable speedup. All 11 npm consumers passed runtime and strict type checks. The baseline Builder package exceeded its packed limit by 5,066 bytes and extracted limit by 27,407. Both limits remain in force.

1. **Resolved locally.** [Builder package repair](../../evidence/m4-builder-size.md) at `a3765baf` reduced Builder to 93,591 packed and 517,926 extracted bytes. Kept the generated fallback and declaration documentation. Rechecked 44 component types, 242 controls, both descriptor imports, all 11 size gates, browser exclusion and EN/AR offline restarts. No budget increase.
2. **Verified locally.** [FrontAgent SDK reuse](../../evidence/m4-frontagent-sdk.md) at `2d47f9ff` reduced two compilations to one. SDK and packaging time fell 21.67 → 11.38 s and 15.36 → 10.61 s in reverse order. All 14 SDK files, 88 Console files, the portable archive and offline manifests matched. Stale inputs rebuild and mismatched inference bytes fail. Full-build timings were noisy. Apply the [pause rule](#when-to-continue-or-pause) before more build optimizations.
3. **Measured locally.** [Docker layers and startup](../../evidence/m4-docker.md) compared `c674a411` and `291ab89c`. Candidate 1,246 MB unpacked, 376 MB compressed. Five changed digests account for 296 MB compressed. First healthy response medians were 5.56 → 6.64 s fresh and 2.35 → 2.79 s on restart. All 24 passed. The slower medians remain unexplained despite identical observed module bytes.
4. **Verified locally.** [Docker cache evidence](../../evidence/m4-docker-install-cache.md) shows both installs reused on a title edit, stale locks rejected and valid dependency changes reinstalled in both scopes. One paired rebuild through local loading took 604 → 214 s. All four images passed health, CLI and offline asset checks. No general CI speedup or startup conclusion.
5. **Docker runtime pruning · verified locally.** [Image comparison](../../evidence/m4-docker-runtime.md) against `9324602d` measured 1,246 → 874 MB unpacked and 376 → 264 MB compressed. Node and browser hashes, CLI, notices, setup and persistent restart passed. No startup speed claim.
6. **Target-aware compilation · verified locally.** [Host results](../../evidence/m4-host-builds.md) show compiler medians of 2.28 s for Docker, 7.09 s for Cloudflare, 17.94 s for Vercel and 20.78 s for Deno against 19.31 s for the full compiler. Retain explicit host selection for review. The full Docker run was slower. Three runs per compiler path leave timing variance and bundle reproducibility open. Default release and local regression checks passed. Hosted checks remain for M5.
7. **Dependency ownership and ONNX image · qualified locally.** [Inventory](../../evidence/m4-dependency-ownership.csv) covers 255 declarations including peers. The [audit](../../evidence/m4-dependency-ownership.md) found no ONNX in the four server bundles. Retain the private Console build dependency and shared browser assets. The [full image](../../evidence/m4-onnx-image.md) was smaller by 16.6% unpacked and 12.6% compressed. Real ranking, OCR and speech passed after a browser restart offline. Review pdfjs-dist and wllama individually in future. Keep optional native modules and cleanup phase 10 parked.
8. **Shared bundle profile · complete locally, experiments pending.** [Measurements and ranked backlog](../../evidence/m4-shared-bundles.md) show 391,445 gzip JS bytes per simple or KPI page and 1,251,561 at sign-in. Refresh the control after integration before trying on-demand charts. Treat Console and editor splits as optional follow-ups. Review AI SDK and PostgREST versions separately. Retain DNS-pinned HTTP, portable SDK and offline assets. Compare final sizes and actual loads before adopting any change.
9. **Startup optimization · queued.** Repeat unchanged controls on a quiet host. Separate imports, SQLite setup and migrations, engine setup and first healthy response. Compare fresh and persistent volumes. Check authorization and readiness before retaining changes. Apply the [pause rule](#when-to-continue-or-pause) to each workstream.
10. Exercise Vercel with HTTP libSQL and retain hosted deployment timings for isolated qualification. Longer browser sessions and field evidence remain separate. No M5 promotion.

**M4 distribution, P13.** Compare the selected code with a clean main control. Time frozen install, type checks, each package build, packaging, cold imports and startup separately. Record archive, installed, browser and container bytes. Inspect the staged Builder descriptor subpaths, verify clean downstream imports, generated client hashes, browser driver exclusion, standalone Console and service-worker paths. Record Docker, Cloudflare, Vercel and Deno results separately. Distinguish local delivery checks from hosted evidence. Reuse the [package policy](../../../scripts/quality/README.md) and send the evidence to [cleanup phase 10](framework-cleanup-and-optimization.md#phase-10--dependency-review). The prior workspace build is a correctness check only.

### Qualification checklist

**M5 qualification, P14.** Once a candidate is selected, the release owner records its commit, artifacts, included changes, supported hosts and rollback target. Assign an owner to each check. Use the [P0 method](#p0-measurement-contract) on isolated staging with HTML caching disabled, current data and approvals, verified quota headroom and recorded request rates.

1. Refresh the active URL set and explain additions, redirects and omissions relative to the historical 2,532. Check complete bodies, canonical URLs, language, indexability, metadata and translation freshness.
2. Exercise direct, first fallback and reused entry separately. Include the earlier CPU stops on Washington State AR first fallback, Advertising AR baseline fallback and Washington State EN direct after restoration. Keep each original failure and any replay separate. Collect invocation outcome and trace coverage alongside transport failures and HTTP status.
3. Run the full crawl and bilingual soak on the pinned candidate. Repeat supported host checks, access denial, mutations, compatibility, restoration and rollback. Reconcile the 104 existing ledger differences independently of the unchanged 334-operation comparison. Mark unavailable evidence explicitly.
4. For each supported host, attach a report with the revision, rollback artifact, dated inventory, sample counts and outcomes by route and language, missing telemetry, p50 and p95, security and compatibility results, and remaining blockers. Assign owners and rerun triggers for recurring checks.
5. Record a go, hold or rollback decision per supported host. CPU terminations, incomplete responses, functional mismatches or missing required evidence block qualification. Keep 8 ms p95 as a reference. A passing result alone does not authorize rollout or change the [release scope](../PUBLIC-RELEASE-STRATEGY.md).

## Five milestones

These group the existing P0–P14 work. The phase numbers remain stable for earlier evidence. Each milestone ends with a recorded decision, including a decision to keep the present design where the evidence does not justify more work.

| Milestone and status | Scope and deliverable | Exit criteria |
| --- | --- | --- |
| **M1 · Complete the audit** · closed | P0–P1. Dependency map, lifecycle owners, ranked risks, baseline and gaps. | P1 inventory, backlog and rollback tests documented. Compare representative direct, initialized and fallback paths with cold and warm states separated, or explicitly record which missing measurements the owner accepts deferring and what claims remain unavailable. Agree on the first bounded item or stop. |
| **M2 · Optimize foundations** · closed on the planning branch | P2–P6. Primitives, validation, component boundaries, data and translation. | For each selected boundary provide before/after evidence or a keep decision. Pass scope, mutation, stale-input, ownership, query-count and current-approval checks. Verify translated and source edits, revocation, RTL and separate-store behavior. Record rejected changes and unresolved blockers. |
| **M3 · Complete the serving architecture** · closed on the planning branch, item 6 held, item 7 complete, item 8 retained for review | P7–P10. Compilation, publication, server rendering and host entry. | Account for each remaining per-request operation. Measure build, publication, startup and serving costs separately. Prove artifact integrity, old-reader strategy, failed activation rollback, live slots, real ticket issuance in staging and direct/initialized parity. Record candidate disposition by cohort and host, including any unsupported paths. |
| **M4 · Optimize user experience** · item 9 timing paused, item 10 integration and distribution active | P11–P13. Browser, Builder, packaging and deployment. | Compare transfer, hydration, LCP, INP and CLS separately from CPU on desktop/mobile EN/AR. Verify large edits, save, undo, preview and offline behavior. Record install, build, package size and startup deltas with clean import and browser exclusion checks. Resolve each regression or retain the prior path. |
| **M5 · Qualify and enforce** · item 10 qualification queued | P14. Repeatable reports, regression checks and release decision. | Pin a release candidate and current URL inventory. Reproduce uncached bilingual crawl and soak on isolated staging with live-shaped access, edits and current approvals. Account for all failures and missing traces. Require correct complete responses, zero CPU terminations or functional mismatches, security and compatibility checks, rollback proof and a named owner for each recurring check. Record scope and release decision separately. |

[Prioritized refactoring backlog](../../evidence/p1-architecture-audit.md#prioritized-refactoring-backlog) · [M3 decisions and sequence](#m3-decisions-and-sequence). Cleanup A/B.3 remains complete. [Cleanup phases 9–12](framework-cleanup-and-optimization.md#how-the-plans-fit-together) remain parked for implementation. Keep C–G, existing-user cross-tenant membership and secondary publication routing on hold.

## When to continue or pause

**8 ms p95 per route and language is an engineering reference.** A result above it may justify keeping a gain. A result below it cannot excuse lost functionality. This decision supersedes older roadmap wording that made 8 ms a pass condition. Preserve the original observations and decisions in dated reports.

1. **Before a change**, record one hypothesis, the smallest reversible change, cohort and control, primary metric, smallest useful effect, expected noise, guardrails and a finite test budget. For architectural work, define a structural outcome such as removal of a dependency cycle, and check for runtime regressions.
2. **Continue** while comparable, reproducible results show meaningful progress on the declared metric with no material regression elsewhere. Report means, tails, failures and sample sizes separately. A gain in one language cannot hide deterioration in another. Reaching 8 ms does not itself require stopping.
3. **Pause and decide** when gains flatten, the available evidence cannot distinguish a gain from noise, a cohort deteriorates, or the agreed test budget ends without a clear result. Stop on correctness, isolation, freshness, incomplete-body or resource failures. Preserve the control and record the uncertainty. No automatic sequence of new experiments.
4. **At the pause**, present the last defensible baseline, candidate delta, risk, cost and remaining opportunity. Decide with the owner whether to retain the improvement, revert, authorize one bounded investigation, move to another layer or stop. Qualification for a particular host still depends on actual limits and reliability. Record no-change decisions as valid outcomes.

For every handoff update the current milestone, completed evidence, unresolved risks, next decision and owner in this roadmap and the [project records](../MILESTONES.md). Keep proposals separate from accepted engineering decisions.

**Move every computation that can safely happen before the request to the earliest point where its inputs are known.** Require a reason for each operation left on the request path. For each proposed move, name the inputs, trust boundary, artifact owner and version, invalidation event, fallback and equivalence test. Count work added to builds, edits and publication. Never trade correctness or freshness for a lower CPU number.

- At build time, generate invariant tables and isolate optional features. At authoring and compilation, validate layouts and lower known expressions, dependency lists, static structure, form schemas and translation identities to typed instructions.
- At publication, prepare route indexes, static fragments, escaped slots and per-template execution plans. Bind them to the exact layout, configuration and compatible renderer. Preserve the existing renderer for older or incompatible artifacts. Check artifact integrity at its trust boundary.
- At data or translation updates, maintain indexes and approved heads when the writer can guarantee correctness. External writes can bypass the application. Verify current membership, permissions, source fingerprints and revisions before using derived state.
- Per request, resolve tenant, audience, URL, search, pagination, live records and current translations. Evaluate dynamic visibility and issue form tickets under current authority. Share repeatable reads within the correct request and scope. Preserve live edits without republication, private previews, no-store responses and fail-closed behavior. Never freeze live values in a public layout or reuse authorization decisions across users.

## Execution order and exit evidence

Diagnose from the failing route down to its dependencies. Refactor from measured primitives up through the compiler and runtime. Run a representative end-to-end comparison after every change. A phase can end with a documented decision to keep the current implementation.

| Phase | Work | Required result | Evidence and next check |
| --- | --- | --- | --- |
| P0 baseline | Performance observability and baselines | Establish repeatable controls and disclose coverage gaps. | M1 closed. [Dispatch](../../evidence/m3-serving.md) and [startup observations](../../evidence/m3-staging-checks.md) cover the deferred comparison. True hosted process-cold CPU remains unknown. M5 owns independent qualification. |
| P1 reviewed | Architecture and engineering quality audit | Map dependencies, owners, repeated work, change boundaries and failure modes. Rank by evidence, impact and regression risk. | Complete. [Six packages and ten ranked items](../../evidence/p1-architecture-audit.md#prioritized-refactoring-backlog). Items 1–8 have dispositions. Item 9 timing is paused and item 10 spans M4–M5. |
| P2 | Core primitives | Benchmark normalization, hashing, escaping, cloning, parsing and lookup helpers on observed input sizes. Prove identity and escaping parity. | Selected scope closed. [Nested values](../../evidence/m2-row-ownership.md) now stay isolated. Preserve defensive copies. Reopen hashing, key allocation or escaping only with an observed workload and equivalence tests. |
| P3 | Schemas and representations | Separate ingress checks from trusted internal operations. Measure allocation and serialization. Reject invalid, stale and cross-tenant inputs. | Selected scope closed. [Directory schema isolation](../../evidence/m2-directory-boundaries.md) and [query boundaries](../../evidence/m2-query-boundaries.md) retain validation. Keep display-validation reuse experimental and never bypass ingress checks. |
| P4 | Component engine | Index dependencies for visibility, variants, expressions and bindings. Verify hidden content, client variants and nested repeaters. | Selected scope closed. Directory validation no longer loads starter or Repeater factories. Keep the [existing runtime](../../evidence/p1-architecture-audit.md#experiment-record-and-decision). Recheck divergent records, hidden blocks and versions before any new policy reuse. |
| P5 | Data and queries | Compare scoped projections, route lookup, query fan-out, batches and request reuse. Verify Saved Views, filters, sort, pagination, relationships and deleted records. | Selected scope closed. Query parity, nested row ownership and binding/REST fixtures passed. [Request reuse](../../evidence/m3-view-reuse.md) remains held. M5 must use the selected implementation and representative connected providers. |
| P6 | Localization and copy | Compare approved-head lookups, identity reuse and source projection. Prove per-field freshness, fallback, RTL, SEO, edits and revocation. | Keep the [current reader](../../evidence/m2-localized-reads.md). English skips translation SQL. Co-located reads can join. Separate stores add one scoped Arabic batch per tested operation. [Staging](../../evidence/m3-staging-checks.md) verified approval withdrawal, replacement and restoration. Repeat on the candidate. |
| P7 | Compiler | Emit deterministic, typed execution instructions. Compare legacy and compiled paths and record compilation cost. | Keep [separate projections](../../evidence/m3-projections.md) and compatible fallback. Reconsider new row or shell artifacts only with isolated compilation and publication costs and evidence for each affected cohort. |
| P8 | Publication | Measure prepare, validate, store and activate separately. Prove version integrity, invalidation, old-layout fallback and atomic rollback. | [Writer held](../../evidence/m3-hosted-publication.md). Permissions, invalidation, older readers and rollback passed on test storage. The [error dependency cycle](../../evidence/m3-publication-errors.md) is resolved independently. Recheck selected code against the previous writer. |
| P9 | SSR and HTML | Measure tree passes, dynamic slots, form work, allocations and bytes. Compare escaped HTML, hydration, metadata and interaction behavior. | Keep the current renderer. [Ticket and preview checks](../../evidence/m3-staging-checks.md) and [local browser comparisons](../../evidence/m4-shared-descriptor.md) passed on equivalent fixtures. M5 owns fresh public content, metadata and complete response checks. |
| P10 | Worker and runtime | Profile dispatch, startup, bindings, middleware and response assembly. Compare hosted CPU against the baseline and verify correctness and host reliability. Check Node/Docker and Vercel for regressions. | Keep both entry paths. The [exit review](#m3-exit-review) records successful restoration and three separate CPU stops. No hosted reliability claim. M5 owns cold-state accounting and host-specific qualification. |
| P11 | Published browser experience | Measure transfer, hydration, LCP, INP and CLS separately from Worker CPU. Compare desktop/mobile and translated pages. | [Restart and touch checks](../../evidence/m4-restarts-touch-and-published-pages.md) and [foreground loads](../../evidence/m4-shared-bundles.md) are local. Refresh the baseline on the combined build, check chart delivery, then resolve hardware, longer-session and field evidence. |
| P12 | Builder and console | Measure startup, large layout interactions, editing, save and preview. Verify undo, permissions and offline recovery. | [Restart and touch](../../evidence/m4-restarts-touch-and-published-pages.md) passed locally. [Editing trials](../../evidence/m4-editing-storage.md) paused for review. Storage trial discarded. Recheck [combined offline behavior](#integration-check) and longer sessions before promotion. |
| P13 | Build and distribution | Compare clean installs, checks, builds, archives, entry assets and startup. Preserve the existing package policy and host boundaries. | [Builder package repair](../../evidence/m4-builder-size.md) passed all 11 size checks after the [baseline](../../evidence/m4-distribution.md). [SDK reuse](../../evidence/m4-frontagent-sdk.md) passed paired local builds and offline checks. [Docker baseline](../../evidence/m4-docker.md) measured. [Install reuse](../../evidence/m4-docker-install-cache.md) verified locally. [Node runtime pruning](../../evidence/m4-docker-runtime.md) passed locally. [Host selection](../../evidence/m4-host-builds.md) verified locally. [Dependency ownership](../../evidence/m4-dependency-ownership.md) measured. [Full ONNX image](../../evidence/m4-onnx-image.md) qualified locally. [Shared bundles](../../evidence/m4-shared-bundles.md) profiled locally. [Combined archive and Docker checks](#integration-check) recorded. Refresh the paired baseline before drawing speed conclusions. Startup attribution, Vercel runtime, reproducibility and hosted qualification remain open. |
| P14 | Continuous verification | Establish repeatable benchmarks, noise limits, alert ownership and reproducible reports. Keep all regression and security gates. | Queued under M5 item 10. Preserve existing verification. Pin the selected candidate, refresh inventory, reproduce the CPU failures or account for non-recurrence, and complete the [qualification record](#qualification-checklist). |

[Historical evidence through #79](../../evidence/serving-performance-p0-p1.md#reconciled-evidence-through-8c605704) · [Worker dispatch control](../../evidence/worker-dispatch-control.md). Partial means existing work contributes evidence while the exit criteria remain open.

## P0 measurement contract

Use [the live publication requirements](../../deployment/workers-free-publication.md). Track the [actual host limits](https://developers.cloudflare.com/workers/platform/limits/) separately from the 8 ms p95 reference. Follow the [continue or pause policy](#when-to-continue-or-pause). CPU terminations, truncated responses and functional mismatches block qualification. Short smoke runs cannot establish reliability.

- Pin code, Worker version, artifact hash, dataset revision, configuration, route, locale, execution mode, request mix, region if available, concurrency and sample count. Use anonymized data and exclude secrets, personal information and raw provider payloads.
- Start with English and Arabic Institution and Program pages. Keep Washington State and Dominican separate. Include a minimal static control, directory, search, pagination, forms, articles and a large representative page. Exercise fresh edits with an unchanged layout version.
- Pair the same requests across control and candidate, alternate their order, warm up separately and repeat independent runs. Predeclare sample counts, use at least 100 measured warm requests per primary route and locale for a p95 comparison, and disclose telemetry coverage. Report p50, p95, max and over-budget counts. Treat p99 as exploratory for small samples. Identify real cold isolates separately from cache misses and first observations. Mark unavailable data unknown.
- Keep HTTP status, body completeness, semantic parity and invocation outcome for **all** attempts. Count failures and missing traces separately. Do not discard terminated invocations or mix sampled success percentiles with complete traffic. Record CPU, wall time, TTFB, subrequests and response bytes separately. Use local profiles for attribution and Cloudflare invocation data for acceptance. Never add stage percentiles or subtract unrelated medians to infer a function's cost.
- Confirm finalists on isolated production-sized staging with the bilingual soak and complete current crawl inventory. Record route count and changes from the historical 2,532-URL crawl. Preserve canonical URL, robots, language, no-store, fresh data and editing. Hold promotion while coverage or reliability is incomplete.

Provisional per-request planning allowances in milliseconds are 0.4 entry and routing, 0.6 publication, 1.5 data processing, 1.5 localization and copy, 0.5 conditions and permissions, 2.5 SSR, 0.5 response assembly and 0.5 reserve. The total is 8.0. These are profiling hypotheses only. They are neither acceptance thresholds nor an invitation to add stage percentiles.

## P1 review method

For every layer, review single responsibility, dependency direction, interface size, substitutability, cohesion, coupling and ownership of shared rules. Distinguish duplicated source from duplicated computation. Check DRY, simplicity and speculative abstractions against real callers. Audit complexity, repeated scans, data layout, allocations, lazy loading, deterministic output, testability, error handling and trust boundaries. Prefer small measured changes. No abstract pattern or file-length threshold alone justifies a rewrite.

Record each finding with a source location, trigger, frequency, candidate lifecycle, evidence strength, counterexample, expected benefit, acceptance test and rollback. Preserve active FrontAgent work, existing UI, public contracts, archived fixtures, auth, isolation, SSRF and no-leak controls. Do not remove features as cleanup.

## Session handoff

Read [AGENTS.md](../../../AGENTS.md), project records and the latest evidence before editing. Check status and current main, claim the precise slice and use an isolated worktree. Treat other sessions' unpublished results as provisional. Never reuse their running Worker, routing split, databases or test processes. Start from a fresh baseline when source or fixture changes.

For each authorized experiment, freeze a control, change one variable, run the affected correctness and mutation tests, then compare the subsystem and complete request. Run workspace checks and builds for code changes. Retain a reversible commit only with supporting evidence. Record negative results. Update this page, the audit, milestones and evidence with the tested SHA, timings, errors, unverified checks, rollback and next task. Merge, release, provider changes and production rollout remain separate decisions.
