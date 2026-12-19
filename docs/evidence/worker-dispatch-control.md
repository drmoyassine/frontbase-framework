# Direct Worker serving and the initialized engine

2026-12-19 · [P0/P1 evidence](serving-performance-p0-p1.md) · [Programme](../history/plans/framework-architecture-performance.md)

## Result

Across 2,400 measured warm requests, all returned 200 and no-store. Each route produced the same full HTML hash in both paths and all processes. Another 480 warm-ups passed separately. For an equally weighted mix, mean local process CPU was 18.64 ms direct and 18.70 ms initialized. These are descriptive observations. No universal dispatch advantage was established. Keep both paths and their existing eligibility checks.

### Local process CPU

Each cell is direct / initialized mean ms per request. Runs 1 and 2 use opposite starting orders. Run 3 repeats the original order as a sensitivity check after run 2 showed large elapsed-time outliers. All runs are included. Rounding is applied after aggregation.

| Route | Body bytes | Run 1 | Run 2 | Run 3 | All runs |
| --- | ---: | ---: | ---: | ---: | ---: |
| /first/ | 32886 | 15.33 / 14.68 | 13.60 / 17.15 | 14.55 / 15.29 | 14.49 / 15.71 |
| /ar/first/ | 33015 | 23.91 / 21.10 | 22.85 / 21.08 | 24.40 / 22.66 | 23.72 / 21.61 |
| /program/ | 33384 | 14.67 / 15.80 | 15.00 / 18.75 | 14.84 / 16.23 | 14.84 / 16.93 |
| /ar/program/ | 33522 | 21.72 / 21.54 | 19.21 / 17.51 | 23.60 / 22.64 | 21.51 / 20.56 |

### Elapsed time

Wall ms p50 / p95 / max. Each mode has 100 observations per row. The second process recorded an English Program response above one second. It completed successfully. No trace identifies the source of that delay. Elapsed variability and coarse CPU timing preclude using this result to choose one route globally or sign off on the hosted 8 ms CPU target.

| Run | Route | Direct | Initialized |
| --- | --- | ---: | ---: |
| 1 | /first/ | 14.72 / 16.87 / 20.76 | 14.37 / 17.26 / 21.47 |
| 1 | /ar/first/ | 18.37 / 28.01 / 43.77 | 19.04 / 23.19 / 44.48 |
| 1 | /program/ | 14.86 / 16.86 / 21.04 | 14.58 / 17.96 / 21.28 |
| 1 | /ar/program/ | 17.26 / 26.18 / 41.78 | 18.71 / 27.62 / 37.33 |
| 2 | /first/ | 16.03 / 76.30 / 399.07 | 21.67 / 92.66 / 259.20 |
| 2 | /ar/first/ | 28.71 / 104.39 / 216.71 | 25.05 / 179.29 / 267.36 |
| 2 | /program/ | 17.17 / 64.92 / 140.55 | 19.19 / 92.01 / 1037.02 |
| 2 | /ar/program/ | 27.82 / 204.48 / 445.63 | 24.29 / 128.40 / 256.61 |
| 3 | /first/ | 14.22 / 16.72 / 23.57 | 14.85 / 17.83 / 23.32 |
| 3 | /ar/first/ | 18.33 / 33.19 / 53.96 | 19.18 / 26.56 / 35.74 |
| 3 | /program/ | 14.91 / 17.95 / 19.24 | 15.17 / 18.49 / 20.72 |
| 3 | /ar/program/ | 18.72 / 35.10 / 41.43 | 19.29 / 26.14 / 38.56 |

<details>
<summary>Local CPU batch means in execution order within each mode, ms per request</summary>

| Run | Route | Direct | Initialized |
| --- | --- | --- | --- |
| 1 | /first/ | 10.9, 21.9, 14.2, 12.5, 12.6, 15.6, 17.2, 13.9, 14.1, 20.4 | 14.1, 15.6, 15.6, 12.5, 12.4, 11, 15.6, 15.7, 17.2, 17.1 |
| 1 | /ar/first/ | 20.3, 26.5, 24.9, 20.3, 36, 20.3, 26.6, 23.5, 17.2, 23.5 | 20.4, 20.4, 21.9, 25.1, 25, 21.9, 20.3, 20.2, 18.7, 17.1 |
| 1 | /program/ | 11, 15.5, 15.6, 15.6, 15.6, 17.2, 12.5, 17.1, 15.7, 10.9 | 12.5, 15.7, 17.3, 15.6, 17.2, 17.2, 14, 17.2, 15.7, 15.6 |
| 1 | /ar/program/ | 18.7, 18.8, 20.3, 17.2, 15.6, 20.2, 15.7, 15.7, 46.8, 28.2 | 17.2, 18.6, 23.3, 26.6, 18.7, 18.8, 18.8, 20.3, 28.1, 25 |
| 2 | /first/ | 10.9, 14.1, 15.6, 10.9, 20.3, 12.5, 14.1, 14.1, 11, 12.5 | 9.3, 14, 17.2, 28.1, 17.2, 17.2, 18.8, 14, 17.1, 18.6 |
| 2 | /ar/first/ | 18.8, 18.8, 18.7, 25, 20.4, 32.8, 28.1, 23.5, 22, 20.4 | 15.7, 17.1, 18.8, 23.5, 24.9, 15.6, 26.5, 25, 24.9, 18.8 |
| 2 | /program/ | 12.5, 15.7, 10.9, 12.4, 23.4, 12.6, 14.1, 12.5, 17.2, 18.7 | 9.3, 21.9, 12.5, 20.4, 17.2, 14, 36, 20.3, 17.2, 18.7 |
| 2 | /ar/program/ | 14.1, 17.1, 17.2, 12.5, 25, 20.3, 21.8, 25, 14.1, 25 | 12.5, 15.7, 17.2, 17.2, 17.2, 18.8, 18.7, 18.7, 21.9, 17.2 |
| 3 | /first/ | 15.6, 14.1, 14.1, 14.2, 15.7, 15.6, 14.1, 15.6, 12.5, 14 | 18.7, 14.1, 15.6, 14, 15.6, 12.5, 15.6, 14.1, 17.1, 15.6 |
| 3 | /ar/first/ | 25.1, 17.1, 20.4, 18.8, 48.4, 20.3, 26.6, 26.6, 21.9, 18.8 | 20.3, 21.9, 18.7, 26.6, 26.6, 21.9, 26.5, 26.6, 18.7, 18.8 |
| 3 | /program/ | 15.6, 14, 14.1, 15.7, 17.1, 15.7, 15.6, 14.1, 14.1, 12.4 | 15.6, 15.7, 15.6, 14, 21.9, 18.7, 15.6, 17.1, 14, 14.1 |
| 3 | /ar/program/ | 20.3, 20.3, 21.9, 20.3, 18.7, 21.9, 18.8, 18.7, 50.1, 25 | 20.3, 23.4, 17.1, 26.5, 18.7, 21.9, 20.3, 20.3, 28.1, 29.8 |

</details>

## Method and scope

Two sequential Node 22.23.4 processes on Windows loaded the [Worker source](../../examples/cf-full/src/worker.ts) at main `8c605704`. The built workspace at `dab20346` had zero application differences from the merge under `packages` and `examples`. The plan branch merge is `33bc0056`. The source fixture digest is checked below. Both runs served active publication `ab08989ca10ababdfdc1c44c3a49f13751a01689cb7633246e81f00caac1377d`. The probe targets one institution and one program in a fixture with two source rows per table. The detail requests do not enumerate a production repeater.

Each process imported two independent instances of the entry module against one migrated disposable SQLite state and source. Other package modules were shared. A plain anonymous HTML GET took the eligible direct branch. A separate instance received `/health` first to initialize the CMS. Both instances then received the same cookie-free GETs. In-memory instrumentation counted direct renders, initialized live route renders and engine boots. Each process observed 480 direct renders with zero boots and 480 initialized renders with one boot, including warm-ups. [Eligibility rules](../../examples/cf-full/src/live-serving-startup.ts) were unchanged. An actual Saved View API fallback may boot the engine mid-request. These routes never took that path.

The probe uses local source reads and an in-memory translation transport double with a current approval for each title. The real translation reader processes the response. Every request must consult the source adapter. Every Arabic request must issue one translation batch and use the Arabic title. English issues zero translation batches. Counts are adapter calls, not SQL statement counts. The probe verifies status 200, active version, no-store, language, title and identical SHA-256 of the full body across both modes for each URL. Virtual client, service-worker and bootstrap assets are empty. No external fetches, credentials, deployments or DNS operations are required.

Per process and route/mode, discard two ten-request warm-up batches then collect ten batches of ten. Rotate routes, alternate which path goes first and reverse starting order for process two. Concurrency is one. Every failure aborts the control. During setup an overly specific URL assertion in the translation double produced a 503. The corrected fixture checks the expected host and RPC suffix. A validation run with single-call CPU readings was excluded before the two batch runs because Windows process counters advanced in roughly 15–16 ms steps.

Elapsed time spans Worker fetch through full body consumption, excluding request construction and assertions. CPU uses process user plus system time across a batch, including construction, assertions and hashing, divided by ten. This captures local runtime and SQLite costs. It cannot isolate middleware cost to sub-millisecond precision. CPU p95 per invocation, over-budget counts, real cold starts, edge TTFB and hosted subrequests are unknown. No inference about hosted CPU or reliability follows from local timing alone.

## Reproduce

Use a disposable checkout with the frozen pnpm workspace installed and packages built. Run from its root. Save the JavaScript below as `dispatch-control.mjs` in the disposable checkout. Run `node dispatch-control.mjs` twice in separate processes with `REVERSE=0` and `REVERSE=1` respectively. Give each process a fresh temporary directory and remove it after Node exits, as SQLite may retain an open handle on Windows. No source file is rewritten. The harness prints one JSON object per run. Each case contains wall samples in ms and ten CPU batch averages per path. For combined results, concatenate observations by mode and URL, average the CPU batches and take the nearest-rank elapsed percentiles. Keep the separate run results for order sensitivity.

```js
// Run from the root of a built workspace with Node 22.23.4. No deployed resources.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { createRequire, registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(resolve('package.json'));
const {buildSync} = require('esbuild');
const sha = s => createHash('sha256').update(s).digest('hex');
const fixture = resolve('packages/backend/test/live-layout-serving.mjs');
const entry = resolve('examples/cf-full/src/worker.ts');
const source = readFileSync(fixture,'utf8').replaceAll('\r\n','\n');
assert.equal(sha(source),'f35567f8d6c7692ca33d12d44bba2dc23f676a515e313e01a74470d8c96398d8');
const stop = 'assert.equal(arPreview.status,200);';
const setup = source.slice(0,source.indexOf(stop)+stop.length)
  .replace(/^await \(await import\('.+fixture.mjs'.*$/gm,'')
  .replaceAll("'one'", "'_root'").replaceAll("'eq.one'", "'eq._root'")
  .replace(/^await db.exec\('CREATE TABLE settings.*$/m,
    "import {migrateUp} from '@frontbase/backend'; await migrateUp(db,()=>new Date().toISOString());")
  + '\nexport {directory,db,id,versionedHost,templates,translationUnitId,messageSourceFingerprint,displayTranslationUnit};';
function inject(text, anchor, replacement) {
  assert.equal(text.split(anchor).length,2,anchor);
  return text.replace(anchor,replacement);
}
let worker = readFileSync(entry,'utf8');
worker = inject(worker,'let workerStateDb:ResolvedStateDb|undefined;',
  "let workerStateDb:ResolvedStateDb|undefined={kind:'d1-binding', runner:globalThis.probe.db} as any;");
worker = inject(worker,'host:{syncFor:', 'host:globalThis.probe.host??{syncFor:');
worker = inject(worker,'directLive??=live;', 'directLive??=live; counts.direct++;');
worker = inject(worker,'readyEngine = engine;', 'readyEngine = engine; counts.boot++;');
worker = inject(worker,'const live=await renderLiveLayoutPublication(opts.runner', 'counts.engine++; const live=await renderLiveLayoutPublication(opts.runner');
worker += '\nexport const counts={direct:0,engine:0,boot:0};';
const compiled = buildSync({
  stdin:{contents:worker,loader:'ts',resolveDir:resolve('examples/cf-full/src')},
  bundle:true,platform:'node',target:'node22',packages:'external',format:'esm',write:false,
}).outputFiles[0].text;
const prefix = pathToFileURL(entry).href+'?test=';
const fixtureUrl = pathToFileURL(fixture).href+'?test=dispatch';
registerHooks({
  resolve(spec,context,next){
    if(context.parentURL?.startsWith(prefix)&&['pg','@upstash/qstash','@supabase/postgrest-js'].includes(spec))
      return next(spec,{...context,parentURL:pathToFileURL(resolve('packages/edge-infra/package.json')).href});
    return spec.startsWith('virtual:')?{shortCircuit:true,url:spec}:next(spec,context);
  },
  load(url,context,next){
    const source = url===fixtureUrl ? setup : url.startsWith(prefix) ? compiled :
      url.startsWith('virtual:') ? "export default '';" : null;
    return source===null?next(url,context):{shortCircuit:true,format:'module',source};
  }
});
globalThis.fetch=async()=>{throw Error('External network disabled')};
const {directory,db,id,versionedHost,templates,translationUnitId,messageSourceFingerprint,displayTranslationUnit}=await import(fixtureUrl);
console.error('Temporary directory',directory);
try {
  const scope={tenantId:'_root',projectId:'proof-project'};
  const heads=new Map();
  for(const [i,collection,title,text] of [[1,'institutions','First title','الجامعة'],[2,'programs','Program one','البرنامج']]){
    const unit=displayTranslationUnit({fieldKey:'title',text:title,record:{connectionId:'frontbase:publication',collection,key:[{column:'id',value:1}]}},scope,templates[i].pageId,'en');
    const unitId=await translationUnitId(scope,unit.resource), fingerprint=await messageSourceFingerprint(unit), contextFingerprint='a'.repeat(64);
    heads.set(unitId,{unitId,snapshot:{version:2,source:{unit:{scope},sourceVersion:1,fingerprint,contextFingerprint},
      head:{scope,unitId,locale:'ar',sourceVersion:1,sourceFingerprint:fingerprint,contextFingerprint,text}}});
  }
  let reads=0,lookups=0;
  globalThis.probe={db,host:{...versionedHost,syncFor(owner){
    const sync=versionedHost.syncFor(owner);
    return {...sync,getDatasource:async key=>{if(key==='source')lookups++;return sync.getDatasource(key)}};
  },externalFetch:async(input,init)=>{
    const req=new Request(input,init);
    assert.equal(new URL(req.url).hostname,'translations.example.test');
    assert.match(req.url,/\/rpc\/translation_read_batch$/);
    const {p_operation,p_input}=await req.json();
    assert.equal(p_operation,'read-current-many');
    reads++;
    return Response.json(p_input.unitIds.map(k=>heads.get(k)).filter(Boolean));
  }}};
  const env={SESSION_SECRET:'disposable-local-dispatch-control',FRONTBASE_PUBLIC_ORIGIN:'https://live.example'};
  const ctx={waitUntil(p){pending.push(p)}},pending=[];
  const request=path=>new Request(env.FRONTBASE_PUBLIC_ORIGIN+path);
  const direct=await import(prefix+'direct'), engine=await import(prefix+'engine');
  const health=await engine.default.fetch(request('/health'),env,ctx);
  assert.equal(health.status,200);
  await Promise.all(pending);
  const cases=['/first/','/ar/first/','/program/','/ar/program/'].map(path=>({path,direct:[],engine:[]}));
  const modes={direct,engine};
  async function sample(c,mode,record){
    const mod=modes[mode], before=mod.counts[mode], ar=c.path.startsWith('/ar/');
    const req=request(c.path);
    reads=lookups=0;
    const start=performance.now();
    const response=await mod.default.fetch(req,env,ctx);
    const html=await response.text();
    const wall=performance.now()-start;
    assert.equal(response.status,200,html.slice(0,120));
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    assert.equal(response.headers.get('X-Site-Version'),id);
    assert.equal(mod.counts[mode],before+1);
    assert.equal(direct.counts.boot,0);
    assert.equal(engine.counts.boot,1);
    assert.ok(html.includes('lang="'+(ar?'ar':'en')+'"'));
    const title=c.path.includes('first')?(ar?'الجامعة':'First title'):(ar?'البرنامج':'Program one');
    assert.ok(html.includes(title),html.replace(/<[^>]+>/g,'').slice(0,260));
    assert.ok(lookups>0);
    assert.equal(reads,ar?1:0);
    c.hash??=sha(html);
    assert.equal(sha(html),c.hash);
    c.bytes=Buffer.byteLength(html);
    if(record)c[mode].push(wall);
  }
  const order=Number(process.env.REVERSE??0);
  for(let round=-2;round<10;round++){
    for(let j=0;j<4;j++){
      const c=cases[(round+2+j+order)%4];
      for(const mode of ((round+order)%2?['engine','direct']:['direct','engine'])){
        const before=process.cpuUsage();
        for(let k=0;k<10;k++)await sample(c,mode,round>=0);
        const delta=process.cpuUsage(before);
        if(round>=0)(c[mode+'Cpu']??=[]).push((delta.user+delta.system)/10000);
      }
    }
  }
  console.log(JSON.stringify({id,version:process.version,direct:direct.counts,engine:engine.counts,cases}));
}finally{
  await db.close?.();
}
```
