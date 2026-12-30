# Cloud publishing qualification · 30 December 2026

This record covers the managed, anonymous workspace page path. [Launch plan](../plans/cloud-public-launch.md) · [Gateway and rollback procedure](../../examples/community-sites/README.md).

## Finding and correction

The public Worker used a newly constructed request with the public URL but no explicit tenant Host. The bound renderer resolves tenants from Host under its own base domain. An isolated request for an unknown name without Host returned the generic HTML document. Supplying the matching internal URL and Host returned the renderer's workspace 404. The original live exception trace lacked a specific throwing line, so its exact origin remains undetermined.

A second check showed that an active workspace without a saved publication could fall through to the engine's bundled demo. The gateway now requires the public publication marker before returning successful HTML. It also removes the editor-only script, which initially produced a 404 on page reload. The public API restriction stays intact.

## Final live observations

| Check | Evidence |
| --- | --- |
| Registration | Apex, www and the signup path returned a fixed 302 to the console signup page. Two clean Chrome contexts registered disposable free workspaces. Both reached the dashboard, had a valid session and a public starter page. No console cookie applied to the public workspace URL. |
| Owner boundary | Each owner signed back in. In both directions the other owner's page read, layout edit, publish and unpublish were denied. The target page stayed unchanged. |
| Publish | Authenticated page APIs saved two distinct layouts and returned the expected public links. A subsequent draft stayed private while the public page retained its prior content. A new publish changed the signed-out result. |
| Browser | Each updated page rendered and reloaded in a fresh browser. No failed same-origin assets on either page. No other tenant's marker appeared. Public HEAD, admin and API confinement were checked separately. |
| Withdrawal | Unpublishing A returned 404 while B stayed visible. Withdrawing B also returned 404. No fallback demo appeared. |
| Repetition | The final owner and visitor cycle passed 69 assertions across the two accounts. This count includes repeated checks at different stages. It is a functional result, not a statistical reliability estimate. |
| Cleanup | Both synthetic accounts, workspaces and test pages were removed. Both names returned to available and both addresses returned 404. Temporary binding checks were removed. |
| Existing records | Legacy test workspaces with no immutable snapshot remain unpublished on the public gateway. No restoration, draft promotion or deletion was performed for those records. |
| Consumer compatibility | The independently pinned consumer retained its active version. Fourteen English and Arabic GETs matched the expected HTTP status, language, heading and form-ticket counts. No submissions were made. |

The rollout changed the public gateway and its apex and www routes. The renderer, console deployment, consumer deployments, billing and underlying schemas stayed pinned. The final deployed gateway was version 4. Its bundled module SHA-256 was `21fd8507fcadc421c6548d5abed47c9e9cab87ca9d977b8d058820fefc88e0c9`. Exact deployment IDs, route changes and rollback candidates are retained privately.

## Local verification

- Workspace type checks and builds passed with one workspace at a time. The first Cloud smoke lacked the separate console bundle. Staging only the console then omitted hydration and setup files. Building both consoles followed by the full example staged all required assets.
- The [gateway suite](../../examples/community-sites/worker.test.mjs) passed 5/5. The Cloud smoke passed 29/29, including the two-owner registration and withdrawal regression. The self-host smoke also passed.
- Backend signup, host resolution, serving, snapshots, Supabase auth adapter, plan limits, tenant matrix and compatibility conformance passed. All 175 identifier-bearing operations in the tenant matrix were isolated. The backend mutation harness detected all 24 deliberate regressions.
- The local Chromium two-customer journey passed. Its provider doubles cover billing and reset behavior only in the test environment.

## Scope still open

The browser covered signup and public viewing. Edits, publication and withdrawal used authenticated APIs. A full visual Builder journey, password-reset delivery, billing, custom domains, tenant visitor authentication, form submissions, query-dependent pages and sustained traffic were outside these live checks. A live production rollback was not exercised. The paid and general-availability gates remain open.