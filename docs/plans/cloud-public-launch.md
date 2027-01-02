# Frontbase public launch plan

**1 January 2027 · Developer Preview** · [Live review](../evidence/cloud-launch-review.md) · [Cloud first page](../guides/cloud-first-page.md) · [Self-hosting](../guides/getting-started.md) · [Public roadmap](../../ROADMAP.md)

## Decision

**Continue supervised testing. Hold broad Cloud promotion.** The site and signup already work publicly. The next evidence we need is whether new builders can publish their own changes, recover an account and return without help. Finish the safeguards below before inviting a larger group. This plan proposes a launch sequence. It authorizes no change to traffic, billing, consumer installations or promotional channels.

**First public Cloud promise** — Build a page visually, publish it at your own `.frontbase.app` address and update it safely. Use the hosted example to demonstrate draft isolation. Show connected directory data or FrontAgent only on a deployment qualified for that example. Keep the self-hosted framework and Cloud offer clearly distinguished.

| Track | Position | Next decision |
| --- | --- | --- |
| Self-hosted Developer Preview | Available. [Eleven npm packages at 0.8.0](../evidence/npm-0.8.0-published.json), full starter previously passed 20/20. | A clean-room adopter follows the pinned guide through serving a page, upgrading and recovering. Retest all advertised targets for the next candidate. |
| Free Cloud preview | Signup is open. Public visitor pages are read-only. | Complete P0, then invite 10–20 independent builders. Complete P1 and P2 before a broad announcement. |
| Paid Cloud | Hold. Stripe events were simulated. | Complete P3 before promoting any upgrade or paid deal. |
| General availability | Hold. | Meet the applicable [framework release gates](../history/PUBLIC-RELEASE-STRATEGY.md#release-gates) and approve an explicit edition, support level and recovery policy. |

## Verified baseline

| Area | Evidence | Boundary |
| --- | --- | --- |
| Public delivery | [Two disposable accounts](../evidence/cloud-app-publishing.md) and [visual flows](../evidence/cloud-visual-qualification.md) registered, edited, saved, published, updated and withdrew separate pages. Conflicting cross-workspace operations were denied. | Several browser steps needed retries. Repeat on the final candidate. |
| Isolation and operations | [P1–P7](../evidence/project-engine-publishing.md) put the platform site in a separate project with 15 documents and its own Worker. The signed-in master reached Builder through the standard dashboard and switched back to the platform workspace. | Operator-assisted adoption. Site, console, gateway and OAuth versions can move independently. |
| Concurrency | [Qualification PR](https://github.com/drmoyassine/frontbase-framework/pull/103) and [receipt](../evidence/cloud-concurrency.md). The 15-minute run passed 1,350/1,350 including 106 denied peer reads and 22 draft saves. Client p95 was 1.132 seconds. | Two owners and six requests per wave. Two shorter stages missed the target before passing on repeat. Peak traffic and long-term reliability remain open. |
| Discovery | [Live route and browser review](../evidence/cloud-launch-review.md) verified all 15 sitemap pages, registration redirects, docs links and the interactive sample at five widths. | Cloud instructions, contact, copy review, demo video and conversion measurement still need delivery or verification. |

The P0–P3 priorities below refer to launch readiness. The separate P1–P7 engineering rollout is complete.

## P0 · Before extending invitations

| Order | Lead | Work and acceptance |
| --- | --- | --- |
| 1a. [Cloud Workspace Agent](cloud-workspace-agent.md) | Engineering | [Source pilot evidence](../evidence/cloud-workspace-pilot.md) covers browser replies, hosted destinations, isolation and scoped reads. Verify the deployed candidate with independent accounts, private preview, reviewed draft changes and undo. Keep manual editing available. Test guided sessions separately from independent adoption. |
| 1b. First successful edit | Product | Put **Edit your homepage** on the first dashboard visit, link the [Cloud guide](../guides/cloud-first-page.md) and show the public address, a clear draft indicator and **View live**. Explain that the starter is already public. Verify a new user can find Home, change the heading, publish, copy their address and inspect the result signed out. A visible starter never counts as activation. |
| 2. Recovery and support | Operations | Fix sender placement. Both previous reset emails reached Gmail Spam. Verify inbox delivery with controlled addresses across providers, working and single-use links, old-password denial, return to the same workspace, sign-out and sign-in. Confirm any required verification email path. Assign a support owner and a private channel for account issues. |
| 2a. [Private support intake](customer-support-roadmap.md#delivery-plan) | Product and operations | [Local support pilot](../evidence/support-delivery.md) covers R0–R3. Controlled delivery remains open. Demonstrate a private report, staff reply, delivery and reopening with two isolated accounts, with and without the Workspace Agent. Keep the public board and release automation separate from the initial support queue. |
| 3. Publishing and isolation | Engineering | Freeze the exact Cloud candidate and its schema. Repeat two independent owner journeys through the visible UI, including draft privacy, republish, withdrawal, denied peer reads and writes, and no console session on visitor hosts. Test reserved, invalid, unknown and suspended hosts, assets, advertised language routes, rate limits and concurrent name claims. Check every existing public URL against approved content or a recorded hold. |
| 4. Monitoring and recovery | Operations | Record versions and bindings for the console, gateway, site and OAuth relay. Rehearse a failed release, compatible rollback, cache invalidation and restoration of version-matched database and storage on a disposable target. Verify a successful synthetic publish and an unknown-host 404, alerts and incident escalation. Name the rollback operator before inviting testers. |
| 5. Pilot offer | Product and owner | Align “free forever”, preview language and actual Free limits. Verify which billing actions customers can reach. Keep unqualified checkout out of the invitation path. Review hosted privacy, terms, support, abuse reporting, data export, deletion and suspension. Demonstrate operator handling of a test account request. |

## P1 · Independent pilot and 72-hour observation

**First usability exercise** — Give an existing tester a goal with no click-by-click instructions. Ask for a public page recommending three things they like, a signed-out check and one saved change that stays private until republished. Use invented or public material only. Record the first point of confusion before helping. If they need help, offer the guide and record the assist. Use practice sessions to improve the experience. Keep family, team, automated and coached sessions out of the independent cohort.

| Measurement | Pass condition |
| --- | --- |
| Adoption | Invite 10–20 independent builders. At least 9 of the first 10 publish their own changed content and see it signed out using the product and public docs alone. Count dropouts and assisted attempts. Record time to first edit, time to verified publish and where people stopped. |
| Isolation | Two independent tenants pass the full isolation matrix. No wrong destination, unauthorized operation, shared session or private draft exposure. |
| Reliability | Record a continuous 72-hour window with all expected outcomes on the defined routes. Include public landing, signup entry, login, console reads, synthetic draft → publish → anonymous read → withdrawal, and an unknown host. Use low-rate checks and isolated test records. Record expected denials as successes. A gap in monitoring leaves the window unproven. After a failed gate, repair, retest and start a clean window. |
| Diagnosis | Track HTTP 1101/5xx, login and mail failures, publish failures, latency by operation and origin pool pressure. Compare with the 2.5 s p95 and 5 s p99 engineering targets on the same six-request workload. Inspect recurring misses before expansion. Keep the Hyperdrive cap at 10 pending capacity evidence. |
| Return | Measure visits → completed signup → workspace → first edit → user-initiated publish of changed content → verified public render → seven-day return. Report the denominator and exclusions. Keep the first cohort’s day-seven result separate if still pending at the 72-hour review. |

Count only a user change relative to the seeded page. Prefer a server-derived changed flag, pseudonymous event IDs, durations and coarse failure reasons. Never send content, credentials, email addresses, full URLs, tenant names or customer subdomains to marketing analytics. A private pilot log is sufficient to start. Verify events end to end before relying on a dashboard.

**Stop and recovery rule** — Pause invitations immediately for unintended content, cross-tenant access or a wrong write. For serving failure, restore the last verified compatible versions or return a controlled unavailable response. Check the correct tenant, drafts, page assets and public route before resuming. Keep the five legacy homepages with no verified active snapshot offline. Never promote a draft to recover them. A previous version with missing bindings or a broken recovery path is unsuitable for rollback.

### Pilot log

Use a private log with one line per invited participant. Assign a random label. Keep identifiers, contact details, page URLs and any screenshots out of this repository.

| Participant | First confusing step | Minutes to first edit / verified publish | Help needed | Private draft stayed private | Published change visible signed out | Returned on day 7 |
| --- | --- | --- | --- | --- | --- | --- |
| Anonymous label | Short description or none | Record both times or stopped step | Docs only / human help / stopped | Yes / no / untested | Yes / no / untested | Yes / no / pending |

At the decision meeting, report the first-ten count, assisted completions and dropouts separately. Record the 72-hour start and end in UTC, route results, incidents and disposition. Do not replace a failed early attempt with a later success.

## P2 · Before a public free-preview announcement

- **Website and docs.** Publish the Cloud guide, verify it from signup and include a private contact path. Review pricing, support, privacy, terms and operator identity. Check every CTA, canonical, mobile view, sitemap, robots, favicon and social preview. The current embedded demo works on the homepage. Direct `/demo` and `/contact` return 404. Add shortcuts only if used, or link working destinations instead.
- **Demonstration.** Record a 60–90 second real Builder edit, publish, signed-out reload, private draft and republish. Provide screenshots, a resettable example and a source link. Label the local Trail guide demo and the actual deployed example clearly.
- **Readiness.** Validate activation reporting without loosening the sample iframe or content security policy. Check capacity for the expected launch spike on a representative isolated target and rehearse overload handling. Set incident coverage, rollback authority and the support queue for launch day.
- **Release record.** For each gate store UTC time, owner, tested commit or deployment, expected and observed outcomes, redacted evidence, rollback point, remaining risk and decision. Keep customer identities and credentials private. Review P0, P1 and P2 together and obtain an explicit launch decision before promotion.

## P3 · Paid plans and broader capabilities

- **Paid conversion** — compare catalog prices and entitlements with every advertised tier. On an isolated Stripe test setup exercise upgrade, limits, downgrade, cancellation, refunds, failed payment and webhook replay. Keep tests simulated until a sandbox is approved. No live charge without separate approval.
- **Visitor applications** — qualify forms, delivery, signed-in visitors, query-dependent pages, application data permissions and custom domains separately before advertising them on the public Cloud gateway. The current [gateway](../../examples/community-sites/worker.mjs) forwards GET and HEAD for eligible pages and drops query data.
- **Self-hosted release** — keep current Cloud deployment IDs, npm versions and repository changes separate. For the next preview verify archive integrity, clean installs, migration and rollback, security tests, provider limits, licenses, changelog and reproducible deployment against the same tagged revision. Use the [deployment matrix](../guides/deployment-support-matrix.md). FrontAgent research, physical-device tests and unverified hosts stay outside the free page pilot.

### Workflow diagnostics and recovery

Planned for Cloud and self-hosted deployments. Start with form follow-ups. The current [submission handler](../../packages/backend/src/api/routes/inquiries.ts) can record a generic review flag even after a successful CRM write. Historical runs without step evidence must show the cause as unknown and remain ineligible for automatic replay.

- **Execution log** — show partial success and expand each run into named steps with status, timing, attempt history and a sanitized failure reason. Distinguish provider acceptance from confirmed delivery. Exclude form contents, credentials and raw provider responses.
- **Retry failed step** — recheck project access and retry permission, verify the original workflow version and prior receipts, then retry only the failed action. Preserve the original run and audit who retried it and the outcome. Use a stable idempotency key and prevent concurrent attempts. If delivery is uncertain, reconcile it before allowing a resend.
- **Acceptance** — simulate a saved CRM record followed by a refused email. After correcting the mail configuration, two simultaneous retry requests must produce one send and leave one CRM record. Also verify a failed write skips email, ambiguous timeouts block retries, and unauthorized or cross-project attempts cannot inspect details or trigger actions.

## Domain and isolation contract

| Address | Rule |
| --- | --- |
| `frontbase.dev` | Product website managed as its own project in the platform workspace. Preserve canonical www redirects. |
| `frontbase.app`, `/signup` and www | Route registration to [the console signup page](https://app.frontbase.dev/admin/signup). |
| `app.frontbase.dev` | Management, sign-in and billing. Keep the OAuth relay and console sessions separate from visitor sites. |
| `<slug>.frontbase.app` | Sole new public workspace namespace. The [current policy](../../packages/backend/src/tenancy/host.ts) accepts 3–50 lowercase letters or digits with interior hyphens and excludes reserved names. Test the same boundaries in availability, registration, target selection and routing. A four-character minimum remains an unapproved change for new claims only. |
| `<slug>.frontbase.dev` and `<slug>.frontbase.site` | No new .dev claims. Preserve existing assignments and protected operator routes. Reserve .site for a later opt-in release without silently aliasing existing names. |

Keep Study in USA, Studygram and other consumers isolated. No automatic consumer deployments, new namespace, billing change or coordinated main upgrade follows from this plan.

## Distribution order

1. **Supervised testers now, independent pilot after P0.** Use the exercise above and the public guide. Separate unaided and assisted results.
2. **[Show HN](https://news.ycombinator.com/showhn.html).** Give readers something they can try immediately, the source and a concise technical account of isolation and publishing. A reproducible self-hosted preview can go first on its own merits. Triage feedback before promoting Cloud.
3. **[Product Hunt](https://help.producthunt.com/en/articles/17734384-5-how-to-promote-your-launch-and-what-to-avoid).** Launch the free preview after P0–P2, with a working CTA, demo, clear pricing and staffed support. Ask for feedback. Avoid vote requests.
4. **[AppSumo](https://help.appsumo.com/article/652-why-wasnt-my-product-submission-accepted).** Reassess a distinct software offer once paid sales work on the product site. Hosting is excluded. Review the lowest-price and $49 entry-tier conditions, sustainable limits, refunds and [redemption](https://help.appsumo.com/article/92-how-do-i-submit-my-product) before committing.
