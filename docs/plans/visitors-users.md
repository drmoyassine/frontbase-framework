# Visitors & Users

Approved scope, 29 December 2026. Reuse /users and its authenticated application boundaries. Keep team and admin security under Settings, operations and provider credentials under Infrastructure. Ship independently of npm or main. Review and consumer deployments are separate. Preserve the previous Worker for rollback.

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
