# Public serving and traffic qualification · PERF-6

## Initial observations

Before changing code, the earlier account picker and Copilot releases were checked on the separate consumer pin, Cloud and self-host. Self-host was updated to the reviewed main baseline 69b3b248. The consumer retains its independent release process.

In the consumer's 24 hours ending 2 January 2027 at 08:44 UTC, the edge reported 91,260 requests. Of these, 13,649 were for the public editor script and 13,583 for its capability check. AhrefsBot signatures accounted for 26,962 of those 27,232 requests. Requests are sampled edge estimates. A claimed name does not establish identity. These numbers measure the opportunity, not observed savings.

The script was unconditional on eligible pages and checked capability on startup. It was 70,382 bytes decoded in the probe. The host now skips both on anonymous page loads by omitting the script, retaining the public offline hint where eligible. A session cookie is only a loading hint. The capability route and editing endpoints still enforce authorization. Explicit requests for the script, stale cookies and old pages can still generate traffic.

## Error review

- 1,095 HTTP 499 responses included 803 service worker requests, 207 other JavaScript or source map requests and 41 program requests. Of the 803 service worker disconnects, 802 claimed HeadlessChrome. The service worker also returned 13,022 successes. The twelve remaining distinct JS and map URLs returned 404 when rechecked and did not appear in the homepage HTML. These observations do not prove intent or explain why clients disconnected.
- One program 500 occurred at 20:42 UTC on 1 January. The Worker aggregate for that minute had two successes, one client disconnect and zero errors. Both public rechecks returned 200 with a canonical link. No request-level exception was available. Retain as unresolved and capture sanitized stage and request correlation if repeated.
- The first controlled sample used two English and two Arabic program URLs, four GETs each, all through KWI. All 16 included the editor. Repeated request median time to headers was 729 ms in English and 1,162.5 ms in Arabic. Each page had one H1, the expected canonical, no-store and fresh form tickets. No form submissions. Compare subsequent results only for the same location and sample. Removing deferred work does not imply faster initial HTML.

## Reporting contract

Cloudflare groups match one host and visitor-originated requests. Only fixed API prefix filters, content types and statuses are needed for the response breakdown. Group API paths first, HTML and common static response types next, then other or unknown. A missing response type cannot identify a page or asset. The existing Worker metrics cover all hosts and remain separate from application render duration. Per-path provider TTFB fields were unavailable here. Direct public probes measure time to headers separately.

The application already recognized AhrefsBot for crawler signals. The rule selector, preview and operational breakdown now also recognize that name. Existing Other crawler rules still apply in order. No changes to crawler settings, credentials, tracking, delivery or DNS.
