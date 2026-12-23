// After a workspace build, run from the repository root. An optional local Nano
// GGUF adds a real wllama turn. The fixture never downloads inference assets.
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const pkg = resolve('packages/console');
const decoder = process.argv[2] && resolve(process.argv[2]);
const root = process.cwd();
const requireConsole = createRequire(join(pkg, 'package.json'));
const { build } = await import(
  pathToFileURL(requireConsole.resolve('vite/package.json').replace('package.json', 'dist/node/index.js'))
);
const { chromium } = createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const { sqliteRunner } = await import(
  pathToFileURL(resolve('packages/backend/node_modules/@frontbase/edge-infra/dist/index.js'))
);
const { createApiApp } = await import(pathToFileURL(resolve('packages/backend/dist/api/app.js')));
const { migrateUp } = await import(pathToFileURL(resolve('packages/backend/dist/db/migrations.js')));
const db = sqliteRunner(':memory:');
await migrateUp(db);
const app = await createApiApp({
  makeRunner: async () => db,
  sessionSecret: crypto.randomUUID(),
  resolvePrincipal: async () => ({ user: { id: 'editor', role: 'owner' }, tenant: '_root' }),
});
process.chdir(pkg);
const out = await build({
  configFile: false,
  root: pkg,
  base: '/',
  publicDir: false,
  worker: { format: 'es' },
  logLevel: 'error',
  resolve: { alias: { '@': join(pkg, 'src') } },
  define: { 'import.meta.env.VITE_DEPLOYMENT_MODE': '"full"' },
  esbuild: { jsx: 'automatic' },
  plugins: [{
    name: 'smoke',
    resolveId(id) {
      if (id === '@/hooks/useEdgeInfrastructure') return '\0hooks';
      if (id === 'smoke-entry') return join(pkg, 'smoke.tsx').replaceAll('\\', '/');
    },
    load(id) {
      if (id === '\0hooks') return 'export const edgeInfrastructureApi={}';
      if (id.endsWith('smoke.tsx')) {
        return [
          'import "./src/index.css";import React from "react";import {createRoot} from "react-dom/client";',
          'import {MemoryRouter} from "react-router-dom";import {QueryClient,QueryClientProvider} from "@tanstack/react-query";',
          'import {FrontAgentSettings} from "./src/components/agent/FrontAgentSettings";',
          'import {useAuthStore} from "./src/stores/auth";',
          'useAuthStore.setState({user:{id:"editor",role:"owner"}});',
          'createRoot(document.getElementById("root")).render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><FrontAgentSettings/></QueryClientProvider></MemoryRouter>);',
        ].join('\n');
      }
    },
  }],
  build: {
    write: false,
    minify: false,
    target: 'es2022',
    rollupOptions: { input: 'smoke-entry', output: { entryFileNames: 'smoke.js' } },
  },
});
const built = new Map(out.output.map((a) => ['/' + a.fileName, a.code ?? a.source]));
const style =
  [...built.keys()].filter((name) => name.endsWith('.css')).sort((a, b) =>
    built.get(b).length - built.get(a).length
  )[0];
console.log('Vite fixture', style, built.get(style)?.length);

import { createServer } from 'node:http';
import { freemem } from 'node:os';
import { createReadStream, statSync } from 'node:fs';
const { nanoModel } = await import(pathToFileURL(resolve(root, 'packages/agent/dist/browser-models.js')));
if (decoder) assert.equal(statSync(decoder).size, nanoModel.bytes, 'Expected the pinned FrontAgent Nano GGUF');
const files = new Map(decoder ? [[nanoModel.path, decoder]] : []), downloads = [], toolCalls = [];
const api = '/api/edge-workspace-models';
const server = createServer(async (req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  if (req.headers.origin && req.headers.origin !== origin) return res.writeHead(403).end();
  if (req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(403).end();
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  if (p === '/favicon.ico') return res.writeHead(204).end();
  if (p === '/') {
    return res
      .writeHead(200, { 'content-type': 'text/html' })
      .end(
        '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="' +
          style +
          '"></head><body class="bg-background text-foreground"><main id="root" style="margin:auto;padding:12px;max-width:1070px"></main><script type="module" src="/smoke.js"></script>',
      );
  }
  if (files.has(p)) {
    const path = files.get(p),
      len = statSync(path).size;
    const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? +range[1] : 0,
      end = range?.[2] ? +range[2] : len - 1;
    if (range) res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + len);
    res.writeHead(range ? 206 : 200, {
      'content-length': end - start + 1,
      'content-type': 'application/octet-stream',
      'accept-ranges': 'bytes',
      etag: '"' + len + '"',
    });
    if (req.method === 'HEAD') return res.end();
    downloads.push([p, start, end]);
    return createReadStream(path, { start, end })
      .on('error', (e) => res.destroy(e))
      .pipe(res);
  }
  if (built.has(p)) {
    return res
      .writeHead(200, {
        'content-type': p.endsWith('.css')
          ? 'text/css'
          : p.endsWith('.wasm')
          ? 'application/wasm'
          : 'text/javascript',
      })
      .end(built.get(p));
  }
  const json = (v) =>
    res
      .writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      .end(JSON.stringify(v));

  if (p === api) {
    return json({
      sources: [],
      selection: {
        source: 'browser-cpu-wasm',
        model: nanoModel.model,
        local: { runtime: 'wllama', context: 4096, thinking: false, semantic: false, inventory: false },
      },
    });
  }
  if (p.startsWith(api + '/profile')) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (p.endsWith('/tool')) toolCalls.push(JSON.parse(raw).name);
    const result = await app.fetch(
      new Request(origin + req.url, {
        method: req.method,
        headers: { origin, 'content-type': 'application/json' },
        body: raw || undefined,
      }),
    );
    return res.writeHead(result.status, { 'content-type': 'application/json' }).end(await result.text());
  }
  if (p.includes('catalogue')) return json({ mcpServers: [], skills: [], coreTools: [] });
  if (p.includes('settings')) {
    return json({
      settings: {
        general: { temperature: 0.5, max_tokens: null, top_p: 1, timeout_seconds: 60 },
        system: { disabled_mcp_servers: [], disabled_skills: [], disabled_tools: [] },
      },
      inherited_from: 'default',
      can_modify_tenant: true,
    });
  }
  return res.writeHead(404).end();
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;
globalThis.gc?.();
const browser = await chromium.launch({
  ...(process.env.CHROME_EXE && {executablePath:process.env.CHROME_EXE}),
  args: [
    '--disable-gpu',
    '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ],
}).catch((error) => {
  server.close();
  throw error;
});
const page = await browser.newPage({ viewport: { width: 1410, height: 1120 } });
page.setDefaultTimeout(15000);
let failed = [];
page.on('pageerror', (e) => {
  console.error('page', e);
  failed.push(e.message);
});
page.on('console', (m) => {
  if (m.type() === 'error') console.log('Browser', m.text().slice(0, 180));
});
const b = (name) => page.getByRole('button', { name, exact: true }),
  field = (name) => page.getByLabel(name, { exact: true });
const click = async (n) => b(n).click();

const published = async () => (await (await app.fetch(new Request(origin + api + '/profile'))).json()).profile;
const open = async () => {
  await page.goto(origin + '/');
  await page.getByLabel('Run the workspace agent on').waitFor();
  await page.keyboard.press('Control+Shift+Equal');
  await page.keyboard.press('Control+Shift+Minus');
  await b('Preview prompt').waitFor();
};
let minimum=Infinity;
const monitor=setInterval(()=>{
  minimum=Math.min(minimum,Math.floor(freemem()/1048576));
  if(minimum<2450)void browser.close();
},500);
const checkWidth = async () =>
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow');
try {
  await open();
  await checkWidth();
  await click('Preview prompt');
  await page.getByRole('region', { name: 'Prompt preview' }).waitFor();
  assert((await page.getByRole('region', { name: 'Prompt preview' }).locator('h2').count()) >= 3);
  await click('Edit sections');
  await page.locator('summary').filter({ hasText: 'Instruction order' }).click();
  await field('Tool instructions').fill('Use tools only when necessary.');
  await field('Response format').fill('Answer in one sentence.');
  const move=page.getByRole('button',{name:'Move Tool instructions up',exact:true});
  await click('Move Current screen up');
  await click('Restore default order');
  assert(await b('Restore default order').isDisabled());
  assert((await field('Sample system prompt').textContent()).endsWith('Answer in one sentence.'));
  await move.focus();
  await page.keyboard.press('Enter');
  await click('Move Tool instructions up');
  await click('Move Tool instructions up');
  assert((await field('Sample system prompt').textContent()).startsWith('Use tools only'));
  await checkWidth();
  await page.setViewportSize({ width: 375, height: 920 });
  await checkWidth();
  await page.setViewportSize({ width: 1410, height: 1120 });
  await click('Loop');
  await page.getByText('Direct', { exact: true }).click();
  assert.equal(await page.getByRole('button', { name: /Run tool/ }).count(), 0);
  await page.getByText('Tool loop', { exact: true }).click();
  await page.getByText('Conditional branch', { exact: false }).first().click();
  await page.getByLabel('Skip tools when').selectOption('first');
  await page.locator('.react-flow__node').first().waitFor();
  await field('Tool calls per turn').fill('3');
  await page.getByRole('button', { name: /Review result/ }).click();
  await click('Edit model pass limit');
  assert.equal(await page.evaluate(()=>document.activeElement.name),'maxModelPasses');
  await field('Model passes per turn').fill('2');
  await page.getByRole('button', { name: /At limit/ }).click();
  await click('Edit turn deadline');
  assert.equal(await page.evaluate(()=>document.activeElement.name),'turnBudgetMs');
  await page.getByRole('button', { name: /Run tool/ }).click();
  await page.getByLabel(/Run independent reads/).check();
  await checkWidth();
  await page.setViewportSize({ width: 375, height: 920 });
  await checkWidth();
  await click('Settings');
  await checkWidth();
  await page.locator('summary').filter({ hasText: 'Response settings' }).click();
  await field('Reply limit (tokens)').fill('65');
  await field('Temperature').fill('0');
  await field('Top P').fill('0.88');
  await field('Stop phrases').fill('END_OF_RESPONSE');
  await page.locator('summary').filter({ hasText: 'Browser performance' }).click();
  await field('CPU threads').fill('6');
  await field('Top K').fill('28');
  await field('Min P').fill('0.05');
  await field('Reuse matching prompt tokens').uncheck();
  await field('Repetition penalty').fill('1.05');
  await field('Keep session (minutes)').fill('3');
  await checkWidth();
  await click('Save draft');
  await page.getByText('Draft saved.', { exact: true }).waitFor();
  assert.equal(await published(), null);
  await open();
  await click('Publish draft');
  await page.getByText('Published for Workspace Agent chats.').waitFor();
  const profile = await published();
  assert.equal(profile.loop.directWhen, 'first');
  assert.equal(profile.loop.mode, 'tools');
  assert.equal(profile.loop.maxModelPasses, 2);
  assert.equal(profile.loop.parallelReads, true);
  assert.deepEqual(profile.loop.promptOrder,['tools','instructions','context','screen','views','skills','response']);
  assert.equal(profile.loop.responseGuidance,'Answer in one sentence.');
  assert.equal(profile.loop.toolGuidance, 'Use tools only when necessary.');
  assert.deepEqual(profile.loop.stopSequences, ['END_OF_RESPONSE']);
  assert.equal(profile.generation.topP,0.88);
  assert.equal(profile.loop.browserTopK,28);
  assert.equal(profile.loop.browserMinP,0.05);
  assert.equal(profile.loop.reusePrefix,false);
  assert.equal(profile.loop.browserRepetitionPenalty, 1.05);
  assert.equal(profile.loop.browserRetentionMinutes, 3);
  assert.equal(profile.loop.maxToolSteps, 3);
  assert.equal(profile.generation.maxOutputTokens, 65);
  console.log(
    'PASS prompt headings, Direct, branch editor, 375px and desktop, draft, published loop and sampling.',
  );
  await page.setViewportSize({ width: 1410, height: 1120 });
  await click('Loop');
  await click('Test');
  await field('Test message').waitFor();
  await click('Published');
  if (decoder) {
    globalThis.gc?.();
    let stable=0;
    for(let i=0;i<180&&stable<5;i++){
      const free=Math.floor(freemem()/1048576);
      if(i%20===0)console.log('Before Nano',free,'MiB available');
      stable=free>=3550?stable+1:0;
      await new Promise(done=>setTimeout(done,1000));
    }
    assert(stable===5,'Insufficient stable free memory for Nano');
    await field('Test message').fill('Hello');
    await click('Send message');
    await page.getByLabel('Regenerate reply').waitFor({ timeout: 120000 });
    assert((await page.getByLabel('Agent test', { exact: true }).innerText()).includes('Context '));
    assert.equal(toolCalls.length, 0);
    assert(downloads.length > 0);
    await click('Steps');
    const trace = await page.getByLabel('Agent test', { exact: true }).innerText();
    assert.match(trace, /Branch matched/);
    await click('Input');
    const input=await page.getByLabel('Agent test', { exact: true }).innerText();
    assert.match(input,/Instruction order used/);
    assert.match(input,/Prompt blocks.*Response format/);
    assert(!input.includes('Tool instructions'));
    await click('Stats');
    const stats = await page.getByLabel('Agent test', { exact: true }).innerText();
    assert.match(stats, /Pass 1/);
    assert.match(stats, /\/4096 context/);
    assert.match(stats,/Direct · Branch/);
    assert.match(stats,/CPU threads\s*6/);
    assert.match(stats,/Reply limit\s*65 tokens/);
    console.log('PASS local Nano, six active threads, no tool calls, branch and model usage.');
  }
  await click('Close test');
  await click('Prompt');
  const guidance=page.getByRole('textbox',{name:'Tool instructions'});
  if(!await guidance.isVisible())await page.locator('summary').filter({hasText:'Instruction order'}).click();
  await guidance.fill('');
  await page.getByRole('textbox',{name:'Response format',exact:true}).fill('');
  await click('Loop');
  await page.getByRole('group',{name:'How to respond'}).getByText('Smart',{exact:true}).click();
  if(!await page.getByLabel('Skip tools when').isVisible())await page.locator('summary').filter({hasText:'Conditional branch'}).click();
  await page.getByLabel('Skip tools when').selectOption('never');
  const smart=page.locator('summary').filter({hasText:'Smart answers'});
  await smart.focus();
  await page.keyboard.press('Enter');
  const policy=page.getByRole('combobox',{name:'Simple calculations'});
  await policy.selectOption('exact');
  await click('Settings');
  await click('Edit loop limits');
  const budget=field('Turn deadline (ms)');
  assert(await budget.evaluate(el=>el===document.activeElement));
  await budget.fill('25000');
  await click('Save draft');
  await page.getByText('Draft saved.',{exact:true}).waitFor();
  assert.equal((await published()).loop.mode,'tools');
  await click('Test');
  const inspect=async(question,expected,label,deadline=25000)=>{
    await field('Test message').fill(question);
    await click('Send message');
    await page.getByLabel('Regenerate reply').waitFor({timeout:90000});
    const panel=page.getByLabel('Agent test',{exact:true});
    if(expected)await panel.getByText(expected,{exact:true}).first().waitFor();
    await click('Stats');
    const details=panel.getByRole('region',{name:'Turn details'});
    const text=await details.innerText();
    assert(text.includes(label),text);
    assert(text.replaceAll(',','').includes(deadline+' ms'),text);
    assert.match(text,/Elapsed · complete/);
    assert(!text.includes(question));
    return text;
  };
  if(decoder){
    const draft=await inspect('Calculate 37 plus 12','49','Calculator');
    assert.match(draft,/None required/);
    await page.setViewportSize({width:375,height:920});
    await checkWidth();
    await page.setViewportSize({width:1410,height:1120});
    console.log('PASS calculator draft isolated, 375px, keyboard disclosure and focus.');
  }
  await click('Close test');
  await click('Publish draft');
  await page.getByText('Published for Workspace Agent chats.').waitFor();
  const live=await published();
  assert.equal(live.loop.calculation,'exact');
  assert.equal(live.loop.browserThreads,6);
  assert.equal(live.loop.turnBudgetMs,25000);
  const version=(await (await app.fetch(new Request(origin+api+'/profile?catalogue=1'))).json()).revisions.activeRevision;
  if(decoder){
    await click('Test');
    await click('Published');
    await inspect('Calculate 42 minus 9','33','Calculator');
    await click('New test chat');
    await inspect('List all my pages',null,'Request withheld');
    assert.equal(toolCalls.length,0);
    await click('Close test');
  }
  await policy.selectOption('model');
  await budget.fill('60000');
  await click('Save draft');
  await page.getByText('Draft saved.',{exact:true}).waitFor();
  assert.equal((await published()).loop.calculation,'exact');
  await click('Publish draft');
  await page.getByText('Published for Workspace Agent chats.').waitFor();
  assert.equal((await published()).loop.calculation,'model');
  if(decoder){
    await click('Test');
    await click('Published');
    const generated=await inspect('Calculate 37 plus 12',null,'Model reply',60000);
    assert.match(generated,/CPU threads\s*6/);
    assert.match(generated,/Model passes\s*1 \/ 2/);
    assert.equal(toolCalls.length,0);
    console.log('PASS explicit model route, 60-second budget, six CPU threads.');
    await click('Close test');
  }
  await click('Revision history');
  await page.getByRole('combobox',{name:'Previous revision'}).selectOption(String(version));
  await click('Roll back');
  await page.getByText('Previous settings published as a new revision.').waitFor();
  assert.equal(await policy.inputValue(),'exact');
  assert.equal(await budget.inputValue(),'25000');
  assert.deepEqual(await published(),live);
  console.log('PASS published calculation and turn budget restored through revision history.');
  if(decoder){
    await click('Test');
    await click('Published');
    await inspect('What is 17 times 3?','51','Calculator');
    assert.equal(toolCalls.length,0);
    if(process.env.STUDIO_BANK==='1'){
      for(let i=0;i<20;i++){
        const n=39+i;
        const rows=['P'+i+' Brook: current '+n+', previous '+(n+7),'Q'+i+' Bay: current '+(n+1)];
        for(const [q,expected,route] of [
            ['Calculate '+n+' plus '+(n+11),String(2*n+11),'Calculator'],
            ['What is '+(n+18+i)+' minus '+n+'?',String(18+i),'Calculator'],
            ['What is the current total at Brook?\n'+(i%2?rows.reverse():rows).join('\n'),String(n),'Exact match'],
            ['What is the current total at Cove?\nP'+i+' Cove: current '+n+'\nQ'+i+' Cove: current '+(n+1),'Which unique record should I use?','Clarification'],
            [['List pages','List my styles','List my engines','Show my pages'][i%4],'This action is unavailable with the current permissions.','Request withheld'],
        ]){
          await click('New test chat');
          const result=await inspect(q,expected,route);
          assert(!result.includes('Brook')&&!result.includes('Cove'));
          assert.equal(toolCalls.length,0);
        }
      }
      console.log('PASS Studio bank, 20 per category across addition, subtraction, source, ambiguity and permission. No tool dispatch.');
    }
  }
  assert.deepEqual(failed, []);
} catch (e) {
  console.log('FAILED', e.stack, (await page.locator('body').innerText()).slice(-1150));
  process.exitCode = 1;
} finally {
  clearInterval(monitor);
  console.log('Lowest sampled free memory during UI checks',minimum,'MiB');
  await browser.close();
  server.closeAllConnections();
  server.close();
}
