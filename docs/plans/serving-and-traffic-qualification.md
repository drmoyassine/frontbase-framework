# Public serving and traffic intelligence

## PERF-12 · Deployment qualification

Reconcile the current main branch, rebuild the neutral snapshot and run CI. Compare pinned and candidate builds on anonymous published pages in English and Arabic using the same routes, then compare default and regional placement. Check response parity, current records, no-store, language, form availability, errors and elapsed times. No form submissions or changes to tracking or traffic rules. Keep Study in USA pinned separately. Require passing checks and an identified rollback before promotion. Keep placement unchanged unless representative workloads support a move.

## PERF-7 through PERF-11 · Ordered serving experiments

2 January 2027 · [Implementation and experiment results](../evidence/perf7-11.md). The branch covers request timing, three placement modes, compiled dependencies, the PostgreSQL program-to-institution read and localized settings. Next compare representative pages on an isolated deployment. No production placement change.

1. PERF-7. Trace bounded, anonymous execution work and elapsed waits. Keep routes, SQL, credentials, identifiers and values out of diagnostics.
2. PERF-8. Compare default, Smart and regional placement for repeated public queries. Separate live placement evidence from simulations. Do not relocate production.
3. PERF-9. Extend the existing publication compiler with data dependencies and safe fallback for previous formats. Never persist permissions or record values as decisions.
4. PERF-10. Consolidate related record retrieval on eligible adapters. Preserve ambiguity checks, visibility, projections and stale-source behavior.
5. PERF-11. Shorten the localization path while observing current translations and revocation. Measure separately from record work.

Keep the consumer pinned, Google off, ShapBot at 0%, and private tickets fresh. Require matching results, negative cases and measured work reduction. Revision caches and split execution remain separate future experiments.

## PERF-6 · Public page cost and crawler activity

1. Confirm the existing release on Cloud, the isolated consumer and the self-hosted server. Keep traffic policy, delivery, consent and credentials unchanged.
2. Omit the editor bootstrap and its capability request on anonymous pages. Preserve offline preparation, live permissions, signed-in editing and private form tickets.
3. Separate AhrefsBot in reporting and policy previews. Preserve existing rule precedence. Distinguish API, page and static response costs from Worker-wide CPU and wall measurements. Never return raw paths or user agents.
4. Compare fixed English and Arabic program samples at the same edge location, investigate disconnects and 5xx responses, then ship through CI and verify the three live installations. Report unavailable timing and causes explicitly.

1 January 2027 · [Rollout, evidence and next work](integrated-analytics-rollout.md). PR #105 reached all three instances. Google collection remains off. Public serving and traffic measurements still need matched qualification.

31 December 2026 · [Parallel implementation tested locally](../evidence/serving-traffic-google.md). Production measurement pending. Review branch base dacba28c, isolated consumer source 15ac024. The pre-rollout baseline was Worker 248. No changes to Google collection, ShapBot (0%), public routing, accounts, delivery or billing.

## Baseline and measurement

The seven-day Cloudflare sample ending 31 December at 20:22 UTC contained about 316k edge requests. Of 29,593 Worker resource failures, all occurred on 27–28 December. From 29 December to the cutoff, successful Worker invocations averaged 9.52 downstream calls with CPU p95 141.5 ms and wall p95 4.10 s. These are all-host measurements. Frontbase only observed layouts from 29 December. Program templates accounted for 46,328 of 54,345 renders lasting at least one second. The provider report missed lowercase bingbot. About 70% of edge requests declared crawler identifiers and another 4.5% showed signs of automation or diagnostics. Unique visitors remain unknown.

## Parallel delivery and acceptance

### PERF · Public serving

1. PERF-1. Attribute elapsed phases and downstream work to bounded template and locale groups. Separate server timing, CPU, observed subrequests and application counters. Never assign aggregate provider CPU to a specific URL. Test cold and warm paths with representative English and Arabic data.
2. PERF-2. Reuse eligible public record, translation, schema and settings reads. Include tenant, publication, locale, source and relevant revisions in boundaries. Reject ineligible, private, failed or ambiguous reads. Keep freshness and invalidation explicit. Use bounded opt-in reuse where freshness cannot otherwise be established. Verify edits, revocation and isolation.
3. PERF-3. Separate reusable public preparation from per-request form work. Authorize and issue new signed tickets on each response. No shared caching of personalized HTML, secrets or tokens. Exercise replay refusal, form parity and independent sessions.

### INT · Visitor intelligence

1. INT-1. Correct case-sensitive crawler matching and expand the provider and native registry. Test lowercase Bing, mixed case, overlapping identifiers, sampling and incomplete groups. Preserve existing policy semantics.
2. INT-2. Offer consistent dashboard segmentation for declared bots, suspected automation, diagnostics and likely human activity. Keep insufficient evidence unclassified. Label counts as requests, keep historical unknowns honest and consent separate. No raw identifiers, fingerprinting or permission changes.
3. INT-3. Show training, search, user-initiated retrieval and unknown or mixed purposes separately. Use evidence-based mappings and explain attribution limits. Validate representative crawlers, unfamiliar clients and filter totals. No claims of verified identities, citations or conversions.

### Integration and follow-up

Keep source and focused tests partitioned between streams. Run heavy builds serially. Record exact checks, failures and untested paths. Require regression, authorization, privacy and compatibility gates before any future rollout. Compare matched traffic mix and time windows before claiming gains. Directional goals are zero resource failures, CPU p95 below 30 ms, wall p95 below 1 s, fewer than four subrequests per success and under 10% slow program renders.

[P1 work and limits](../evidence/traffic-p1.md) · PERF-4 covers verified asset recovery, redirects and low-cost misses. PERF-5 covers matched production qualification. INT-4–6 cover SEO and AI search audits, localized facts and consented attribution. The separately authorized release is recorded above. Automated public changes and full-site crawling remain outside this scope.
