# Serving performance and transactional delivery

31 December 2026 · [Parallel serving and traffic qualification](serving-and-traffic-qualification.md) continues this work.

Approved on 30 December 2026. Execute A and B concurrently on the isolated consumer pin. Port reusable changes to the framework review branch. Keep main, npm and other deployments independent.

## A · Public serving

- Complete the read-only 24-hour monitoring window. Compare route mix, elapsed render time, provider CPU, subrequests and error classes. Keep crawler throttling at zero. Preserve only aggregates. Separate dashboard coverage from provider totals.
- Trace record lookup, translation, form preparation and rendering. Reduce repeat work where ownership, freshness and invalidation are provable. Never share private responses, signed form tokens or live mutable records across requests.
- Exercise changes with bilingual, cold and repeated requests and failure cases. Compare like-for-like baselines. Flag unresolved errors and unavailable timing dimensions. Avoid attributing shared Worker CPU to individual routes.

## B · TM-4 and public activation links

- Prefer a trusted configured public origin for team links and manual activation, including invitations created on alternate admin hosts. Preserve fragment-only secrets, expiry, revocation and older links. Test HTTPS, untrusted hosts and local fallback.
- Reuse server-side transactional delivery for Cloudflare, Resend, Mailgun and custom HTTPS. Provide truthful setup and availability information, avoid accidental provider fallback, keep sensitive settings on the host. Offer explicit email invitations alongside private links and codes. No automatic delivery on upgrade.
- Verify provider request contracts, failure handling, role boundaries and synthetic delivery in isolation. Gate production activation on an authorized sender and verified delivery to a controlled recipient. Keep seven live form and CRM checks on hold until delivery is connected. Record acceptance, actual receipt and CRM outcomes separately.
- Follow with inbound routing, a shared mailbox and permissioned agent actions after the outbound path qualifies. Google sign-in, broader team qualification and Google analytics remain independent.

## Release evidence

Run serial workspace checks and build, focused tests and applicable security gates. Stage at zero traffic, compare bindings, release hashes and rollback point, then verify English and Arabic pages, form issuance without submission, activation and anonymous denials. Record consumer details privately. Do not change DNS, credentials or mail routing during rollout.

## Operator guide

Open Visitors & Users → Team → Invitation settings. Existing links and manual codes continue to use the same reservation. Self-hosted deployments should set FRONTBASE_TEAM_ORIGIN to the exact HTTPS origin that serves the dashboard and its API. The link uses /frontbase-admin/activate-team with the secret in the URL fragment. Never send a real link to a preview debugger. The invitation page uses FRONTBASE_TEAM_NAME when set and the same-origin deployment logo when available. The normal fallback is FRONTBASE_PUBLIC_ORIGIN, then the current dashboard for local manual sharing. A malformed configured origin blocks invitations.

Keep provider credentials in server secrets. Explicit FRONTBASE_MAIL_PROVIDER selection applies to account and inquiry mail as well. Validate with disposable accounts before switching. Existing automatic selection keeps custom HTTPS, Cloudflare and Resend precedence. A broken explicit selection fails closed. New team delivery requires FRONTBASE_TEAM_EMAIL=1 and a valid HTTPS team origin. Set FRONTBASE_MAIL_RECIPIENTS=restricted for a restricted provider. This describes the host policy for team mail. It does not change provider permissions.

| Provider | Host configuration |
| --- | --- |
| cloudflare | FRONTBASE_EMAIL binding and FRONTBASE_MAIL_FROM. Confirm sender, plan and binding permit delivery to intended recipients before setting FRONTBASE_MAIL_RECIPIENTS=any. |
| resend | RESEND_API_KEY and RESEND_FROM on a verified sending domain. |
| mailgun | MAILGUN_API_KEY, MAILGUN_DOMAIN, MAILGUN_REGION (us or eu), FRONTBASE_MAIL_FROM. Tracking is disabled in the request. |
| custom | FRONTBASE_MAIL_API_URL, FRONTBASE_MAIL_API_TOKEN, FRONTBASE_MAIL_FROM. Accept bearer-authenticated HTTPS POST of from, to, subject, text and html. Return success only on acceptance. |

Treat activation URLs as secrets. Disable link rewriting, click tracking and body logging on the delivery service. After a provider rejection, refresh pending invitations before retrying. A successful request confirms acceptance only. Verify inbox arrival, the intended domain, single use, expiry and revocation separately. If the dashboard still uses cached code, reload it before creating another invitation. Roll back to a build retaining role enforcement. Clear email reservations under owner control before downgrading to versions that only understand code and link methods.

## Performance interpretation

Anonymous HTML GETs without query strings or private headers can include coarse Server-Timing buckets for publication, source, records, settings, locale, prepare, forms and render. Settings measures the wait still visible after overlapping reads. Forms counts the union of in-flight preparation intervals. Headers omit raw identifiers and record values. Platform clocks may stop between I/O boundaries, so zero is not proof of zero work. Use provider analytics for CPU. Do not cache a full page containing a live ticket.

## Verification · 30 December 2026

- Serial pnpm workspace check and build passed on the isolated pin. Rebuilt backend and Worker and repeated backend type checking after narrowing provider middleware to its own routes. Compare the 17 implementation, test and generated files on the review branch against the pin. The review checkout itself was not independently qualified.
- Team and membership UI 22/22. Built Worker disposable accounts passed activation, sign-in, replay rejection, wrong-host rejection, provider rejection rollback and removal. D1, mobile browser, MFA, role checks, live layout, translation, visitor traffic and synthetic mail provider tests passed. No live recipients or form submissions.
- Auth guard 4/4, tenant matrix 175/175, provider and relay mutations 16/16 and 26/26, fixture mutations 4/4. Compatibility measured 252/334 with zero violations. The remaining operations comprised 31 disabled integrations, 50 expected refusals and one blocked fixture.
- Paired delayed reads in a controlled fixture reduced warm elapsed time from 134 to 100 ms in English and 154 to 133 ms in Arabic (six measurements per case after warmup). First requests were 129 to 121 ms and 170 to 138 ms respectively. These synthetic results do not establish a production speedup. Continue monitoring at zero throttle. Investigate any recurring 5xx with request-specific traces and compare production timing by route and locale.

## TM-4 follow-up · implementation order

1. Fix private-link activation. Verify the token before returning the invited address. Keep a reload-safe token in this tab only, erase on success or expiry and show recovery guidance for missing or invalid links. Offer manual entry, replacement links and explicit email resend with owner authorization, preserving scope, expiry, one-use and revocation.
2. Inspect native Cloudflare sending eligibility and sender DNS separately from inbound routing. Preserve existing inbound mail, site traffic policy and credentials.
3. Restrict sending to the approved sender. Confirm delivery in a controlled mailbox before enabling automatic team mail. Preserve the rollback version. Explicitly record any provider or access blocker.
4. Default new invitations to email only on hosts that opted in and qualified delivery. Retain private links and codes. Never auto-send pending invitations.
5. Qualify all seven form placements with controlled recipients. Distinguish submitted, CRM committed, provider accepted and message received. Avoid duplicates, non-test recipients and unapproved side effects. Record aggregate outcomes only.

Inbound routing and a shared inbox stay outside this release.

## TM-4 follow-up results · 30 December 2026

All five steps completed on an isolated consumer deployment. These results supersede the earlier provider and submission holds above. Eight implementation and test files matched the review commit 5876b1dd by Git blob. The deployment was built and tested from the consumer pin. No merge to main or framework-wide activation.

1. A valid private link checks the invitation and fills the invited address. Manual code entry is a fallback. Same-tab recovery uses a short-lived key. An expired or replaced link requires a fresh invitation. Owners can replace or resend an invitation, with rollback on provider rejection. Treat links as credentials.
2. Confirmed native Cloudflare sending eligibility and a verified sending subdomain. Inbound MX stayed unchanged. A separate authenticated test message reached the controlled inbox before promotion.
3. Replaced the single-recipient binding with a restriction to one authorized sender. Verified the staged version against the active version, then checked 14 bilingual pages and 20 other checks. Traffic throttling stayed at zero.
4. Owner-initiated email was selected by default on the opted-in host. One Viewer invitation reached the controlled inbox with the public custom-domain activation link. Revoked it before redemption. No existing invitation was resent. Actual activation and sign-in were exercised in isolation only.
5. Submitted one English test per placement, using distinct aliases on one controlled Gmail inbox. Four inquiries (standalone, article, institution and program), two consultation bookings and one application without files all succeeded. Seven distinct receipt IDs matched the confirmations and the CRM communications. Verified the seven contacts, linked activities, organization and source paths, two appointment payloads and one pre-submission application with correct program, institution and intake. Both test bookings were cancelled and verified. Synthetic CRM records were retained. All eight operational messages passed SPF, DKIM and DMARC. This test does not qualify every mailbox provider, attachment processing or localized submission path.

### Verification boundaries

Serial workspace checks and builds passed on the pin. Team UI passed 25/25. Local team API passed 151 checks plus concurrency and policy coverage. The built Worker exercised provider acceptance, rejection, resend, invalidation, mobile reload, redemption, MFA and independent sign-in with disposable identities. Team invites, authorization, transactional mail, form protections and retry suites passed. Tenant matrix 175/175. Conformance measured 252/334 with zero violations, one blocked, 31 disabled and 50 expected denials. All four fixture mutations were detected. A redundant subprocess replay timed out. The standalone gate passed after restoration.

The dashboard showed a separate data-binding warning in the institution template preview. The live program list loaded. Investigate preview context independently. Consumer-specific receipts and rollback identifiers remain in private release control.
