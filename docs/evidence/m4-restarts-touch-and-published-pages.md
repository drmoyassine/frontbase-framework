# M4 item 9 · Browser restarts, physical touch and published layouts

2026-12-20 · [Planning branch snapshot](https://github.com/drmoyassine/frontbase-framework/commit/f32a4c0c76c8cace29279e3058175fbc53d3cecf) including the [cold unlock repair](m4-cold-language-and-browsers.md). This pass uses local Windows browser processes and isolated CMS publications. All accounts and records are synthetic. No Study-in-USA deployment, DNS, billing, hosted data or visitor submissions were involved.

## Editor recovery

Use the [same fixture and passphrase preparation](m4-cold-language-and-browsers.md#isolated-browser-protocol) with one fresh persistent browser profile per language and engine. Use the opposite browser preference for each page. Verify 12 eligible rows in both DataTable and Repeater and exclude the thirteenth row. Edit the heading offline with its page title expression intact and wait for the device-save acknowledgement. Confirm that the server layout is unchanged.

Close the entire persistent context and require the first browser to disconnect. Start another browser instance with the same profile, no injected browser storage and the same loopback URL. Keep the origin unavailable through the passphrase unlock. The original tab received a simulated offline event and offline navigator flag. The test server dropped sockets throughout the outage. The new process had no navigator override. WebKit used a temporary loopback TLS certificate. No Playwright network offline switch was used.

Check the resolved heading, document language, computed direction, translated inert inquiry hint and absence of live rows. Reconnect, sign in again with the original account, reload the editor and require one successful PUT. Deep compare the server layout against the original with only the heading edit applied. Reload and verify both sets of 12 records, no excluded row, correct heading and direction, and no second PUT. This tests a browser restart with the server process retained. A machine reboot, crash recovery and profile erasure are outside this protocol.

| Browser on Windows | EN restart | AR restart | Published checks |
| --- | --- | --- | ---: |
| Chrome 159.0.8154.112 | Pass | Pass | 20/20 |
| Edge 159.0.4402.72 | Pass | Pass | 8/8 |
| Firefox 153.0 | Pass | Pass | 8/8 |
| Playwright WebKit 26.5 | Pass | Pass | 8/8 |

All eight restarts passed. Chrome, Edge and Firefox used HTTP on loopback. Each WebKit run used a single temporary HTTPS origin across both processes. The known virtual render POST on initial settings-to-Builder navigation still returned 404 before the successful server render, as in the previous pass. Keep that extra request in the backlog. The fixture also lacked a favicon. WebKit reported an interrupted session request during the English reload after a confirmed save. The reloaded editor still passed the authorization, data and direction checks. No access or renderer change was needed. This pass used the previously built and checked local packages with Node 26.7.0. Product code was unchanged. The full workspace build, checks and mutation suites were not repeated.

## Physical input

The Windows HID touchscreen and the separate Chrome test windows reported ten available contact points. The operator used a finger on the actual controls. The test required a trusted pointer-down event with pointer type touch on each target and verified the resulting state. These runs launched without Playwright touch emulation. A separate simulated Arabic Save trial checked the fixture first and is excluded.

- On the published English page, tapping Application displayed Application details. On Arabic, tapping التقديم displayed طلب الالتحاق. The first fixture tried to switch publications with just the old hash. The [store](../../packages/backend/src/api/live-layout-publication.ts) requires the expected pointer including generation and rejected the switch. The Arabic result comes from an independent publication with its own origin. Neither tab submitted a form.
- In each language the operator tapped Save in an isolated offline Builder window. After the local acknowledgement there were zero PUTs and the old server layout was intact. Restoring connectivity produced exactly one PUT, the expected bound edit and all 12 rows in both components on reload.
- The touch check covers activation and save on this PC. Narrow screens below use emulation. No iOS Safari or Android hardware claim.

## Published pages

[44 observations](m4-published-browser.csv) cover two independent loopback Institution publications at `/first/` and `/ar/first/`. Each contains localized fixture copy, program contact tabs with an inquiry form and two text panels, a heading bound to the page title, a directory detail binding, a Repeater, a Saved View table and 80 additional text nodes. This tests rendering and interaction. Translation inventory and the other five Study-in-USA layouts are outside the sample.

The local CMS used in-memory settings and a SQLite datasource with 12 included programs and one out of scope. HTML and the hydration bundle used gzip and no-store. A deterministic 1360 × 360 PNG and a shared 360 × 164 PNG on the 12 cards exercised image loading and decoding. The media weight is synthetic. Alternate language and viewport order and use a fresh context per visit. Chrome ran five times per group after a four-visit pilot. The other engines ran twice per group.

Each visit checked language and direction, no horizontal overflow before or after interaction, a visible localized Application panel on mouse click or emulated tap, a return to Inquiry via ArrowLeft in English or ArrowRight in Arabic, and the inquiry action URL. Each verified 12 eligible labels in both components, no excluded row, and successful image loads. There were no recorded page exceptions, HTTP errors or non-GET requests. No buttons that send inquiries were exercised.

### Chrome lab medians

Times are milliseconds from navigation except the two durations at right. HTML and image columns are transfer bytes. Script transfer was 393,237 bytes. Event is the longest qualifying interaction duration per visit. Fractions indicate available measurements.

| Width | Language | HTML | Images | Script response end | Variables | 12 table rows | LCP | Pointer to visible panel | Event |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1440 | EN | 13404 | 478703 | 322.5 | 912.4 | 981.9 | 376 | 6.6 | 32 |
| 1440 | AR | 14165 | 478703 | 256.3 | 648.9 | 721.8 | 324 | 8.2 | 32 |
| 390 | EN | 13402 | 530937 | 185.9 | 550.2 | 614.7 | 260 | 8.0 | 40 |
| 390 | AR | 14160 | 530937 | 242.8 | 653.6 | 714.7 | 304 | 9.8 | 40 |
The variables marker precedes the 12-row observation in the Chrome medians. The functional checks waited for the marker, table, image and 220 ms before activating a tab. Pointer latency ends when the visible panel is observed in the DOM, which can precede paint. The short Chrome windows recorded zero unexpected layout shift. Blank transfer and timing values denote unavailable measurements. A zero shift outside Chrome may reflect missing observer support. Field INP and full-session CLS remain unmeasured.

### What the startup event measures

In 12 additional Chrome visits (three per group), call the Application tab's click method synchronously inside a listener registered before navigation for `frontbase:variables-ready`, again in a queued microtask and again at the next animation frame. Read aria-selected and panel visibility after each call. The synchronous call selected the panel in 0/12 visits. The microtask succeeded in 12/12 and the frame check retained the selection. This matches [the startup sequence](../../packages/hydrate/src/entry.tsx), which registers delegated actions later in the same initialization call. A synthetic synchronous click in the listener is different from a user input delivered by the browser after the task completes.

Measured marker-to-microtask probe gaps in ms, including the first attempted click, were 67.4 / 7.3 / 5.8 desktop EN, 6.7 / 7.0 / 6.0 desktop AR, 4.2 / 6.6 / 4.5 narrow EN and 7.7 / 5.0 / 4.2 narrow AR. The 6.3 ms overall median describes this probe interval. It does not measure the exact installation time of a handler.

The first English desktop Chrome visit recorded 4,388 ms LCP, versus a 376 ms median. It is retained in the CSV and medians. Each browser started with English desktop, so startup cost and language are confounded on the first visit. This slow observation needs a separate first-visit control before any attribution.

Arabic variables readiness was earlier at desktop width and later at narrow width. The [prior comparison](m4-shared-descriptor.md#timing-and-scope) used different pages. This is a single build on a shared machine with concurrent testing. The Arabic performance difference remains unresolved. Do not infer an optimization or regression from the language medians. Keep the existing rendering path pending a matched comparison.

[Roadmap and safeguards](../history/plans/framework-architecture-performance.md#next-comparison).
