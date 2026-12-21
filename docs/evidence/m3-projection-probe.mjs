// Offline M3.6 diagnostic for the built workspace. See m3-projections.md.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerHooks } from 'node:module';
import { performance } from 'node:perf_hooks';

const tracing = process.argv.includes('--counts');
const stages = process.argv.includes('--stages');
assert.ok(!(tracing && stages));
let current;
function addTime(name, start) {
  if (current) current[name] = (current[name] ?? 0) + performance.now() - start;
}
if (stages) {
  // Timings here are inclusive. The five unchanged template IDs end in 1..5.
  globalThis.__m3Ids = async (fn, ...args) => {
    const start = performance.now();
    try { return await fn(...args); }
    finally { addTime(args[3].endsWith('0') ? 'homeIds' : 'templateIds', start); }
  };
  registerHooks({load(url, context, next) {
    const result = next(url, context);
    if (!url.endsWith('/packages/backend/dist/api/live-layout-publication.js')) return result;
    const source = String(result.source);
    assert.equal(source.match(/await compileTranslationIds\(/g)?.length,1);
    return {...result, source:source.replace('await compileTranslationIds(', 'await globalThis.__m3Ids(compileTranslationIds, ')};
  }});
}
if (tracing) {
  // Trace in a separate process. Never modify dist or time the traced code.
  globalThis.__m3Count = name => {
    if (current) current[name] = (current[name] ?? 0) + 1;
  };
  const targets = {
    'compiler/dist/manifest/build.js': ['buildPages', 'contentVersion', 'stableStringify', 'buildSiteManifest', 'buildBrowserManifest'],
    'compiler/dist/queries/registrar.js': ['sortedKeys', 'toEdgeQueries', 'toBrowserQueries'],
    'edge-core/dist/localization/surfaces.js': ['compileDisplaySurfacePlan'],
    'edge-core/dist/directory/configuration.js': ['projectSharedDirectoryPreview'],
    'edge-core/dist/directory/bindings.js': ['compilePublishedDirectoryProjection'],
    'edge-core/dist/directory/live-list.js': ['liveViewBindings'],
    'edge-core/dist/ssr/publication-plan.js': ['compilePublishedRenderPlan'],
    'backend/dist/api/live-translation-identities.js': ['compileTranslationIds'],
    'backend/dist/api/published-route-bindings.js': ['compilePublishedRoutes'],
    'backend/dist/api/live-layout-publication.js': ['decodeVerified', 'get', 'save'],
    'backend/dist/api/routes/live-layout-publication.js': [],
  };
  const loaded = new Set();
  registerHooks({ load(url, context, next) {
    const result = next(url, context);
    const file = Object.keys(targets).find(key => url.endsWith('/packages/' + key));
    if (!file) return result;
    loaded.add(file);
    let source = String(result.source);
    for (const name of targets[file]) {
      const pattern = new RegExp((['get','save'].includes(name) ? 'async ' : 'function ') + name + '\\([^\\n{]*\\) \\{', 'g');
      assert.equal(source.match(pattern)?.length, 1, name);
      source = source.replace(pattern, '$& globalThis.__m3Count("' + name + '");');
    }
    if (file.endsWith('manifest/build.js')) {
      source = source.replace('for (const key of Object.keys(value).sort())', 'globalThis.__m3Count("objectSort"); $&');
    }
    if (file.endsWith('live-layout-publication.js')) {
      source = source.replace(/\b(liveLayoutPublicationSchema|manifestSchema|artifactEnvelope)\.parse\(/g,
        (_, key) => '(globalThis.__m3Count("' + key + '"),' + key + ').parse(');
    }
    return { ...result, source };
  } });
  process.on('beforeExit', () => assert.deepEqual(loaded, new Set(Object.keys(targets))));
}

const { buildSiteManifest, buildBrowserManifest, serializeManifest, stableStringify } =
  await import('../../packages/compiler/dist/manifest/build.js');
const { toEdgeQueries, toBrowserQueries } = await import('../../packages/compiler/dist/queries/registrar.js');
const { emitBrowserManifest } = await import('../../packages/compiler/dist/emit/swBundle.js');
const { publishPage } = await import('../../packages/backend/dist/publish/pipeline.js');
const { sqliteRunner } = await import('../../packages/edge-infra/dist/index.js');
const { emptyDirectoryConfiguration } = await import('../../packages/edge-core/dist/directory/configuration.js');
const { compileDisplaySurfacePlan } = await import('../../packages/edge-core/dist/localization/surfaces.js');
const { migrateUp } = await import('../../packages/backend/dist/db/migrations.js');
const { createApiApp } = await import('../../packages/backend/dist/api/app.js');
const { PagesStore } = await import('../../packages/backend/dist/api/pages-store.js');
const { SiteConfigurationStore } = await import('../../packages/backend/dist/api/site-configuration-store.js');
const { liveLayoutPublicationSchema, LiveLayoutPublicationStore } = await import('../../packages/backend/dist/api/live-layout-publication.js');

if (stages) {
  const parse = liveLayoutPublicationSchema.parse.bind(liveLayoutPublicationSchema);
  liveLayoutPublicationSchema.parse = function(value, ...rest) {
    const start = performance.now();
    try { return parse(value, ...rest); }
    finally { addTime(value.displayPlans ? 'plannedParse' : 'rawParse',start); }
  };
  for (const method of ['save','get']) {
    const original = LiveLayoutPublicationStore.prototype[method];
    LiveLayoutPublicationStore.prototype[method] = async function(...args) {
      const start = performance.now();
      try { return await original.apply(this,args); }
      finally { addTime(method, start); }
    };
  }
}
const roles = ['home', 'directory', 'institution', 'program', 'article-index', 'article'];
const pages = Object.fromEntries(roles.map((slug, i) => [i ? '/' + slug : '/', {
  title: slug, slug, layout: {
    root: i ? {siteConfiguration:{version:1, role:slug}} : {},
    content: Array.from({length:12}, (_, j) => ({
      id:slug + '-' + j, type:'Heading', props:{text:slug + ' heading ' + j, level:'h2'},
    })),
  },
}]));
const queries = Object.fromEntries(Array.from({length:24}, (_, i) =>
  ['query.' + i, {scope:'public', ttlSeconds:60, params:{privateMarker:'SCHEMA_ONLY'}, execute:async () => ['EXECUTOR_ONLY']}]));
const input = {pages, queries};
const reverse = obj => Object.fromEntries(Object.entries(obj).reverse());
const edge = buildSiteManifest(input);
const browser = buildBrowserManifest(input);
assert.equal(edge.version, browser.version);
assert.deepEqual(edge.pages, browser.pages);
for (const [key, q] of Object.entries(queries)) {
  assert.equal(edge.queries[key].execute, q.execute);
  assert.deepEqual(browser.queries[key], {queryId:key, scope:'public', ttlSeconds:60, hasParams:true});
}
const permuted = {pages:reverse(pages), queries:reverse(queries)};
assert.equal(serializeManifest(edge), serializeManifest(buildSiteManifest(permuted)));
assert.equal(serializeManifest(browser), serializeManifest(buildBrowserManifest(permuted)));
assert.doesNotMatch(serializeManifest(browser), /execute|SCHEMA_ONLY|EXECUTOR_ONLY/);
const now = '2026-12-19T00:00:00Z';
const owner = 'alpha';
const db = sqliteRunner(':memory:');
await migrateUp(db);
const app = await createApiApp({makeRunner:async () => db, resolvePrincipal:async () => ({user:{id:'admin',role:'owner'},tenant:owner}),
  sessionSecret:'local-only-m3-probe', now:() => now});
const store = new PagesStore(db, owner);
const config = emptyDirectoryConfiguration();
config.site = {name:'Probe', origin:'https://example.com', locale:'en'};
config.datasourceId = 'source';
await new SiteConfigurationStore(db, owner).save(config, 0, now);
await db.exec('INSERT INTO settings(tenant_slug,key,value,updated_at) VALUES(?,?,?,?)',
  [owner, 'translation_storage:v1', JSON.stringify({revision:1,projectId:'test-project',configuration:null}), now]);
const pageIds = [];
for (const [i, {slug,layout}] of Object.values(pages).entries()) {
  const id = '00000000-0000-4000-8000-00000000000' + i;
  await store.create({name:slug, slug, layout_data:layout}, id, now);
  if (!i) await store.update(id, {isHomepage:true}, now);
  await store.publish(id, 'local', now);
  pageIds.push(id);
}
const post = async (action, body) => {
  const res = await app.request('/api/project/live-layout/' + action + '/', {method:'POST',
    headers:{'Content-Type':'application/json',Origin:'http://localhost'}, body:JSON.stringify(body)});
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  return data;
};

const draft = JSON.stringify(pages['/'].layout);
const stub = {getDraft:async () => ({layoutData:draft}), publishPage:async () => ({version:1})};
const one = buildBrowserManifest({pages:{'/':pages['/']},queries});
const publishOne = () => publishPage(stub,{slug:'home',title:'home',queries}, now, async () => {});
assert.equal((await publishOne()).browserManifest, serializeManifest(one));

// Replay the scaffold generator's two writes without loading any user files.
const temp = mkdtempSync(join(tmpdir(),'m3-projection-'));
const out = join(temp, 'dist.js'), src = join(temp, 'src.js');
const emitOne = () => emitBrowserManifest(input, out);
const emitBoth = () => { emitOne(); emitBrowserManifest(input, src); };
emitBoth();
assert.deepEqual(readFileSync(out), readFileSync(src));
const records = [];
let iteration;
async function sample(name, run, n = 1) {
  current = tracing || stages ? {} : null;
  const t = performance.now();
  let result;
  for (let k=0; k<n; k++) result = await run();
  const ms = (performance.now()-t)/n;
  if (iteration >= 0 && (!stages || n === 1)) records.push(tracing ? {name,iteration,...current} : {name,iteration,ms:+ms.toFixed(6),n,...current});
  current = null;
  return result;
}
let pointer = null;
const live = new LiveLayoutPublicationStore(db, owner);
const raw = {schemaVersion:3,runtimeVersion:'live-layout-v1',configuration:config,locales:['en','ar'],
  templates:roles.slice(1).map((role,i) => ({pageId:pageIds[i+1],role,title:role,description:'',layout:pages['/'+role].layout})),
  staticPages:[{pageId:pageIds[0],title:'home',description:'',originalPath:'/',layout:pages['/'].layout}]};
const planned = {...raw,siteBindingsCompiled:true,displayPlans:Object.fromEntries(
  [...raw.templates,...raw.staticPages].map(p => [p.pageId,compileDisplaySurfacePlan(p.layout)]))};
const ops = {
  edge: () => buildSiteManifest(input),
  browser: () => buildBrowserManifest(input),
  paired: () => [buildSiteManifest(input),buildBrowserManifest(input)],
  edgeQueries: () => toEdgeQueries(queries),
  browserQueries: () => toBrowserQueries(queries),
  canonicalBody: () => stableStringify({pages:edge.pages, queries:edge.queries}),
  publishOne, emitOne, emitBoth,
  validateRaw: () => liveLayoutPublicationSchema.parse(raw),
  validatePlanned: () => liveLayoutPublicationSchema.parse(planned),
};
try {
  for (iteration = tracing ? 0 : -5; iteration < (tracing ? 2 : 40); iteration++) {
    const list = Object.entries(ops);
    if (iteration % 2) list.reverse();
    if (!stages) for (const [name,fn] of list) await sample(name, fn, tracing ? 1 : name.startsWith('emit') ? 3 : 20);
    let full;
    for (const mode of ['full','single']) {
      // Rotate just the home text so every prepare writes a new digest.
      const layout = JSON.parse(draft);
      layout.content[0].props.text = mode + String(iteration).padStart(3,'0');
      await store.update(pageIds[0], {layoutData:layout}, now);
      const request = {locales:raw.locales,expectedConfigurationRevision:1,
        ...(mode==='full' ? {pageIds} : {pageIds:[pageIds[0]],baseHash:pointer.hash})};
      const prepared = await sample(mode+'Prepare', () => post('prepare',request));
      assert.equal(prepared.pageCount,6);
      if (stages && iteration >= 0) {
        const metrics = records.at(-1);
        metrics.templateIds ??= 0; // An incremental writer can skip every unchanged template.
        for (const key of ['rawParse','plannedParse','homeIds','save']) assert.ok(metrics[key] > 0, key);
      }
      assert.notEqual(prepared.hash,pointer?.hash);
      const next = await sample(mode+'Activate', () => post('publish',{hash:prepared.hash,expected:pointer}));
      assert.equal(next.pointer.hash,prepared.hash);
      assert.equal(next.pointer.generation,(pointer?.generation ?? 0)+1);
      pointer = next.pointer;
      const index = (await live.open(pointer.hash)).layout;
      if (mode === 'full') full = {pointer,index};
      else {
        assert.deepEqual(index.templates,full.index.templates);
        assert.notEqual(index.staticPages[0].artifact,full.index.staticPages[0].artifact);
      }
    }
  }
  // Exercise the same activation path after timing. A stale writer and a damaged
  // candidate must leave the current pointer intact. A guarded rollback must work.
  const invalid = structuredClone(planned);
  invalid.displayPlans[pageIds[0]] = {};
  assert.throws(() => liveLayoutPublicationSchema.parse(invalid), /invalid_display_plan/);
  const prior = pointer;
  const candidate = JSON.parse(draft);
  candidate.content[0].props.text = 'Rollback candidate';
  await store.update(pageIds[0], {layoutData:candidate}, now);
  const req = {pageIds,locales:raw.locales,expectedConfigurationRevision:1};
  const {hash} = await post('prepare', req);
  assert.equal((await post('prepare', req)).hash,hash);
  const active = (await post('publish',{hash, expected:prior})).pointer;
  assert.equal(await live.publish(prior.hash,prior,now),null);
  assert.deepEqual((await live.activeForServing()).pointer,active);
  const restored = (await post('publish',{hash:prior.hash,expected:active})).pointer;
  assert.equal(restored.hash,prior.hash);
  assert.equal(restored.generation,active.generation+1);
  candidate.content[0].props.text = 'New artifact for integrity test';
  await store.update(pageIds[0], {layoutData:candidate}, now);
  const damaged = (await post('prepare',req)).hash;
  const key = 'live_layout:index:v1:' + damaged;
  await db.exec("UPDATE settings SET value=value||' ' WHERE tenant_slug=? AND key=?", [owner,key]);
  await assert.rejects(live.publish(damaged,restored,now), /integrity/);
  assert.deepEqual((await live.activeForServing()).pointer,restored);
  for (const r of records) console.log(JSON.stringify(r));
} finally {
  await db.close?.();
  unlinkSync(out);
  unlinkSync(src);
  rmdirSync(temp);
}
