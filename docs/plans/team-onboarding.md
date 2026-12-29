# Team onboarding

Approved 29 December 2026. Keep published app identities and dashboard collaborators separate. Self-hosted sites must work without Cloud signup or transactional email. Preserve Cloud project membership, existing owner credentials and MFA. Use the existing Visitors & Users → Team location and redirect old bookmarks.

| Stage | Scope and exit evidence |
| --- | --- |
| TM-0 | Trace site, tenant, authentication, role, invite, account recovery, offline and Builder boundaries. Document unsupported paths and test the existing Cloud lifecycle separately. |
| TM-1 | Owner retains control. Administrator manages the workspace. Editor drafts and publishes. Contributor drafts. Analyst reads aggregate traffic. Viewer reads pages. Custom uses explicit grants. Enforce on the server, including Builder and Workspace Agent. Deny unsupported delegation. Invalidate sessions on change or removal. |
| TM-2 | Private one-use expiring invitations with server-side revocation. Require the invited account and a new password. No plaintext token at rest or in request URLs. Test concurrent redemption, replay, expiry, malformed credentials, duplicate emails and revocation. |
| TM-3 | List members and pending invitations, select roles, add by private link or manual activation, change access and remove collaborators. Preserve the owner. Test desktop and mobile, sign-in, allowed work and negative cases with disposable identities. |
| TM-4 | Separately configure transactional delivery. Confirm provider acceptance and delivery independently. |
| TM-5 | Optional Google sign-in with verified account linking and explicit membership. |
| TM-6 | Broader independent adapter, recovery, audit and isolation qualification. Security checks for each preceding stage remain mandatory. |

Roll out through the review branch and isolated consumer pin. Test serially. Record baseline and rollback. Use disposable accounts only. No real team invitations or external mail. Keep ShapBot at zero. Release and activation remain independent of main and npm.
