# Visitors & Users

## Follow-up scope

[GA-0 through GA-7](google-analytics.md) covers optional Google tagging, consent, reporting and verified outcomes. Native measurement and traffic rules remain independent.

## Traffic segmentation follow-up

One selection covers every analytics view and survives refresh. Partition before ranking, include the denominator and disclose incomplete detection. Explain same-site referrals and show their split. Never assign unclassified form receipts to a segment. Keep rule simulation independent of display filters and preserve ShapBot at 0%. Compare provider resource outcomes and elapsed time separately over a full day.

Approved scope, 29 December 2026. Reuse /users and its authenticated application boundaries. Team is now a seventh tab beside Users. The old Settings link redirects here. App accounts and dashboard access remain separate. Cloud has invitation links. See [self-hosted activation and roles](team-onboarding.md) for TM-0 through TM-3. Keep admin security and Connected Accounts under Settings and infrastructure operations under Infrastructure. Ship independently of npm or main. Review and consumer deployments are separate. Preserve the previous Worker for rollback.

| Stage | Acceptance |
| --- | --- |
| VU-0 | Six responsive tabs. Direct links, legacy privacy redirect, existing directory, forms, mappings and row policies remain reachable. |
| VU-1 | Portable, tenant-scoped first-party traffic counts, dates, routes, response status, audience and acquisition without requiring an authentication provider. Separate site requests from provider totals. |
| VU-2 | Compare crawler labels, failures, timing and route patterns. Distinguish claimed agents from verified identities. Only report CPU where supplied by a provider. |
| VU-3 | Monitor, allow, block and sample eligible anonymous reads. Preview impact, expire rules, protect private routes, record changes and support rollback. No fabricated challenge support. Keep ShapBot at zero. |
| VU-4 | Search visits, inspect timelines and segment visitors. Link only verified identities where consent and provider mapping permit. Never join on an IP or an untrusted form field. |
| VU-5 | Collection defaults, explicit consent, expiration, export, erasure and minimization. Respect existing personalization choices. Do not expand collection silently. |
| VU-6 | Configurable goals and ordered funnels. Separate observed navigation or clicks from confirmed server outcomes. Avoid form contents. |
| VU-7 | Workspace Agent access to bounded aggregate information and suggestions. Exclude raw visitor data, policy writes and public agents. |

Test aggregation, isolation, privacy, expired rules, protected routes, consent, retention, grouping, funnels and agent boundaries with synthetic fixtures. Run serial workspace checks and build, then qualify the pinned assets, configuration and public smoke before and after promotion. Avoid real submissions. Record limits and residual work explicitly.

## Implementation and verification, 29 December 2026

- VU-0 keeps /users and redirects the old Settings privacy link to /users?tab=privacy. The six tabs are Analytics, Visitors, Users, Authentication, Access & Rules and Privacy & Tracking.
- VU-1 and VU-2 measure requests seen by the public live layout renderer on integrated hosts. Counts start on deployment. Cache hits outside this path, assets, internal API calls, upstream errors and provider CPU are outside the report. Render times are elapsed buckets. Dynamic details group by template. Crawler names are self-declared.
- VU-3 applies ordered, expiring rules to eligible anonymous crawler GETs after rendering. Use the impact preview and revision history before enforcement. This does not reduce Worker invocations or eliminate render cost. No provider challenge or firewall settings are changed. ShapBot defaults to monitor at 0%.
- VU-4 and VU-5 keep individual visits off by default. Enabling them requires tracking, a configured secret, HTTPS and affirmative consent. DNT and GPC suppress them. Optional account linkage uses a tenant-specific pseudonym for verified identities. The reporting period defaults to seven days. Retention supports 1–30 days with immediate read cutoff, cleanup on policy save and opportunistic cleanup during traffic. No guaranteed physical purge time without traffic. The report is bounded to 5,000 groups and 1,000 recent consented views. Check partial results before using previews or exports.
- VU-6 counts ordered page goals per consented browser within the report window. Workflow counts use retained submission statuses independently. They do not establish mail delivery or attribution to an individual visit.
- VU-7 adds the optional traffic_summary workspace tool for a seven-day aggregate and read-only guidance. It cannot edit policy or access visit timelines.

Serial workspace check and build passed in the isolated deployment checkout. The tracked Vercel entry matches the rebuilt function. The framework review includes the same changed product files. Dashboard tests passed 4/4. Backend traffic, workspace profile, rendering, form, authorization and compatibility guard tests passed. The conformance gate reported 252 conforming endpoints and zero violations. Four fixture mutations were caught. Exercise with synthetic data only. A live Worker receipt belongs with the consumer release records. No claim of hosted Vercel, physical-device or real delivery qualification.
