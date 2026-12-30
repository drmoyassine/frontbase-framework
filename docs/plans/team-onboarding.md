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

Roll out through the review branch and isolated consumer pin. Test serially. Record baseline and rollback. Use disposable accounts only. Use only controlled test inboxes for approved delivery checks. Do not invite actual team members during testing. Keep ShapBot at zero. Release and activation remain independent of main and npm.

## Implementation and local evidence

TM-0 found Cloud-only signup and acceptance in the API. The retired legacy console and master tenant provisioning routes are unsuitable for the internal self-hosted workspace. The existing Cloud invitation and project model remains separate. The earlier settings endpoint is outside this UI and does not deliver mail.

Open Visitors & Users → Team → Add member. Choose a recipient and role. Email is selected on a host with a configured sender and explicit team opt-in. Sending requires the owner to click Send invitation. Otherwise Private link is selected. Manual activation code shows two separate values. Deliver them privately.

An invitation is single-use and expires after 24 hours. A private link is a bearer credential. With a valid link the activation page retrieves the invited address without asking the recipient to retype it. Use a manual code if an address should be entered separately. Regenerate private link or resend only to the same address and role. Successful replacement invalidates the old link. If a send fails, refresh pending invitations before retrying. Revoke exposed links immediately.

The activation fragment is removed from the URL. For a same-tab refresh the browser keeps an encrypted history entry and a temporary key in tab storage for up to five minutes after leaving. Storage restrictions may require reopening the original link. Server validity is checked on every recovery. A fresh visit to the bare activation page offers manual entry and guidance. The recipient sets their password and signs in normally. Use an authenticator when account email is restricted. Existing owners and Cloud tenants are unchanged.

The owner can revoke a pending invitation or change and remove accounts created here. Administrator is a trusted role with broad dashboard access. Keep it for operators. Viewer sees a page directory. Contributor adds private drafts and uses the Builder. Editor also reviews and publishes existing live layouts. The limited UI requires an administrator to add a new page to a publication. Analyst sees an aggregate summary. Custom combines directory, draft, publication and aggregate grants with their dependencies. Limited roles do not receive workspace agent, account directory, private visit histories, infrastructure or offline workspace synchronization. Revocation invalidates online access. It cannot recall information already viewed or exported.

The self-hosted API reuses users, session generations, MFA and tenant settings. A high-entropy activation secret leaves the server only on creation. The link carries it in a fragment, cleared on opening. Activation submits the secret in the request body and conditionally inserts the member against the same unexpired reservation. Deactivation and role changes invalidate old sessions. Keep the role guard installed across upgrades. Before rolling back to an older version without the guard, suspend access and remove managed members and outstanding invitations with owner approval or use a rollback build retaining these controls.

Local evidence on the isolated source pin, 29 December 2026

- Serial workspace check and build, targeted LocalTeam and MemberWorkspace tests (10), and backend local-team.mjs (137 responses plus assertions). Tests include concurrent redemption, isolated roles, editor publication on a synthetic site, expiration, revocation and session invalidation.
- Built Worker admin-mfa-setup.mjs, local-team-d1.mjs and local-team-browser.mjs use disposable storage and accounts. Exercise MFA, private draft access, viewer activation at mobile width, aggregate permissions and removal. No external delivery. Test the signed-in consumer separately.
- Existing Cloud team, administrator, authorization, tenant isolation, visitor traffic and response conformance checks passed. Existing contract coverage was 252/334 with one blocked fixture. Four fixture mutations were rejected. The new team operations have separate tests.
- Production-specific content, hosted provider integrations and real employee access are outside these tests. No release claim for other adapters.
