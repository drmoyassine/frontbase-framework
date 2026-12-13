# Cloud team and plan settings

2026-12-13 · Verified locally against the cloud build. Base commit `539a6f1b`.

## Changes

- The shared framework session updates the dashboard role on sign-in and reload. A late session check cannot restore an account after logout. Standalone auth clients leave the dashboard identity alone.
- Plan & Usage opens the plan picker. Billing enforces permissions against the authenticated principal. The platform screens omit agent quotas, credits and managed add-ons that have no corresponding service. Workspace FrontAgent settings remain available.
- Owners and administrators can create, list and revoke pending invitations. A seven-day link is displayed once for manual sharing. Anyone holding that link can claim its assigned account, so send it privately. The list returns a non-redeemable identifier. Project-specific grants are unavailable.
- Pending invitations reserve seats. Acceptance checks the current cap again. The cloud console filters invite, plan and administrator queries out of persisted browser state on both read and write.

## Checks

1. `pnpm -r check` and `pnpm -r build` passed. The console verification command in [contracts](../../.github/workflows/contracts.yml) passed 88 tests, including 65 auth tests.
2. [Full edition](../../packages/backend/test/full-edition.mjs) recorded 19 successful requests and 36 router misses across the 55 additional operations. [Team checks](../../packages/backend/test/team-invites.mjs) cover competing invites for one seat, downgrade, revocation, expiration, replay, tenant isolation, auth, role and self-host boundaries.
3. The community conformance report matched the preceding baseline byte for byte (SHA-256 `75b757b76ebe90beae0a86f750a9eeecc0ea68c9f7c520e4a91b6d8c96ae1f33`). Supplementary checks covered 229 inconclusive probes. The 0.5.0 upgrade, 15 migrated renders and three mutation controls passed.
4. After `pnpm console:build -- --cloud`, the full example passed 27 cloud smoke checks and the [Chrome journey](../../examples/cf-full/e2e/cloud/journey.spec.ts). This exercises signup, isolation, publish and reload, simulated billing, plan picker, link creation and revocation, viewer admission, denial of team and billing management, and password reset.
5. Manual reproduction in a disposable Chrome profile with local cookie sessions passed twice. Sign in as an owner, issue a viewer invitation, sign out, redeem the link, reload Team, sign out and sign in again as owner. Verify viewer restrictions, restored owner controls, an empty pending list and no invited email in the persisted query cache. A separate master login reached Plans and Tenants without router errors.

## Limits

The local tests use SQLite, synthetic accounts and simulated identity and payment providers. No live provider, payment, email or production operation ran. The PostgreSQL transaction path still needs a live concurrency check. The remaining 36 unregistered operations retain their existing contracts.
