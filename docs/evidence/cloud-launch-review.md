# Cloud launch review · 31 December 2026

[PR #103](https://github.com/drmoyassine/frontbase-framework/pull/103) merged as `6a61d223` after all [14 PR jobs](https://github.com/drmoyassine/frontbase-framework/actions/runs/53032653017) passed. The [post-merge run](https://github.com/drmoyassine/frontbase-framework/actions/runs/53034443380) also passed. The merge contains tests and documentation. It did not deploy the public site.

This review covers public entry points and published evidence. The new checks used anonymous GETs and a fresh headless Chromium context. No customer session, live signup, password reset, payment, tenant mutation or production deployment was needed. The automated test accounts in the linked earlier reports were disposable.

## Public checks

| Surface | Observation | Follow-up |
| --- | --- | --- |
| Entry points | `frontbase.app`, `www.frontbase.app` and `frontbase.app/signup` returned 302 to `https://app.frontbase.dev/admin/signup`. The login and signup shells returned 200. The rendered form shows the fixed `.frontbase.app` suffix. A random unused test host returned 404. | Keep registration on this namespace. Run the two-owner journey again for the actual pilot build. |
| Marketing | `www.frontbase.dev` returned 308 and preserved the path and query on a pricing probe. Robots and sitemap returned 200. All 15 sitemap URLs returned 200 with one H1 and a canonical tag. The homepage, pricing, terms and privacy included social image tags. The SVG returned 200. Eleven industry pages lacked a social image tag. The favicon returned 404. | Check rendered social previews. Fix the favicon and add metadata where those pages will be promoted. |
| Documentation | Docs, roadmap, changelog, source and self-host routes redirected to the corresponding public GitHub paths. Support redirected to GitHub Issues. Direct `/contact` and `/demo` probes returned 404. The homepage embeds the demo at `/example-preview`. | Give customers a private support path. Link directly to the working sample or homepage until any standalone routes exist. |
| Interaction | The main CTA and signup button fit at 320, 390, 768, 1,280 and 1,440 CSS pixels with zero horizontal overflow on both pages. The first immediate toggle timed out waiting for Reset. After allowing the layout to settle, editing the heading, previewing, returning to edit and resetting passed at all five widths with both shorter and longer text. | Recheck rapid taps on the candidate. Width emulation leaves physical phone testing open. |
| Browser diagnostics | The homepage and sample CSP blocked a Cloudflare Insights script. The sandboxed sample produced a service-worker access warning when service workers were explicitly blocked. Normal browser settings did not reproduce that exception. The signed-out console returned 401 for the current-user lookup and still rendered signup. | Confirm measurement with a synthetic sequence. Remove unused injection or use reviewed first-party events. Preserve iframe sandboxing and CSP. |
| Commercial copy | Signup says “free forever”. Pricing describes Free, Basic at $1.99/month and Pro at $29/month with checkout still under verification. The anonymous catalog request returned 401. Preview privacy and terms pages returned 200. | Compare actual signed-in entitlements and checkout entry points with the owner-approved offer. No paid checkout, legal sign-off or inbox placement is inferred from these pages. |
| Packages | All eleven names from the [publication receipt](npm-0.8.0-published.json) returned version 0.8.0 at the public npm latest endpoint. | This was a tag check. Use the existing receipt for archive integrity and starter installation. Verify each future candidate separately. |

## What counts as a successful publish

[Signup](../../packages/backend/src/api/routes/auth.ts) calls [ensureHomepage](../../packages/backend/src/api/pages-store.ts). A new workspace receives a public Home page before the owner edits it. Count the first user-initiated publication of a changed layout and its correct signed-out render. Exclude registration, starter seeding, editor preview and draft-only saves. Derive a changed flag internally and retain no page text or layout hash in analytics.

The [host policy](../../packages/backend/src/tenancy/host.ts) accepts 3–50 lowercase letters or digits with interior hyphens, excluding reserved names. Signup, availability and the [public gateway](../../examples/community-sites/worker.mjs) use the shared policy. The console also has [target validation](../../packages/console/src/lib/pageTargets.ts). Keep boundary and concurrent-claim tests on the checklist. Four characters is an example unless a new-claim policy is explicitly approved.

## Earlier evidence and limits

- [Public publishing](cloud-app-publishing.md) and [visual Builder](cloud-visual-qualification.md) verified two workspaces, isolation, drafts, updates and withdrawal. The live reset worked after repair, with both emails landing in spam. Billing used simulations. The visual runs required retries.
- [Project publishing](project-engine-publishing.md) supersedes the initial website management integration. A signed-in operator verified the isolated site project, engine and Builder path. The 15 pages stayed separate from the platform workspace.
- [Sustained concurrency](cloud-concurrency.md) passed 1,350 requests over 15 minutes 10 seconds with two owners and six requests per wave. The two latency misses occurred in shorter runs. This qualifies one load profile. Peak demand, independent adoption and a 72-hour watch remain open.

[Launch decision and next checks](../plans/cloud-public-launch.md)
