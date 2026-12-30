# Team onboarding

Approved 29 December 2026. Keep published app identities and dashboard collaborators separate. Self-hosted sites must work without Cloud signup or transactional email. Preserve Cloud project membership, existing owner credentials and MFA. Use the existing Visitors & Users → Team location and redirect old bookmarks.

| Stage | Scope and exit evidence |
| --- | --- |
| TM-0 | Trace site, tenant, authentication, role, invite, account recovery, offline and Builder boundaries. Document unsupported paths and test the existing Cloud lifecycle separately. |
| TM-1 | Owner retains control. Administrator manages the workspace. Editor drafts and publishes. Contributor drafts. Analyst reads aggregate traffic. Viewer reads pages. Custom uses explicit grants. Enforce on the server, including Builder and Workspace Agent. Deny unsupported delegation. Invalidate sessions on change or removal. |
| TM-2 | Private one-use expiring invitations with server-side revocation. Require the invited account and a new password. No plaintext token at rest or in request URLs. Test concurrent redemption, replay, expiry, malformed credentials, duplicate emails and revocation. |
| TM-3 | List members and pending invitations, select roles, add by private link or manual activation, change access and remove collaborators. Preserve the owner. Test desktop and mobile, sign-in, allowed work and negative cases with disposable identities. |
| TM-4 | Follow [serving and mail](serving-and-mail.md) for the public activation origin, provider selection and owner-initiated invitations. Confirm provider acceptance and delivery independently. |
| TM-5 | Optional Google sign-in with verified account linking and explicit membership. |
| TM-6 | Broader independent adapter, recovery, audit and isolation qualification. Security checks for each preceding stage remain mandatory. |

Roll out through the review branch and isolated consumer pin. Test serially. Record baseline and rollback. Use disposable accounts only. No real team invitations or external mail. Keep ShapBot at zero. Release and activation remain independent of main and npm.

## Implementation and local evidence

TM-0 found Cloud-only signup and acceptance in the API. The retired legacy console and master tenant provisioning routes are unsuitable for the internal self-hosted workspace. The existing Cloud invitation and project model remains separate. The earlier settings endpoint is outside this UI and does not deliver mail.

In Visitors & Users → Team the workspace owner chooses Add member, the recipient email, a role and either a private link or a manual activation code. The second method displays a separate activation address and code. Deliver details privately to the intended person. Both expire after 24 hours. Anyone with the details and email can redeem them. Possession does not verify control of a mailbox. Revoke and replace if exposed. The recipient sets their password, signs in normally and completes required account setup. Use an authenticator when outbound mail is restricted. No stored temporary password, automatic email, Cloud tenant creation or change to installed owners.

The owner can revoke a pending invitation or change and remove accounts created here. Administrator is a trusted role with broad dashboard access. Keep it for operators. Viewer sees a page directory. Contributor adds private drafts and uses the Builder. Editor also reviews and publishes existing live layouts. The limited UI requires an administrator to add a new page to a publication. Analyst sees an aggregate summary. Custom combines directory, draft, publication and aggregate grants with their dependencies. Limited roles do not receive workspace agent, account directory, private visit histories, infrastructure or offline workspace synchronization. Revocation invalidates online access. It cannot recall information already viewed or exported.

The self-hosted API reuses users, session generations, MFA and tenant settings. A high-entropy activation secret leaves the server only on creation. The link carries it in a fragment, cleared on opening. Activation submits the secret in the request body and conditionally inserts the member against the same unexpired reservation. Deactivation and role changes invalidate old sessions. Keep the role guard installed across upgrades. Before rolling back to an older version without the guard, suspend access and remove managed members and outstanding invitations with owner approval or use a rollback build retaining these controls.

Local evidence on the isolated source pin, 29 December 2026

- Serial workspace check and build, targeted LocalTeam and MemberWorkspace tests (10), and backend local-team.mjs (137 responses plus assertions). Tests include concurrent redemption, isolated roles, editor publication on a synthetic site, expiration, revocation and session invalidation.
- Built Worker admin-mfa-setup.mjs, local-team-d1.mjs and local-team-browser.mjs use disposable storage and accounts. Exercise MFA, private draft access, viewer activation at mobile width, aggregate permissions and removal. No external delivery. Test the signed-in consumer separately.
- Existing Cloud team, administrator, authorization, tenant isolation, visitor traffic and response conformance checks passed. Existing contract coverage was 252/334 with one blocked fixture. Four fixture mutations were rejected. The new team operations have separate tests.
- Production-specific content, hosted provider integrations and real employee access are outside these tests. No release claim for other adapters.
