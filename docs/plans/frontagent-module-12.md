# Module 12 · AI-native publishing and agent interoperability

31 December 2026 · The scoped lookup now supports two-source comparison and one approved record by ID. Requests use the existing public projection and do not grant general delegation. See [Traffic intelligence 7–9](../evidence/agent-traffic-phases7-9.md).

Approved roadmap, 29 December 2026. This extends [Modules 9–11](https://github.com/drmoyassine/frontbase-framework/blob/53447726fba17e15375cef61cfb1301a248af151/docs/plans/frontagent-modules-9-11.md). Track it independently of the consumer pin, inference training and immediate serving work. The [30 December checkpoint](../evidence/agent-traffic-phases2-6.md) adds disabled-by-default metadata discovery and scoped lookup. The full delivery table remains the longer-term acceptance scope.

[Optional Google reporting](google-analytics.md) complements 12D. Only an authorized workspace agent may read approved aggregates. Public crawler and delegation endpoints receive no analytics credentials or visitor histories.

## Boundaries

A crawler fetches a document. A configured client can request structured results or delegate a task. Never infer caller identity, consent, a user question or permission from a user-agent string. Never run inference on ordinary crawls. Apply the same Context and Permissions manager as the published agent on every call. Published content, connected views and personal memory have separate owners and access policies.

## Delivery and acceptance

| Stage | Deliverable | Required proof |
| --- | --- | --- |
| 12A · Publishing | Inventory existing robots, sitemaps, canonical and language links. Offer opt-in concise Markdown, a bounded full export and structured representations of published content with canonical sources, locale, freshness and pagination. | Compare HTML with structured fields across two unrelated applications and languages. No draft, hidden field, ticket, private attachment, credential or visitor state in any output. Unpublish and revocation take effect immediately. |
| 12B · Public tools | Expose explicitly granted read-only operations over published views with typed filters, row and field permissions, limits and source URLs. Reuse existing hosted MCP and compatible chat transports where available. Keep public tools separate from workspace keys. | Validate schema, query cost, tenant boundaries, denied columns and pagination. Verify Browser, Worker and Docker capabilities independently. Fail closed on unsupported adapters. |
| 12C · Delegation | Advertise only enabled capabilities through a versioned agent card for compatible clients. Accept authenticated, bounded tasks with cancellation, timeouts, provenance, quotas and audit. Require explicit approval, identity and idempotency for any future writes. | Exercise opt-in client discovery and a read-only round trip, denial, timeout, replay, revocation and fallback with no duplicate action or unapproved inference. |
| 12D · Operations | Visitors & Users owns analytics and traffic policy. AI Agents owns Channels and Capabilities. SEO owns discovery. Infrastructure owns performance and invalidation. Reuse contextual help. | Separate crawler claims from verified clients and visitor-directed requests. Compare latency, cost and subrequests against ordinary HTML. Demonstrate disable, purge and rollback without disrupting pages. |

## Immediate serving work

Measure read stages and repeated lookups before adding shared caching. Compare cold and warm responses, status, canonical links, localized content, form controls and source freshness. Prefer immutable publication reuse and request-local batching. A shared data cache requires reliable invalidation for source writes, translations, publication, access and schema changes, including external edits. Never cache secrets, form tickets or personalized HTML across visitors. Keep traffic controls independent of caching.

## Handoff

Start 12A with a public-field inventory and two opt-in test applications. Publish evidence per stage. External discovery and inclusion in search results are never guaranteed. Existing hosted tools do not imply automatic discovery by crawlers.
