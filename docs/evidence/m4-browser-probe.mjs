// Run from the same workspace after building the three scratch bundles.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, readdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const { chromium } = createRequire(resolve('examples/cf-full/package.json'))('@playwright/test');
const [dir, mode = 'trial'] = process.argv.slice(2),
  assets = {},
  files = [];
assert(['trial', 'duplicate', 'paired', 'canvas'].includes(mode));
for (const name of ['base', 'main', 'split']) {
  const dist = join(dir, name + '-dist');
  assets[name] = new Map();
  for (const f of readdirSync(dist)) {
    let data = readFileSync(join(dist, f));
    if (mode !== 'duplicate' && name === 'split' && f.startsWith('Chart-')) {
      assert(data.toString().includes('"./hydrate.js"'));
      data = Buffer.from(data.toString().replace('"./hydrate.js"', '"./hydrate.js?v=20261215-inbox"'));
    }
    const gz = gzipSync(data, { level: 9 });
    assets[name].set(f, gz);
    files.push({
      name,
      f,
      raw: data.length,
      gzip: gz.length,
      sha256: createHash('sha256').update(data).digest('hex'),
    });
  }
}
const csv = (o) => Object.values(o).join(',') + '\n';
writeFileSync(
  join(dir, mode === 'duplicate' ? 'duplicate-assets.csv' : 'assets.csv'),
  csv(Object.keys(files[0])) + files.map(csv).join(''),
);
const rows = (ar) =>
  Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: (ar ? 'برنامج ' : 'Program ') + (i + 1) }));
function widget(type, id, ar) {
  const chart = type === 'Chart',
    table = type === 'DataTable';
  const binding = {
    componentId: id,
    dataSourceId: 'fixture',
    tableName: id,
    columnOverrides: {},
    pagination: { enabled: false, page: 1, pageSize: 12 },
    sorting: { enabled: false },
    filtering: { searchEnabled: false, filters: {} },
    ...(chart ? { chartConfig: { category: 'month', value: 'value' } } : {}),
  };
  const initialData = chart
    ? (ar ? ['يناير', 'فبراير', 'مارس'] : ['Jan', 'Feb', 'Mar']).map((category, i) => ({
        category,
        value: [23, 54, 31][i],
      }))
    : table
      ? rows(ar)
      : [{ count: 2468 }];
  const props = {
    componentId: id,
    mode: 'edge',
    binding,
    initialData,
    initialRows: initialData,
    height: '210px',
    title: ar ? 'الطلبات' : 'Applications',
  };
  return (
    '<div id="' +
    id +
    '" data-react-component="' +
    type +
    '" data-react-props=\'' +
    JSON.stringify(props) +
    "'></div>"
  );
}
function html(name, lang, kind, pre) {
  const ar = lang === 'ar',
    chart = ['chart', 'mixed'].includes(kind),
    kpi = ['kpi', 'mixed'].includes(kind);
  const keys = Array.from(assets[name].keys()),
    css = keys.find((f) => f.endsWith('.css'));
  const prefix = '/' + name + '/static/react/',
    entry = prefix + 'hydrate.js?v=20261215-inbox';
  const hints = keys.filter((f) => f.endsWith('.js') && f !== 'hydrate.js' && pre && chart);
  return (
    '<!doctype html><html lang="' +
    lang +
    '" dir="' +
    (ar ? 'rtl' : 'ltr') +
    '"><head>' +
    (mode === 'canvas' ? '<meta name="chimera-rendered-by" content="builder">' : '') +
    '<meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><link rel="modulepreload" href="' +
    entry +
    '">' +
    hints.map((f) => '<link rel=modulepreload href="' + prefix + f + '">').join('') +
    '<link rel=stylesheet href="' +
    prefix +
    css +
    '"><style>body{font:16px system-ui;max-width:1080px;margin:12px auto;padding-inline:12px}.hidden{display:none}button,button svg{height:44px;width:44px}header{height:48px}nav{position:absolute;background:white;z-index:10}h1{font-size:26px}#plot{min-height:300px}#kpi{min-height:135px}</style></head><body><header><button aria-label="Menu" data-fb-mobile-menu-toggle aria-expanded="false">☰</button><nav data-fb-mobile-menu class=hidden>' +
    (ar ? 'البرامج' : 'Programs') +
    '</nav></header><h1>' +
    (ar ? 'نظرة عامة على البرامج' : 'Program overview') +
    '</h1>' +
    (kpi ? widget('KPICard', 'kpi', ar) : '') +
    (chart ? widget('Chart', 'plot', ar) : '') +
    (kind === 'mixed' ? widget('DataTable', 'table', ar) : '') +
    '<footer>' +
    (ar ? 'البرامج المتاحة' : 'Available programs') +
    '</footer><script type=module src="' +
    entry +
    '"></script></body></html>'
  );
}
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const [, name, part, lang, kind, hint] = path.split('/');
  let gz, type;
  if (part === 'frame') {
    type = 'text/html;charset=utf-8';
    gz = gzipSync(
      '<iframe width=800 height=600 src="/' + name + '/page/' + lang + '/simple/no"></iframe>',
    );
  } else if (part === 'page') {
    type = 'text/html;charset=utf-8';
    gz = gzipSync(html(name, lang, kind, hint === 'yes'));
  } else if (part === 'static') {
    gz = assets[name]?.get(kind);
    type = kind.endsWith('.js') ? 'text/javascript' : 'text/css';
  }
  if (!gz) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    'Content-Encoding': 'gzip',
    'Content-Length': gz.length,
    'Content-Type': type,
    'Cache-Control': 'no-store',
  });
  res.end(gz);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
});
console.log(browser.version(), files);
function observe() {
  const bench = (window.bench = {
    boot: 0,
    lcp: 0,
    cls: 0,
    inp: 0,
    long: 0,
    events: 0,
    usable: 0,
    first: 0,
  });
  let start = -Infinity,
    last = -Infinity,
    sum = 0;
  function on(type, cb) {
    if (PerformanceObserver.supportedEntryTypes.includes(type))
      new PerformanceObserver((list) => list.getEntries().forEach(cb)).observe({
        type,
        buffered: true,
        ...(type === 'event' ? { durationThreshold: 16 } : {}),
      });
  }
  on('largest-contentful-paint', (e) => (bench.lcp = e.startTime));
  on('layout-shift', (e) => {
    if (e.hadRecentInput) return;
    if (e.startTime - last >= 1000 || e.startTime - start >= 5000) {
      start = e.startTime;
      sum = 0;
    }
    last = e.startTime;
    sum += e.value;
    bench.cls = Math.max(bench.cls, sum);
  });
  on('longtask', (e) => (bench.long += Math.max(0, e.duration - 50)));
  const capture = (e) => {
    if (e.interactionId) {
      bench.inp = Math.max(bench.inp, e.duration);
      bench.events++;
    }
  };
  on('first-input', capture);
  on('event', capture);
  window.addEventListener('frontbase:variables-ready', () => {
    bench.boot++;
    bench.init = performance.now();
  });
  window.inspectReady = () => {
    const k = document.getElementById('kpi'),
      p = document.getElementById('plot'),
      t = document.getElementById('table');
    const tests = [];
    if (k) tests.push(/2\D?468/.test(k.textContent.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))));
    if (p) tests.push(p.querySelectorAll('.recharts-bar-rectangle path').length === 3);
    if (t) tests.push(t.querySelectorAll('tbody tr').length === 12);
    if (bench.boot && (!tests.length || tests.some(Boolean))) bench.first ||= performance.now();
    if (bench.boot && tests.every(Boolean)) bench.usable ||= performance.now();
    return !!bench.usable;
  };
  document.addEventListener('DOMContentLoaded', () => {
    function check() {
      if (!window.inspectReady()) requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  });
}
const round = (x) => Math.round(x * 100) / 100;
async function sample(r, device, lang, kind, variant) {
  const mobile = device === 'mobile',
    name = variant === 'hint' ? 'split' : variant;
  const context = await browser.newContext({
    serviceWorkers: 'block',
    locale: lang === 'ar' ? 'ar-KW' : 'en-US',
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
  });
  try {
    const page = await context.newPage(),
      cdp = await context.newCDPSession(page),
      errors = [];
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: mobile ? 70 : 20,
      downloadThroughput: (mobile ? 5 : 20) * 125000,
      uploadThroughput: 250000,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: mobile ? 4 : 1 });
    await cdp.send('Performance.enable');
    page.on('pageerror', (err) => errors.push(String(err).slice(0, 150)));
    page.on('response', (res) => {
      if (!res.ok()) errors.push([res.status(), res.url()]);
    });
    page.on('request', (req) => {
      if (!req.url().startsWith(origin + '/')) errors.push(req.url());
    });
    await page.addInitScript(observe);
    const script = async () =>
      (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration').value *
      1000;
    const initial = await script();
    await page.goto(
      origin + '/' + name + '/page/' + lang + '/' + kind + '/' + (variant === 'hint' ? 'yes' : 'no'),
    );
    try {
      await page.waitForFunction(() => window.bench.usable, null, { timeout: 15000 });
    } catch (e) {
      console.log(
        'READINESS',
        device,
        lang,
        kind,
        variant,
        errors,
        await page.evaluate(() => [
          window.bench,
          document.body.innerText.slice(0, 170),
          document.querySelectorAll('.recharts-bar-rectangle').length,
          document.querySelectorAll('tbody tr').length,
        ]),
      );
      throw e;
    }
    await page.waitForTimeout(150);
    const ms = round((await script()) - initial);
    const data = await page.evaluate(() => ({
      ...window.bench,
      dir: document.dir,
      overflow: document.documentElement.scrollWidth - innerWidth,
      assets: performance
        .getEntriesByType('resource')
        .filter((e) => e.name.includes('.js'))
        .map((e) => [e.name, e.encodedBodySize, e.decodedBodySize]),
    }));
    assert.equal(data.dir, lang === 'ar' ? 'rtl' : 'ltr');
    if (mode === 'duplicate') {
      console.log('Duplicate probe', data, errors);
      return;
    }
    assert.equal(data.boot, 1);
    assert(data.assets.every((a) => a[1] > 0));
    assert.equal(
      data.assets.length,
      ['split', 'hint'].includes(variant) && ['chart', 'mixed'].includes(kind) ? 2 : 1,
    );
    if (!data.lcp) await page.waitForFunction(() => window.bench.lcp > 0, null, { timeout: 8000 });
    const button = page.locator('[data-fb-mobile-menu-toggle]');
    if (mobile) await button.tap();
    else await button.click();
    await page.waitForFunction(() => document.querySelector('nav').offsetHeight > 0, null, {
      timeout: 5000,
    });
    await page.waitForTimeout(120);
    const last = await page.evaluate(() => window.bench);
    assert(last.lcp > 0);
    assert(last.events > 0, 'Missing interaction timing');
    let late = '';
    if (kind === 'simple') {
      await page.evaluate(
        (markup) => {
          const host = document.createElement('section');
          document.body.append(host);
          host.innerHTML = markup;
          window.started = performance.now();
          window.dispatchEvent(new CustomEvent('frontbase:blocks-inserted', { detail: { root: host } }));
        },
        widget('Chart', 'plot', lang === 'ar'),
      );
      await page.waitForFunction(
        () => document.querySelectorAll('#plot .recharts-bar-rectangle path').length === 3,
        null,
        { timeout: 6000 },
      );
      late = round(await page.evaluate(() => performance.now() - window.started));
      assert.equal(await page.evaluate(() => window.bench.boot), 1);
    }
    assert.deepEqual(errors, []);
    const record = {
      r,
      device,
      lang,
      kind,
      variant,
      requests: data.assets.length,
      gzip: data.assets.reduce((s, v) => s + v[1], 0),
      raw: data.assets.reduce((s, v) => s + v[2], 0),
      scriptMs: ms,
      initMs: round(data.init),
      firstMs: round(data.first),
      readyMs: round(data.usable),
      lcpMs: round(last.lcp),
      cls: last.cls.toFixed(5),
      interactionMs: last.inp,
      blockingMs: round(data.long),
      overflow: data.overflow,
      lateMs: late,
    };
    if (mode === 'trial') console.log(JSON.stringify(record));
    return record;
  } finally {
    await context.close();
  }
}
// Separate behavioral check. No network emulation in the online phase.
async function canvas(lang, name, condition) {
  const ctx = await browser.newContext({
    serviceWorkers: 'block',
    locale: lang === 'ar' ? 'ar-KW' : 'en-US',
  });
  try {
    const page = await ctx.newPage(),
      errors = [],
      misses = [],
      requests = [];
    page.on('pageerror', (err) => errors.push(String(err).slice(0, 120)));
    page.on('requestfailed', (req) => misses.push([req.url(), req.failure().errorText]));
    page.on('request', (req) => {
      assert(req.url().startsWith(origin + '/'));
      if (req.url().includes('Chart-')) requests.push(req.url());
    });
    await page.addInitScript(observe);
    await page.goto(origin + '/' + name + '/frame/' + lang);
    const frame = page.frames()[1];
    await frame.waitForFunction(() => window.bench.boot === 1);
    assert.equal(
      await frame.evaluate(() => document.querySelector('meta[name="chimera-rendered-by"]').content),
      'builder',
    );
    assert.equal(requests.length, 0);
    const insert = async (type) => {
      const id = 'plot';
      const markup = widget('Chart', id, lang === 'ar');
      await frame.evaluate(
        ({ markup, type }) => {
          const old = document.querySelector('section');
          const send = (kind, root) =>
            window.dispatchEvent(new CustomEvent('frontbase:blocks-' + kind, { detail: { root } }));
          if (old) {
            send('removing', old);
            old.remove();
          }
          const host = document.createElement('section');
          host.innerHTML = markup;
          const el = host.firstElementChild;
          const cfg = JSON.parse(el.dataset.reactProps);
          el.dataset.reactProps = JSON.stringify({ ...cfg, chartType: type });
          document.body.append(host);
          send('inserted', host);
        },
        { markup, type },
      );
    };
    const marks = {
      bar: '.recharts-bar-rectangle path',
      line: '.recharts-line-curve',
      pie: '.recharts-pie-sector path',
    };
    const ready = async (type) =>
      frame.waitForFunction(
        ([selector, n]) => document.querySelectorAll('#plot ' + selector).length === n,
        [marks[type], type === 'line' ? 1 : 3],
        { timeout: 7000 },
      );
    const cold = condition === 'before';
    if (cold) await ctx.setOffline(true);
    await insert('bar');
    if (cold && name === 'split') {
      if (!misses.length)
        await page
          .waitForEvent('requestfailed', {
            predicate: (req) => req.url().includes('Chart-'),
            timeout: 2000,
          })
          .catch(() => {});
      assert.equal(misses.length, 1);
      assert(misses[0][0].includes('Chart-') && misses[0][1].includes('INTERNET_DISCONNECTED'));
      assert.equal(await frame.locator('#plot svg').count(), 0);
      await ctx.setOffline(false);
      await insert('bar');
      await page.waitForTimeout(900);
      assert.equal(await frame.locator('#plot svg').count(), 0);
      console.log(
        lang,
        name,
        condition,
        'blocked before first chart and still blank on retry',
        misses[0][1],
        requests.length,
      );
      return;
    }
    await ready('bar');
    if (!cold) await ctx.setOffline(true);
    for (const type of ['line', 'pie', 'bar', 'line', 'pie', 'bar']) {
      await insert(type);
      await ready(type);
      assert.equal(await frame.locator('#plot .recharts-wrapper').count(), 1);
    }
    assert.equal(requests.length, name === 'split' ? 1 : 0);
    assert.equal(await frame.evaluate(() => window.bench.boot), 1);
    assert.deepEqual(errors, []);
    assert.deepEqual(misses, []);
    console.log(lang, name, condition, '7 charts OK', requests.length);
  } finally {
    await ctx.close();
  }
}
const output = join(dir, mode + '.csv');
try {
  if (mode === 'canvas') {
    for (const lang of ['en', 'ar'])
      for (const name of ['base', 'main', 'split'])
        for (const when of ['after', 'before']) await canvas(lang, name, when);
  } else if (mode === 'duplicate') {
    await sample(0, 'desktop', 'en', 'chart', 'split');
  } else {
    const orders = [
      ['base', 'main', 'hint', 'split'],
      ['main', 'split', 'base', 'hint'],
      ['split', 'hint', 'main', 'base'],
      ['hint', 'base', 'split', 'main'],
    ];
    const cases = ['desktop', 'mobile'].flatMap((d) =>
      ['en', 'ar'].flatMap((l) => ['simple', 'kpi', 'chart', 'mixed'].map((k) => [d, l, k])),
    );
    const resume =
      process.argv[4] === 'resume' ? readFileSync(output, 'utf8').trim().split('\n').slice(1) : [];
    let i = 0;
    for (let r = 0; r < (mode === 'trial' ? 1 : 4); r++) {
      for (let j = 0; j < cases.length; j++) {
        const [device, lang, kind] = cases[(j + r * 5) % cases.length];
        for (const variant of orders[(r + ((j + r * 5) % cases.length)) % 4].filter(
          (v) => !(v === 'hint' && ['simple', 'kpi'].includes(kind)),
        )) {
          if (
            mode === 'trial' &&
            !((device === 'desktop' && lang === 'en') || (device === 'mobile' && lang === 'ar'))
          )
            continue;
          if (i < resume.length) {
            assert(resume[i++].startsWith([r + 1, device, lang, kind, variant, ''].join(',')));
            continue;
          }
          if (mode === 'trial') console.log(device, lang, kind, variant);
          const row = await sample(r + 1, device, lang, kind, variant);
          if (!i) writeFileSync(output, csv(Object.keys(row)));
          appendFileSync(output, csv(row));
          if (++i % 14 === 0) console.log(i, device, lang, kind);
        }
      }
    }
  }
} finally {
  await browser.close();
  server.close();
}
