# Frontbase public launch plan

**Working plan · 31 December 2026**

[Public docs](https://github.com/drmoyassine/frontbase-framework/blob/main/docs/README.md) · [Public roadmap](https://github.com/drmoyassine/frontbase-framework/blob/main/ROADMAP.md)

**Hold broad Cloud acquisition.** The marketing preview is live. The [visual Builder and recovery checks](../evidence/cloud-visual-qualification.md) passed after retries. Keep the five legacy sites without snapshots offline. The supported public gateway scope is read-only pages.

## One product promise

> Build a web app visually, connect your data and publish it on Frontbase Cloud or run it yourself.

Lead with a short, working example. A small team creates a directory from sample data, edits a card, publishes, opens the result signed out and changes a draft without changing the public site. Show a read-only FrontAgent answering from approved information as an optional second step. Use synthetic records. Avoid hardware, speed, uptime or provider claims without matching evidence.

## Domain contract

| Address | First release |
| --- | --- |
| `frontbase.dev` | Product site, live demo, pricing, docs, roadmap, changelog, support and legal pages. Redirect `www.frontbase.dev` to the canonical URL. |
| `frontbase.app` | Public entry for workspace registration. Make the apex, `/signup` and `www` work over HTTPS. Use one explicit route to the trusted registration UI. |
| `app.frontbase.dev` | Existing management console, sign-in, billing and account recovery. Keep administrator sessions separate from visitor sites. |
| `<slug>.frontbase.app` | **Only new workspace namespace at launch.** Show the fixed suffix during registration. Use it in previews, copy-link, navigation, confirmation emails, canonical URLs and examples. |
| `<slug>.frontbase.dev` | No new registrations. Review any previously allocated names before retiring legacy routing. Protect operator hosts and OAuth callbacks. |
| `<slug>.frontbase.site` | Future opt-in namespace. No launch-day selector, implicit reservation, automatic alias or new wildcard. Preserve existing `.app` URLs when introduced. |

The suffix choice is confirmed. Route the signup entry to the working console signup page at `https://app.frontbase.dev/admin/signup`. If the browser must stay on the apex during registration, implement a dedicated first-party signup surface and a reviewed session handoff. A public tenant subdomain must never receive a console session. Decide whether a future `.site` address shares an existing name or needs a new claim before offering it.

## Work order and exit checks

### P0 · Restore publishing first — framework and Cloud operations

- [ ] Pin the console, public Worker, storage schema and current routes. Reproduce on an isolated target with the production service-binding topology. Record the rollback pairing and rehearse restoration before promotion. Keep unrelated consumers, especially Study in USA, pinned.
- [x] Trace a synthetic request from the public Worker to the renderer. Confirm how the Cloud app resolves the `.app` hostname, active tenant, page and snapshot. The deployed app has a `.dev` base domain. Keep the public service restricted to public content. Reject unknown, reserved, suspended and malformed addresses without trying a default site.
- [x] Reconcile legacy homepage flags with the missing publication snapshots. Recover only a verified published revision or obtain an owner-reviewed republish. Keep uncertain content unavailable. Never adopt the current draft as the published version merely because a legacy flag is set.
- [ ] Use one server-side name policy across registration, availability, publication and routing. Cover the minimum, maximum, invalid separators, case normalization, reserved names and simultaneous attempts at the same name. Agree the limit before advertising it. Use `acme.frontbase.app` as a four-letter illustration only. Today three letters also pass availability. Apply a four-character minimum to new claims only if adopted as a product rule.
- [x] Prove two independent disposable accounts can claim different names, edit, publish and open their own correct pages from a clean browser. For each, verify a private draft stays private, a republish updates the result, and unpublish removes it. Check assets and bilingual routes where offered.
- [ ] Confirm no cross-tenant records, sessions, tools, admin UI or writes on visitor hosts. Check clean 404s for unknown names and no 5xx responses. If forms or visitor sign-in are advertised, qualify them separately through the public route. The current forwarding policy limits methods and strips query data.
- [ ] Retest every existing published URL against its approved content or a recorded owner disposition. Add a known-good and an unknown-name canary. Monitor the full publish journey in addition to API health.

**Stop rule** — any cross-tenant result, draft exposure or incorrect write stops the rollout. For a serving failure, restore the last verified compatible pair or serve a controlled unavailable page. The currently failing pair is not a known-good fallback.

### P1 · Public website and activation — product and design

- [x] Prepare a preview of the marketing site with a separate version pin. Preserve URLs, content and data bindings. Remove obsolete private-alpha language, obsolete stack claims and placeholder links. Use **Try Frontbase Cloud** and **Self-host** as the two main actions once ready.
- [ ] Connect `/docs`, `/roadmap` and `/changelog` to real destinations. Start with redirects to the public GitHub documentation where useful. Publish accurate pricing, contact, support, privacy and terms. Verify www redirects, metadata, social card, sitemap, robots policy, mobile layout and broken links.
- [ ] Provide an immediately accessible demo with a resettable sample project or a runnable self-hosted example. Produce a 60–90 second video showing a real publish and a signed-out reload. Link the example source.
- [ ] Measure visits, signup completion, workspace creation, first successful publish, first anonymous render and seven-day return. Exclude staff and test accounts. Do not send page contents, credentials or customer subdomains to marketing analytics.

### P2 · Cloud operations and release proof — engineering and support

- [ ] Confirm the version an operator can deploy and roll back from a clean checkout. Reproduce the pinned npm installation with archive integrity checks. Keep the public Cloud build, self-hosted release and future development distinct. Record the commit, package versions, schema changes, deployment IDs and validation time together.
- [ ] Test confirmation, password reset, sign-in, sign-out and return to the correct workspace with controlled inboxes. Inspect delivery and spam placement. Exercise account export and deletion, workspace suspension, reserved names, rate limits and abuse reporting. Assign support and incident owners.
- [ ] Verify the actual Free limits and trial language. Exercise upgrades, limits, cancellation, refunds and webhook retries against Stripe test mode on an isolated target. Check the price shown on every surface. Leave public checkout off the launch path until qualified. Obtain separate approval for a live payment test.
- [ ] Rehearse restoring a version-matched database and storage snapshot on a disposable target. Test a failed deployment, cache invalidation and recovery. Monitor publish errors, visitor errors and account mail failures. Set rollback ownership and an escalation channel.
- [ ] Keep evidence for layout publication, tenant isolation, package reproducibility, support, license terms and each advertised deployment target. Preserve the [repository release criteria](https://github.com/drmoyassine/frontbase-framework/blob/main/docs/history/PUBLIC-RELEASE-STRATEGY.md). Use a preview label until the applicable gates pass.

### P3 · Distribution sequence — founder and product

| Stage | What to ship | Proposed exit check |
| --- | --- | --- |
| Invitation pilot | Invite 10–20 independent builders to create and publish a simple app using only the docs. Observe where they stall. | At least 9 of the first 10 publish unassisted. Two independent tenants pass all isolation cases. All known test routes return the expected outcomes for 72 hours. |
| [Show HN](https://news.ycombinator.com/showhn.html) | Provide a hands-on public demo, source, a reproducible self-hosted path and a technical account of publishing and isolation. An independent self-hosted preview can go first if it stands on its own. | Readers can try the product immediately. Triage the feedback, reproduce reported failures and fix launch blockers before wider promotion. |
| [Product Hunt](https://help.producthunt.com/en/collections/19793093-launch-guide) | Use the working Cloud path, one short demo, clear pricing, screenshots and a founder comment. Plan for support coverage and a traffic spike. [Ask for feedback and avoid vote requests](https://help.producthunt.com/en/articles/17734384-5-how-to-promote-your-launch-and-what-to-avoid). | New visitors can register, publish and return. Monitor failed activations and support load throughout the launch. |
| [AppSumo](https://help.appsumo.com/article/652-why-wasnt-my-product-submission-accepted) | Explore a software license only after paid sales work on the Frontbase site. Hosting is excluded in the published criteria. Check eligibility for the builder, lowest-price requirements and an entry tier of $49 or less before committing. | Model lifetime costs, define bounded usage, support and refunds, then test [redemption and licensing](https://help.appsumo.com/article/92-how-do-i-submit-my-product). Proceed only if commercially sustainable and accepted. |

### Release decision

**Cloud checks** — the [signed-in owner walkthrough](../evidence/project-engine-publishing.md) and [15-minute concurrent dashboard test](../evidence/cloud-concurrency.md) passed. Continue watching for 1101 errors and database saturation during the 72-hour pilot observation. Improve reset email inbox placement. Rehearse rollback and establish monitoring before invitations. Treat Stripe sandbox checkout, visitor forms and app sign-in as separate gates.

**Evidence to retain for each gate** — date, owner, pinned deployment, expected result, observed result, private evidence link, rollback plan and disposition. Review at the end of each stage. Keep tenant names and credentials out of public reports.

**Out of scope** — enabling `.frontbase.site`, a new AI research cycle, changing Study in USA, migrating all production systems to the newest Git commit, or promising general availability before qualification. No production switch or channel submission is implied by this plan.