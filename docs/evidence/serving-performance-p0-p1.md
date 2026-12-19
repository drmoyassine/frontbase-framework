# Uncached page serving · P0 and P1

2026-12-18 · [Programme and acceptance criteria](../history/plans/framework-architecture-performance.md) · [Project audit](../history/PUBLIC-RELEASE-AUDIT.md) · [Existing live-data contract](../deployment/workers-free-publication.md)

**Open.** Start with the [local Worker control](worker-dispatch-control.md) and reconciled database evidence. The first local baseline targets GitHub main `01dabbf4f1a30055a7f48779a02a8601489b0df9`. The planning branch started at `2324c198`. The two revisions have identical edge-core, translation and backend live-layout source. The Worker entry has since changed. Recheck these references before comparing a later build.

## Reconciled evidence through 8c605704

The original measurements below remain pinned to their own revisions. [PR #77](https://github.com/drmoyassine/frontbase-framework/pull/77) introduced record localization. [PR #78](https://github.com/drmoyassine/frontbase-framework/pull/78) added the separate-store reader and [PR #79](https://github.com/drmoyassine/frontbase-framework/pull/79) materialized requested slots and approvals. See the [migration and proof boundaries](../plans/frontbase-record-localization-migration-20261218.md#separate-postgresql-translation-store). Preserve the user-selected storage topology. A joined query remains a candidate for co-located stores only. Study-in-USA uses separate PostgreSQL databases.

For the verified source operations, EN performs one scoped read. AR adds one sparse translation batch for a detail or list operation. Whole pages can contain multiple operations. Preserve tenant and project scope, field policies, history and revocation. A source edit can mark an approved value stale while keeping it visible. Shared fields still follow the live source. Never bake current values into the layout.

### What improved

The first isolated comparison had 800 successful responses, 488 CPU traces and 91 complete pairs. The PostgreSQL 17 replay exposed a regression in the small eight-ID case. The subsequent SQL comparison paired 100 requests per route and language, with one warm-up pair per group. The test client obtained fresh local database results and supplied them to the same isolated hosted Worker. Washington State used 215 requested IDs and Dominican 133, with eight approvals per fixture. All 800 measured responses were 200, no-store and byte-identical within pairs. Of 603 available CPU traces, 205 pairs were complete.

| Institution | Arabic SQL p95 before → after (ms) | EN Worker p95 (ms) | AR Worker p95 (ms) |
| --- | ---: | ---: | ---: |
| Washington State | 19.70 → 4.55 | 27 → 21 | 33 → 23 |
| Dominican | 13.24 → 3.70 | 12 → 14 | 20 → 19 |

The paired SQL improvement was significant (permutation p < .001). Whole-page CPU differences were inconclusive. Worker percentiles summarize available traces. That experiment excluded direct hosted database transport.

### Prior production observation

The later translation database rollout applied the reviewed SQL block only because the installed function differed elsewhere. The earlier isolated-only receipt describes the PR checks. Post-change comparison preserved 891 approvals, 920 revisions, 912 history entries and 564 projected fields across 185 records. Eight EN/AR URLs and the sitemap passed the separate smoke check. This reconciliation made no provider changes.

Paced production observations used Worker `c8ed22c3-0e71-4be9-b234-667c0498db62`, publication `1dc107103bbb6c889bec7ad2a6c7228c637892d335ad313fe41d6e47a6780e23`, KWI and no HTML caching. Groups ran sequentially. Stop after three errors, then a separate cooled-down Dominican AR probe. Values below are nearest-rank CPU ms for successes only. Each fraction counts successes over attempts. Every failure was `exceededCpu`.

| Route | Before n and p50 / p95 / max | After n and p50 / p95 / max |
| --- | --- | --- |
| Washington State EN | 20/20 · 36 / 57 / 86 | 20/20 · 35 / 52 / 52 |
| Washington State AR | 20/20 · 49 / 79 / 102 | 20/20 · 45 / 59 / 61 |
| Dominican EN | 20/20 · 22 / 32 / 36 | 17/20 · 23 / 45 / 45 |
| Dominican AR | 2/20 · 37 and 44 only | 0/1 · unavailable |

All 57 successes after the change were over 8 ms. Three of four failures occurred on English pages. These small, ordered samples cannot establish causality or a valid Dominican AR comparison. Translation-only changes cannot address every failure. Post-change client-to-API round trips over 20 warm calls each were 254/351 and 227/353 ms p50/p95 respectively, with 58/215 and 57/133 approvals. This includes transport. Production SQL-only latency and pre-change API latency are unknown.

Provenance for these historical aggregates is the operator's private `local-live-evidence.csv`, `local-live-results.json`, `local-live-sensitivity.json`, `opt-cpu-comparison.csv` and `opt-api-timings.csv`. Do not commit provider payloads. Reproduce with isolated data before attributing cost. [Dispatch control and reproduction](worker-dispatch-control.md) covers a different, smaller fixture.

## Prior measurements to preserve

Read-only review of the unmerged `codex/study-usa-503-follow-up` audit and decision entries dated December 16–17, based on `2324c198`. These numbers belong to different builds and scopes. This record preserves their provenance without moving the other session's code, data, live versions or credentials. Its working changes are separate from the Git main baseline. Obtain the exact candidate digest, fixture and raw traces before treating any comparison as reproducible.

| Prior experiment | Observation | Implication |
| --- | --- | --- |
| December 16 crawl | The active revision returned 157 resource-limit 503s in 2,532 URLs. A pinned candidate passed 84 smoke requests and later returned 240 resource-limit errors in the crawl. | Always check the long tail, body completeness and the repeated bilingual soak. |
| Diagnostic checkpoints | Cumulative CPU p50 in ms reached 1.00 after publication load, 5.56 after reader and route, 6.68 after preparation, 15.47 after copy and localization and 25.04 for the full document. | Pre-render work alone warrants profiling. These are separate aggregate observations. They do not assign a CPU cost to individual functions or identify the failing invocation. |
| Fragment baseline and two shell experiments | Each ran 96 pinned requests with zero 1102s. Program EN/AR p95 went from 28.09/73.41 to 18.19/41.56 ms on the follow-up. Institution EN/AR went from 72.25/42.14 to 51.44/75.21 ms. Both experiments were reverted. | Do not repeat the combined shell change. Investigate each mechanism on both languages. |
| December 17 Arabic institution traces | Washington State p50/p95 25/43 ms, Dominican 23/48 ms. A repeat produced 27 errors 1102 in 60 attempts. Sampled terminations showed exceededCpu at 9–10 ms. Phone options, time-zone validation, projected conditions and compiled form copy failed screening or confirmation. | Retain these pages as separate stress cases. No reliable single-function attribution. A 48/48 marker run did not capture the failure. |
| Hosted compatibility path | The intended SQL route was unavailable (PGRST106). Fetching existing approval history for a column-oriented projection matched content and SEO in 100 pairs, but repeat p95 rose from 48 to 78 ms and 31 to 88 ms respectively. | This fallback did not test the direct database join. Avoid using it as the candidate. |
| Separate institution SQL read on local workerd | Across 1,296 measured requests, Washington State control/SQL mean process CPU was 4.18/5.32 ms and Dominican 5.05/5.05 ms. | A specialized translation read alone had no consistent advantage. |
| Joined source and approved heads on local workerd | Across a separate 1,296 requests, split/joined process CPU means were 7.49/4.34 ms and 6.94/4.56 ms. Response p95 was 19.73/18.74 ms and 18.01/17.47 ms. The scoped fixture preserved output and revision history. | About 42% and 34% lower local process CPU within that trial. This hypothesis applies to co-located stores. Hosted invocation p95, other providers and generality remain open. |

Keep the source view, live record membership, column restrictions, approval history, project scope and **per-field** approval and freshness rules. Compare against records with no approved translation, edited source, revoked approval, deleted records, duplicate slugs and unrelated tenants. Verify all fallback and denial cases against the current writer. The direct join needs a co-located, isolated test dataset. Use synthetic fixtures. Do not export private history, create a tunnel or change the live schema.

The same review reported mobile LCP around 6–8 s and desktop around 1.4 s with large lazy-loaded cover images. Address this in P11 independently of server CPU.

## P0 local control

Three independent Node 22.23.5 processes on Windows x64, Intel Core i7-1165G7. Same pinned local build, one request at a time. Ten warm-ups per route and mode per process, then ten rounds of ten requests per case with case order reversed on alternate rounds. All 3,000 measured calls passed assertions, including 1,500 full bodies. The native forms, inquiry and live layout fixture suites passed after each timed block. The negative cases in the original suite intentionally report two read failures.

- **Surface** uses `resolveLiveLayoutSurface` through the normal active pointer, reader, routing, projection, shared copy, localization and language links, stopping before final presentation and HTML. **HTML** calls `renderLiveLayoutPublication` and consumes the body. Each call constructs a fresh request. The surface checks version, locale and nonempty layout. HTML also checks status, no-store, version, language markup and expected text.
- The fixture uses a local SQLite file, small templates and a simulated translation transport that returns no approved heads for these reads. Arabic exercises fallback and localized chrome. These are synthetic routes without the production record volume, remote SQL, translated text, form complexity or Worker middleware. The guide is a control with live-layout overhead. Warm artifact reuse is permitted. There is no response cache.
- Each cell contains runs 1 / 2 / 3 in milliseconds. CPU is total process user plus system time over equal batches divided by requests, including test checks and GC. Windows CPU samples are coarse. Wall p50 and p95 use nearest ranks 50 and 95 of 100 per process before assertions. They include waits. This is a local comparison, **not Cloudflare invocation CPU**. A full path and surface are separate requests, so their difference cannot isolate the renderer.

| Fixture | Path | CPU mean per call | Wall p50 | Wall p95 |
| --- | --- | --- | --- | --- |
| `/guide/` | surface | 4.69 / 4.69 / 4.70 | 4.61 / 4.15 / 4.32 | 9.03 / 6.73 / 5.40 |
| `/guide/` | html | 6.44 / 7.82 / 5.94 | 6.06 / 5.85 / 5.92 | 13.81 / 8.80 / 7.67 |
| `/first/` | surface | 6.52 / 7.48 / 7.17 | 8.17 / 7.90 / 7.73 | 14.53 / 10.49 / 11.46 |
| `/first/` | html | 10.01 / 8.45 / 9.54 | 9.28 / 9.02 / 8.90 | 18.38 / 12.22 / 10.82 |
| `/ar/first/` | surface | 9.66 / 10.77 / 9.85 | 10.45 / 10.24 / 9.74 | 25.75 / 14.86 / 12.81 |
| `/ar/first/` | html | 12.52 / 12.51 / 12.79 | 12.16 / 11.51 / 11.50 | 26.22 / 19.49 / 16.26 |
| `/program/` | surface | 7.98 / 7.78 / 7.50 | 8.66 / 8.02 / 7.82 | 18.94 / 11.12 / 9.43 |
| `/program/` | html | 10.15 / 11.58 / 9.38 | 10.73 / 9.83 / 9.28 | 24.90 / 14.59 / 13.37 |
| `/ar/program/` | surface | 10.29 / 12.19 / 10.33 | 11.38 / 10.43 / 10.31 | 27.52 / 15.95 / 13.72 |
| `/ar/program/` | html | 15.96 / 13.45 / 14.52 | 13.49 / 12.40 / 11.96 | 42.76 / 17.03 / 16.01 |

In every run, both Arabic detail surfaces cost more process CPU than their English counterparts before final HTML. For example, median run means for Program were 7.78 ms EN and 10.33 ms AR at the surface, and 10.15 ms EN and 14.52 ms AR for HTML. The Arabic Program wall p95 ranged from 16.01 to 42.76 ms. Control for host load, compare paired runs and investigate source reads and localization before changing HTML rendering again.

**Excluded observations.** The first exploratory probe ran before the fixture installed the bilingual adapter and returned `live_page_unavailable`. Moving the insertion point to the existing bilingual setup resolved that test issue. A Node 26.7.0 series then exited with Windows status `0xC0000005` after printing the second timing block and before completing the suite. Its cause is unknown. All Node 26 timings were discarded. Keep the crash as a separate reproduction task before including that runtime in comparisons.

### Independent profile and call census

A separate Node 22.23.5 V8 sampling run used 40 warm-ups and 400 HTML responses split evenly across the four detail cases. Of 3,118 samples, 1,413 (45.3%) were attributed to native libSQL row iteration (`Rows::js_next`), 136 to column metadata, 59 to Zod parsing, 57 to Request construction, 51 to directory query execution, 49 to the serving function, 32 to garbage collection and 24 to the live configuration function. These are selected leaf samples, not inclusive function times. Samples in native code can include blocking work. This local SQLite profile cannot rank bottlenecks on a remote PostgreSQL Worker. A provider-matched, anonymized control is needed.

In a third measurement mode, V8 precise coverage counted synchronous calls over one warmed HTML request per route. The table shows recursive visits, including primitive values, separately from component renders. Async resumptions can inflate counters, so async counts are excluded.

| Path | Template policy presentation / read / resolve | Live configuration | Rendered components | Feature visits |
| --- | --- | --- | --- | --- |
| Guide EN | 2 / 2 / 2 | 1 | 1 | 14 |
| Institution EN | 2 / 2 / 2 | 1 | 2 | 34 |
| Institution AR | 2 / 2 / 2 | 1 | 2 | 42 |
| Program EN | 2 / 2 / 2 | 1 | 5 | 73 |
| Program AR | 2 / 2 / 2 | 1 | 5 | 81 |

Two policy evaluations are confirmed. This fixture does not prove two expensive schema parses. [Policy reads](../../packages/edge-core/src/template-policy.ts) use a default when the layout omits policy. The two evaluations may need different records. Test a real policy with matching and divergent records before changing the code. These small fixtures also never called `publicConditionContext`. They cannot adjudicate the previous condition-projection experiment.

## P1 first architecture review

The source paths and line numbers below refer to main `01dabbf4`. Priority reflects potential leverage and evidence, not an assertion of measured savings. Each change should be reversible independently by selecting the old plan reader or reverting its isolated commit. Do not introduce a second serving stack.

| Order and owner | Confirmed mechanism | Candidate and required counter-test |
| --- | --- | --- |
| 1 · Worker dispatch | [Worker entry](../../examples/cf-full/src/worker.ts) lines 1025, 1040–1059 and 1214–1236. An eligible request may use direct serving before the full engine exists. An initialized engine follows a different route. The runner and completed direct options already have reuse. | Measure the same URLs in a new isolate, a warm direct isolate and after a route initializes the full engine. Verify the actual path with test-only markers. Separate application bootstrap from rendering. Compare tenant, auth, headers, content and API fallback. This is a stratification hypothesis, not a demonstrated cause. |
| 2 · Access and translation | [Reader](../../packages/backend/src/api/live-layout-reader.ts) lines 45–93 builds a scoped registry and tries eligible detail queries. Per-request promises already deduplicate matching keys. [Translation](../../packages/backend/src/api/live-translation.ts) lines 25–117 reuses published identities, groups live fields and batches approved heads. | Measure route fan-out, returned bytes, projection and freshness work before adding more caches. Compare the parallel joined read only when its fixture is available. Keep ambiguous-route refusal, current Saved View and credential rotation. Test cross-role duplicate slugs and external edits without republishing. |
| 3 · Policy and presentation | [Page resolver](../../packages/backend/src/api/live-layout-runtime.ts) around 186 and [serving](../../packages/backend/src/api/live-layout-serving.ts) around 192–211 call the [same policy function](../../packages/backend/src/api/template-policy-runtime.ts) at different stages. The first call can project a Card row. The second can see localized or edited data. | Trace the two input sets and outputs. Separate immutable policy parsing from runtime evaluation. Share validated rules by artifact when possible. Skip an evaluation only if all semantic inputs match. Verify visible text, canonical, robots, social metadata, form record and translated overrides. |
| 4 · Configuration and ownership | [Directory compiler](../../packages/compiler/src/queries/directory.ts) lines 48–86 serializes the configuration before checking its bounded cache. [Publication](../../packages/backend/src/api/live-layout-publication.ts) lines 108–178 and 206–266 already validates and stores plans, reads the live pointer and caches verified artifacts per runner. | Measure serialization bytes and calls on large and small configurations. Test reuse by immutable identity only for validated, frozen inputs. Never memoize mutable previews, credentials or query results across users. Include old revisions, changed mappings and cache misses. |
| 5 · Layout features | [PageRenderer](../../packages/edge-core/src/ssr/PageRenderer.ts) lines 292–345 searches for features before rendering. [Conditions](../../packages/edge-core/src/conditions.ts) around 129 scans serialized content for public context paths when needed. [Published plans](../../packages/edge-core/src/ssr/publication-plan.ts) already index nodes, forms, lists and Liquid. | Count actual visits on simple versus dense layouts. Preserve the prior failed condition experiment. Do not retry it without new attribution. Prove identical context allowlists, hidden states, dynamic branches and escaping. Never expose raw records to clients. |
| 6 · Orchestration and forms | [Serving](../../packages/backend/src/api/live-layout-serving.ts) owns route handling, copy, language, metadata, list responses, preview and form choices. [Page settings](../../packages/backend/src/api/live-page-settings.ts) already batches keys. Form reads have request-local reuse. | Characterize branches first. Specify a narrow interface for live form choices, dependent filters and token issuance with explicit inputs. Keep issued tickets per request and absent on private previews. Measure the split for added allocation or repeated work before retaining it. |

**Engineering judgement.** Centralize the policy for validity and ownership. Keep dispatch, scoped data reads, presentation and response assembly testable separately. A repeated function call can have distinct inputs. A large file alone does not prove an SRP violation. Avoid adding abstractions or accepting stale state for a benchmark. Verify consistency across the direct and full engine paths before consolidating them.

## Next actions

- [x] Capture independent main-revision controls, compare surface and HTML, collect a local profile and audit current reuse.
- [x] Preserve the parallel session's December 16–17 negative and positive results without changing its files or traffic.
- [x] Compare warm direct and initialized Worker paths with approved Arabic titles and byte-identical bodies on a minimal local publication. [Results and reproduction](worker-dispatch-control.md).
- [x] [Profile production-sized published layouts](worker-layout-profile.md) with default policies, fixture inputs, real SSR and isolated EN/AR Worker CPU traces.
- [ ] **Next P0 task** — build a synthetic, production-shaped pair for each institution and program in EN and AR. Include approved translations and misses, a real template policy, forms, menus and visibility rules. Add a provider-shaped test double for deterministic read counts before live testing. On an isolated host, compare the same artifact on direct and initialized routes, then exercise the first Saved View fallback that triggers engine boot. Separate cold and warm cohorts. Keep HTML caching disabled. Record fixture size, bytes, query and row counts, isolate state, and missing telemetry.
- [x] [Compare compiled traversal and cloning on the same 12 cards](repeater-row-instructions.md). Candidate held after 13 CPU terminations.
- [x] [Compare both paths within one isolate](repeater-same-worker.md). Original cloning path reproduced 1102. Timed Washington State successes exceeded 10 ms on both arms. P0 remains open.
- [x] [Compare published HTML skeletons and live slots](repeater-html-shell.md) with compiled row instructions. All 504 responses matched. Mean CPU improved, both 12-card p95 readings were 19 ms.
- [x] [Measure display validation and dynamic rendering](form-render-cpu.md) with smaller-list and no-list controls. Repeated form parsing disappeared from warm profiles. Both primary cohorts missed 8 ms p95.
- [ ] **Next P1 task** — isolate the remaining request-time component and translation work, then verify Arabic small-list performance with enough pairs. Preserve the zero-row control and 12-card input. Retain policy input and resolver checks on the richer fixtures. Prioritize shared work in both languages and distinguish separate-store reads from optional co-located joins. Rank exclusive costs against complexity and verify the counter-tests above. Keep any experimental changes separate from the parallel session.
- [ ] Independently qualify hosted CPU, cold and warm cohorts, bilingual soak, crawl and correctness on a pinned candidate. No live CPU acceptance, deployment or production change was attempted in this pass.
- [ ] Audit remaining compiler, data, publication, runtime and UI modules before marking P1 complete. Close P0 only after the measurement gaps are resolved or explicitly accepted.

## Reproduce locally

Use a disposable checkout or archive of the pinned main commit. The original [fixture](../../packages/backend/test/live-layout-serving.mjs) must stay unchanged. Its archive SHA-256 is `f35567f8d6c7692ca33d12d44bba2dc23f676a515e313e01a74470d8c96398d8`. The tests provide their own disposable local SQLite source and simulated translation adapter. No credentials or deployed Worker are required. The script below creates three temporary sibling fixtures in the disposable checkout. It refuses overwrites. Keep the test files out of deployment artifacts.

1. Use pnpm 10.15.1 and the frozen workspace lock. This run built with Node 26.7.0, then measured using Node 22.23.5. Record any differences when comparing.
2. Run the following in the archive root. Omit `--offline` on a machine without the cached dependencies.

```sh
pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm --filter '@frontbase/backend...' --filter '@frontbase/compiler...' --filter '@frontbase/edge-infra...' --workspace-concurrency=1 run build
node packages/backend/test/live-layout-serving.mjs
```

3. Save this JavaScript as `prepare-p0.cjs` in the disposable root and run `node prepare-p0.cjs`. It inserts one block after the fixture initializes the bilingual host. The generated probes use the active publication, not the private preview.

```js
const fs = require('node:fs');
const source = 'packages/backend/test/live-layout-serving.mjs';
const text = fs.readFileSync(source,'utf8');
const marker = 'assert.equal(arPreview.status,200);';
if (text.split(marker).length !== 2) throw Error('Review updated fixture');
function prepare(name, block) {
  const output = source.replace('.mjs', '.p0-' + name + '.mjs');
  fs.writeFileSync(output, text.replace(marker, () => marker + '\n' + block + '\n'), {flag:'wx'});
}
prepare('live', `
{
  const bench={...options,host:versionedHost};
  const paths=['/guide/','/first/','/ar/first/','/program/','/ar/program/'];
  const cases=paths.flatMap(path=>['surface','html'].map(mode=>({path,mode,wall:[],cpu:[],bytes:0})));
  async function sample(c,record){
    const start=performance.now();
    const req=new Request('https://live.example'+c.path);
    const lang=c.path.startsWith('/ar/')?'ar':'en';
    if(c.mode==='surface'){
      const result=await resolveLiveLayoutSurface(db,'one',req,bench);
      if(record)c.wall.push(performance.now()-start);
      assert.equal(result.locale,lang);
      assert.ok(result.layout.content.length);
      assert.equal(result.version,id);
    }else{
      const result=await renderLiveLayoutPublication(db,'one',req,bench);
      const html=await result.text();
      if(record)c.wall.push(performance.now()-start);
      assert.equal(result.status,200);
      assert.equal(result.headers.get('Cache-Control'),'no-store');
      assert.equal(result.headers.get('X-Site-Version'),id);
      assert.ok(html.includes('lang="'+lang+'"'));
      assert.ok(html.includes(c.path==='/guide/'?'Offline guide':c.path.includes('first')?'First title':'Program one'));
      c.bytes=Buffer.byteLength(html);
    }
  }
  for(let i=0;i<10;i++)for(const c of cases)await sample(c,false);
  for(let i=0;i<10;i++){
    for(const c of i%2?[...cases].reverse():cases){
      const before=process.cpuUsage();
      for(let j=0;j<10;j++)await sample(c,true);
      const delta=process.cpuUsage(before);
      c.cpu.push((delta.user+delta.system)/10000);
    }
  }
  for(const c of cases){
    c.wall.sort((a,b)=>a-b);
    console.log('P0',JSON.stringify({path:c.path,mode:c.mode,n:c.wall.length,
      cpuMean:c.cpu.reduce((x,y)=>x+y)/c.cpu.length,p50:c.wall[49],p95:c.wall[94],
      bytes:c.bytes,cpuBatches:c.cpu}));
  }
}
`);
prepare('profile', `
{
  const {Session}=await import('node:inspector/promises');
  const session=new Session();session.connect();
  await session.post('Profiler.enable');
  const routes=['/first/','/ar/first/','/program/','/ar/program/'];
  const bench={...options,host:versionedHost};
  for(let i=-10;i<100;i++){
    if(i===0)await session.post('Profiler.start');
    for(const route of routes){
      const res=await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+route),bench);
      assert.equal(res.status,200);
      assert.ok((await res.text()).includes(route.includes('first')?'First title':'Program one'));
    }
  }
  const {profile}=await session.post('Profiler.stop');
  session.disconnect();
  const hits=new Map();
  for(const {callFrame:f,hitCount:h} of profile.nodes){
    const file=f.url.split('/packages/').at(-1).split('/node_modules/').at(-1);
    const key=[file,f.functionName].join(' ');
    hits.set(key,(hits.get(key)??0)+h);
  }
  console.log('LEAVES',profile.samples.length,JSON.stringify([...hits].sort((a,b)=>b[1]-a[1]).slice(0,25)));
}
`);
prepare('counts', `
{
  const {Session}=await import('node:inspector/promises');
  const session=new Session();session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage',{callCount:true,detailed:false});
  const focus=new Set(['templatePolicyPresentation','readTemplatePolicy','resolveTemplatePolicy',
    'runtimeFeatures','publicConditionContext','liveConfiguration','liveLayoutReader','resolveRoute',
    'homepageDisplayFields','localizeLiveLayout','createLiveDirectoryQueries','projectFrontendCopy',
    'renderResolvedPageDocument','renderComponent','renderPage','directoryRegistry','livePageSettings']);
  const bench={...options,host:versionedHost};
  for(const path of ['/guide/','/first/','/ar/first/','/program/','/ar/program/']){
    const one=async()=>{const res=await renderLiveLayoutPublication(db,'one',new Request('https://live.example'+path),bench);
      assert.equal(res.status,200);await res.text()};
    await one();await session.post('Profiler.takePreciseCoverage');
    await one();
    const {result}=await session.post('Profiler.takePreciseCoverage');
    const counts={};
    for(const {url,functions} of result){
      if(!url.includes('/packages/')||url.includes('node_modules'))continue;
      for(const {functionName:name,ranges} of functions)if(focus.has(name)&&ranges[0].count){
        counts[name]=(counts[name]||0)+ranges[0].count;
      }
    }
    console.log('CALLS',path,JSON.stringify(counts));
  }
  await session.post('Profiler.stopPreciseCoverage');
  session.disconnect();
}
`);
```

4. Use Node 22.23.5. Run `node packages/backend/test/live-layout-serving.p0-live.mjs` three times in separate processes. Retain the ten JSON records per run and require zero exit plus the final suite PASS. Run `node packages/backend/test/live-layout-serving.p0-profile.mjs` and `node packages/backend/test/live-layout-serving.p0-counts.mjs` separately. Both use a local inspector session without a listening port. Keep them out of timing runs. Compare the named functions against source before reusing this recipe on another revision.
