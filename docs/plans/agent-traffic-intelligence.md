# Agent and bot intelligence

1 January 2027 · [Rollout, evidence and next work](integrated-analytics-rollout.md). PR #105 reached all three instances. Google collection remains off. Public serving and traffic measurements still need matched qualification.

31 December 2026 · [Parallel serving and traffic qualification](serving-and-traffic-qualification.md) continues this work.

31 December 2026 · Pinned implementation and qualification limits are in [Traffic intelligence 7–9](../evidence/agent-traffic-phases7-9.md). Keep the remaining integration checks separate from deployment. The earlier private review policy cannot authorize public actions on its own.

Approved direction · 30 December 2026. Frontbase connects application behavior to optional edge and search evidence. Keep a useful first-party dashboard on every supported host. Existing [Visitors & Users](visitors-users.md), [Google integration](google-analytics.md), [public serving](serving-and-mail.md) and [Module 12](frontagent-module-12.md) remain the implementation references. This sequence replaces the proposed parallel VU-8–13 expansion. No new provider or endpoint is enabled by this plan.

## Delivery order

1. **Measure and improve serving.** Close the fixed 24-hour window. Separate direct edge traffic, Worker invocations, rendered layouts and consented visits. Benchmark a small bilingual panel of program, parent, article and control paths with one client. Compare first observations and repeats, elapsed phases and CPU separately. Investigate errors, high redirect volume and redundant database work. Require fresh source and translation reads, tenant isolation, independent form tickets, real 404s and metadata parity. No crawler throttling during evaluation. Stop tuning when benefits disappear. Save aggregate results and rollback instructions.
2. **Connect Google.** Follow GA-0–7 for consent-aware tags and event deduplication, optional GA4 and Search Console access and conversion attribution. Demonstrate revocation, denied consent, provider outage and disconnected mode before activation.
3. **Connect Cloudflare.** Provide an optional read-only adapter for edge status, traffic, Worker CPU, failures and supported bot signals. Show permission gaps, sampling, time window and reporting delay. Keep any rule-writing grant separate. Never call reporting APIs during rendering.
4. **Extend native analysis.** Combine application route families, latency, workflow outcomes and consented conversions with available provider evidence. Separate self-reported crawler claims, independently verified agents and unknown clients. Estimate cost or intent only with disclosed assumptions, attribution confidence and a comparison baseline. Compare against manually classified synthetic and held-out events. Never equate crawling with citation, a sale or an identifiable user.
5. **Offer agent interoperability.** Follow Module 12 after its prerequisites. Publish only owner-approved structured capabilities with equivalent access boundaries, rate controls and revocation. Verify HTML remains available without agent participation. Test a cooperative client, crawler fallback and unauthorized requests.
6. **Recommend and optionally automate.** Let authorized agents explain evidence and propose actions with expected impact, cost, expiry, audit trail and rollback. Auto-approve only within owner-defined, scoped limits. Default to observation. Exercise simulation, denial, emergency stop, rollback and expired approval. Never infer policy authority from a crawler name.

## Search and AI discovery checks

Deliver the same meaningful HTML, accessible headings and links to people and crawlers. Verify canonical and localized alternate targets, language, indexability, social metadata and structured data against visible facts. Check redirects for unnecessary hops, preserve deliberate exclusions and keep sitemaps current. Prioritize evidence-backed advice. Never generate unsupported claims or guarantee AI inclusion. A search optimization suggestion grants no right to publish or change access.

## Boundaries

Use existing Analytics navigation. Label the data source, coverage and unit for every comparison. Do not add counts across providers. Native tracking respects consent and retention. No raw user-agent strings, credentials, identifiers or visitor-level histories in monitoring exports. Isolate the consumer pin from framework main and package releases. Record a phase result before advancing.

## Phase 1 checkpoint · 30 December 2026

[Serving results, search recommendations and approval boundaries](../evidence/agent-traffic-phase1.md). Fixed monitoring window complete. The isolated pin passed production checks. The evidence supports overlapping independent reads in controlled conditions. A sustained tail improvement remains unproven. Retain 5xx attribution and p95 as follow-ups and stop broad cache changes.

## Phases 2–6 · 30 December 2026

[Implementation, verification and outstanding qualification](../evidence/agent-traffic-phases2-6.md). Optional Google collection and separate Google and Cloudflare reporting, native diagnostics, metadata discovery and limited review approvals are on the framework review branch. Leave the live Google destination off until the owner connects it. Reporting does not imply consent to tag visitors. ShapBot remains at 0% throttling.

Next, qualify a dedicated provider connection when available and compare its scope against native counts. Test a public agent grant in a disposable project before approving live paths. Full Builder event mappings, CRM attribution, connected view delegation and automated public actions have no production proof.

## Phases 7–9 · 31 December 2026

Owner-approved extension. Keep Google collection and reporting disconnected on Study in USA, ShapBot in monitor mode at 0%, and public grants and automatic execution off until an owner enables them. Keep the deployment pinned. No changes to mail, billing or DNS.

7. **Qualify the production dashboard and connect Cloudflare.** Check the current Worker, access controls and native dashboard. Test read-only Cloudflare reporting against the provider. Use a dedicated, restricted analytics token for a persistent connection, never a deployment credential. Support independent operation without that token. Verify operator-visible status and distinguish delayed data, incomplete coverage and unavailable grants. Validate signed-in reporting, scoped denial and rollback.
8. **Extend optional Google reporting and first-party CRM attribution.** Exercise provider paths with controlled responses. Follow consented referral channels through durable submissions to verified CRM outcomes. Aggregate separately by channel and currency. Require explicit trusted server events, deduplication, consent, expiry, erasure and tenant isolation. No personal data, raw search queries or form values in analytics. Test without activating Google or delivering synthetic leads to production.
9. **Execute approved recommendations and extend agent interoperability.** Support a narrowly scoped, reversible public action with owner-approved target, evidence threshold, budget, expiry, simulation, denial, audit, emergency stop and rollback. Extend the agent card and scoped read-only tasks beyond page metadata. Test an authorized client, competing sources, revocation and failed calls. Keep ordinary HTML independent of agent clients. Broader execution requires equivalent authorization and verification for each action.

Record production evidence separately from local proofs, missing access and deferred capabilities. Keep edition and public release claims unchanged.
