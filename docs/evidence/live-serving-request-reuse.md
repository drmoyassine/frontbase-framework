# Live serving · request-scoped reuse

29 December 2026. Review candidate. The experiment preserves fresh public records, publication changes, translations, credential checks and per-response form tickets. It does not change traffic policy.

## Budget and design

* Combine the active publication pointer and traffic configuration into one tenant-scoped read on eligible layout GETs. Keep the publication store's hash, generation, tenant and artifact verification. If the analytics query fails, serving reads the pointer independently.
* Resolve connected account configuration and the saved-view scope concurrently. Do not execute content queries until both succeed. Read the installation branding flag alongside page settings for ordinary document renders.
* On translated Supabase pages, batch the three record policies and translation storage identity. Cache this limited set, including absent values, in a read-only runner for one request. Policy and storage readers still perform schema checks. Re-read translation heads and live records. New requests start empty.
* Do not share HTML, cookies, credentials, analytics decisions or application records across requests. Cross-request parent caching is deferred until independent database edits and revocations can be invalidated reliably.

## Measurements and acceptance

A disposable live-layout SQLite program fixture used 20 ms of synthetic delay per settings, datasource and branding read, a warm-up and six serial measurements per variant. Ordered milliseconds were 160/168/173/174/175/176 before, 120/125/128/130/135/135 after combining the pointer and overlapping view configuration, and 92/94/99/103/111/113 after overlapping branding and batching localized settings. Conventional medians were 173.5, 129 and 101 ms. The fixture uses English and does not measure Supabase latency. Separate tests establish that three localization policies and storage require one settings query, including missing keys, tenant separation and immediate visibility of a deletion.

Reproduce functional checks with the backend build, backend test:live-layout, and packages/backend/test/visitor-traffic.mjs. Compare public responses on the same routes and languages, with a static control, recording edge location, headers, status, canonical metadata, live form rendering and version. Separate client time to headers, server elapsed time and provider CPU. Cold starts, edge location and traffic mix affect results. Do not extrapolate the simulated delay reduction to production.
