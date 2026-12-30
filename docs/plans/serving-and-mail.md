# Serving performance and transactional delivery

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
