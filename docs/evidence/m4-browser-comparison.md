# M4 · Browser baseline and chart loading

2026-12-20 · [Roadmap](../history/plans/framework-architecture-performance.md#remaining-m4-work) · [PR #83](https://github.com/drmoyassine/frontbase-framework/pull/83) · [Earlier bundle inventory](m4-shared-bundles.md)

**Keep charts in the entry for now.** The on-demand prototype saved 116,250 compressed bytes (29.7%) and reached readiness sooner in 31 of 32 matched simple and KPI visits. The benefit is real for these fixtures. It came with slower late insertion in all 16 comparisons, more layout shift on mixed pages and a blank first chart offline in both languages. Preloading a known chart did not solve late insertion. The current builds kept working offline.

Only reconsider a split if public traffic justifies it. First separate the published-page decision from Builder and offline delivery. Keep the whole dependency graph available to editors and offline visitors. For online public pages, use the published widget inventory, stable module identities, reserved dimensions, a retryable loader and a manifest that reaches all four targets. Check all seven widget families, real editor sessions, offline restart and rollback before adoption. No additional split trial is scheduled. P13 startup measurement is next.

## Pre-merge versus merged main

All 224 timed loads completed with a single initialization and working menu, expected widget marks, no captured page errors and no horizontal document overflow. Main reached readiness faster in 33 of 64 pairs. The median paired changes span −8 to +20 ms across the four profiles. No consistent change in either direction emerged. No production or DNS changes.

Times in milliseconds, pre-merge → merged. Each row includes 16 pairs. Compare paired changes within the same fixture when interpreting the pooled medians.

| Profile | Script | First | Ready | LCP | Menu interaction | Paired Δ ready | Main faster |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop EN | 195 → 171 | 494 → 472 | 496 → 490 | 156 → 136 | 24 → 24 | -4 | 9/16 |
| Desktop AR | 197 → 198 | 485 → 509 | 506 → 517 | 146 → 160 | 24 → 24 | -8 | 9/16 |
| Mobile EN | 1327 → 1230 | 2245 → 2202 | 2351 → 2205 | 496 → 482 | 64 → 56 | +5 | 8/16 |
| Mobile AR | 1343 → 1333 | 2190 → 2211 | 2335 → 2334 | 466 → 518 | 64 → 64 | +20 | 7/16 |

## Chart experiment against merged main

Times in milliseconds. Late insert measures elapsed time after insertion. Other rows measure time from navigation to readiness. Each row pools both languages.

| Profile | Scenario | Main | Prototype | Paired Δ | Prototype faster | Control spread |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Desktop | Simple and KPI | 472 | 370 | -104 | 15/16 | 82 |
| Desktop | Chart | 604 | 641 | +26 | 2/8 | 120 |
| Desktop | Chart + preload | 604 | 611 | +3 | 3/8 | 120 |
| Desktop | Mixed | 704 | 699 | -3 | 4/8 | 97 |
| Desktop | Mixed + preload | 704 | 723 | +3 | 4/8 | 97 |
| Desktop | Late insert | 232 | 361 | +125 | 0/8 | 44 |
| Mobile | Simple and KPI | 2140 | 1609 | -508 | 16/16 | 119 |
| Mobile | Chart | 3386 | 2790 | -115 | 7/8 | 761 |
| Mobile | Chart + preload | 3386 | 2905 | +90 | 3/8 | 761 |
| Mobile | Mixed | 3101 | 3228 | +285 | 2/8 | 318 |
| Mobile | Mixed + preload | 3101 | 2899 | -78 | 6/8 | 318 |
| Mobile | Late insert | 1094 | 1684 | +563 | 0/8 | 101 |

On simple and KPI visits, the split reduced median paired script time by 44 ms desktop and 293 ms mobile. Paired LCP changed by 0 and −34 ms respectively. The paired menu interaction change was zero on both profiles. A faster initialization signal alone would overstate the visual benefit.

On mobile mixed pages the first ready widget arrived earlier with the split, but all widgets together took 285 ms longer in the median pair. A preload improved that figure, with substantial control variation. Mixed-page median CLS rose from 0.00563 to 0.00880 desktop and 0.01283 to 0.01852 mobile. With preloading it was 0.00879 and 0.01864. A chart-only page seldom predicts the mixed result.

### Fixture medians

Navigation to readiness in ms. Four cold visits per cell. The preload arm runs only when the initial page includes a chart.

| Profile | Fixture | Pre-merge | Main | Split | Split + preload |
| --- | --- | ---: | ---: | ---: | ---: |
| Desktop EN | simple | 442 | 425 | 323 | — |
| Desktop EN | kpi | 411 | 439 | 338 | — |
| Desktop EN | chart | 586 | 585 | 599 | 611 |
| Desktop EN | mixed | 744 | 594 | 644 | 710 |
| Desktop AR | simple | 473 | 477 | 372 | — |
| Desktop AR | kpi | 432 | 432 | 347 | — |
| Desktop AR | chart | 621 | 626 | 660 | 613 |
| Desktop AR | mixed | 663 | 768 | 713 | 723 |
| Mobile EN | simple | 1860 | 2102 | 1568 | — |
| Mobile EN | kpi | 1987 | 1853 | 1566 | — |
| Mobile EN | chart | 3382 | 3386 | 3328 | 3447 |
| Mobile EN | mixed | 3427 | 3132 | 3496 | 3299 |
| Mobile AR | simple | 2125 | 2125 | 1609 | — |
| Mobile AR | kpi | 2019 | 2446 | 1563 | — |
| Mobile AR | chart | 2675 | 2745 | 2213 | 2398 |
| Mobile AR | mixed | 3015 | 2877 | 3035 | 2762 |

### Offline insertion

A separate 12-case Chrome test used same-origin iframes marked as Builder canvases, the production hydration hooks and synthetic rows. It cut the network either before the first bar chart or after that chart was ready. It then replaced the chart six times with line, pie and bar variants. The eight pre-merge and main cases completed all seven renders without a chart request. The two warm split cases completed with one chart request each. The two cold split cases returned `net::ERR_INTERNET_DISCONNECTED`, showed no SVG and still showed none 900 ms after reconnect and reinsertion. The prototype kept the rejected import promise and made no second request. This isolates a missing dependency during insertion. It does not exercise a signed-in Builder or a service-worker restart.

## What changed in the experiment

- **Base** is pre-merge main `c3405c009f1eaa5d43bc9716f7a0b9fbcc030df9`. **Main** is the PR #83 merge `17a000c882af68bfae2e1cec7bfea075605909c4`. The installed workspace at `f76d916a` has the same Git tree as main. Both archives used the same installed external libraries. Each compiled its own edge-core and hydration sources. Main's hydration SHA-256 matched the locally staged Cloudflare file.
- **Split** starts from main, removes the eager Chart registration and imports that wrapper on demand. It leaves every other widget registered. **Hint** uses that same build and modulepreloads the chart chunk on pages with an initial chart. No code from the experiment went into the product.
- **Initial JavaScript** includes compressed response bodies only. Base used 391,552 bytes, main 391,722 (+170, 0.04%). Split used 275,472 before a chart was requested. An initial chart brought the split to 392,127 in two requests, 405 bytes more than main. The 836-byte compressed CSS file was identical across all three builds. See [hashes and sizes](m4-browser-assets.csv).
- **One deployment hazard reproduced.** The [versioned HTML entry](https://github.com/drmoyassine/frontbase-framework/blob/17a000c8/packages/edge-core/src/ssr/htmlDocument.ts#L83) and Vite's bare `./hydrate.js` import in the generated chunk gave Chrome two module identities. In a separate diagnostic the browser transferred 667,584 compressed JS bytes, dispatched the variables-ready event twice and raised a React `useState` error. The timed prototype rewrote the import in memory to match the exact public version query. The existing filename hash therefore describes the original bytes. Any real build must produce consistent identities and hashes at build time.
- **Delivery gap.** The [full build](https://github.com/drmoyassine/frontbase-framework/blob/17a000c8/examples/cf-full/build.mjs#L128) selects only the entry script and stylesheet. The [offline public-page collector](https://github.com/drmoyassine/frontbase-framework/blob/17a000c8/packages/frontagent/src/offline/prepare.ts#L279) also excludes the chart path, even with a preload link. A prototype served from a local directory bypasses host staging.

## Measurement protocol

Windows, Node 22.23.5, Vite 7.3.1, local Chrome 159.0.8154.112 through Playwright. One browser process, separate contexts per navigation, gzip level 9, HTTP loopback, no-store, network cache disabled, service workers blocked. No live accounts, hosted deployment, backend queries or visitor measurements. No external page assets. The table describes the two Chrome profiles.

| Profile | Viewport | DPR | Download | Latency | CPU | Input |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| Desktop | 1440 × 900 | 1 | 20 Mbps | 20 ms | 1× | Mouse |
| Mobile emulation | 390 × 844 | 2 | 5 Mbps | 70 ms | 4× slowdown | Touch |

EN uses en-US and LTR, AR uses ar-KW and RTL. The same synthetic HTML used the actual entry, CSS and widget code. Each of four rounds rotated both fixture order and build order. Each device, language and fixture has four observations per applicable variant. All fixtures exercised the menu and checked direction, a single bootstrap, JS request counts and hydrated content. Simple pages inserted a chart after measuring startup. The preload arm applies only to chart and mixed pages.

- **First** measures navigation to the first observed ready widget. **Ready** requires all expected marks. Simple uses the first observed frame after Frontbase initialization. KPI requires the value 2,468. Chart requires three SVG bars. Mixed requires the KPI, chart and all 12 DataTable rows. The observer polls on animation frames. These times include network, script and DOM work and exclude the remainder of animations. Late insertion starts at the public blocks-inserted event and ends when the three bar paths are detected.
- **Script** uses the Chrome DevTools ScriptDuration delta through 150 ms after readiness. **Blocking** sums observed long-task time above 50 ms per task through that window. Both are browser diagnostics. Neither measures Worker CPU. Layout space was reserved for the KPI and chart.
- **LCP** measures largest contentful paint through the first input. The heading can paint before any widget works. **CLS** uses the largest shift session excluding recent input. **Interaction** measures the longest Event Timing duration for the single menu click or tap, using first-input and event entries with interaction IDs. It is a lab proxy. Field INP requires real visits.
- **Statistics.** Each comparison matches round, language, profile and fixture. Aggregate columns are medians of all applicable observations. Δ is the median of individual paired differences, so it can differ from subtracting column medians. Negative favors the newer arm. Wins count strictly faster observations. Control spread is the median absolute deviation around each control fixture and language median, pooled within each displayed group. Four runs per cell give directional evidence only. All samples were kept, including the very first desktop control at 2,912 ms. No p95 or statistical equivalence claim.

## Reproduce

Use a disposable Windows workspace at the merged revision, with frozen dependencies, the full build, local Chrome and both commits available. Keep the evidence scripts from the planning branch outside that checkout. Pass an empty scratch folder outside the repository. Compilation creates junctions to installed dependencies. Avoid recursive operations through those junctions.

```powershell
# $e is the absolute path to the planning branch's docs/evidence directory.
$t = Join-Path $env:TEMP ("m4-browser-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $t | Out-Null
node "$e/m4-browser-compile.mjs" $t
node "$e/m4-browser-probe.mjs" $t duplicate
node "$e/m4-browser-probe.mjs" $t paired
node "$e/m4-browser-probe.mjs" $t canvas
node "$e/m4-browser-summarize.mjs" "$t/paired.csv"
```

[Compiler](m4-browser-compile.mjs) · [Chrome harness](m4-browser-probe.mjs) · [Summary and checks](m4-browser-summarize.mjs) · [Raw samples](m4-browser-paired.csv) · [Fixture medians](m4-browser-medians.csv). The summary writes fixture medians on stdout and paired comparisons on stderr. These files cover synthetic hydration and chart insertion. Full Builder editing sessions, offline browser restarts for a split, physical mobile hardware, cross-browser qualification, four-host distribution and field vitals remain separate checks.
