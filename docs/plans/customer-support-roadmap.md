# Customer support, feedback and releases

**2 January 2027 · P0–P2 Cloud rollout authorized.** See [delivery evidence and remaining acceptance work](../evidence/support-delivery.md). Qualify signed-in support separately from guest email and release forwarding.

A customer should be able to report a problem privately, follow the resulting work and find out whether the fix is available on their installation. Staff should be able to resolve many reports through one engineering change without publishing anyone's ticket.

The [decision record](../history/DECISIONS.md) captures the direction. The phases below propose how to deliver it within the [Cloud launch plan](cloud-public-launch.md). R0–R9 here refer only to this plan. Existing release gates still apply.

## Baseline before the pilot

- The public [support link](https://frontbase.dev/support) leads to [GitHub Issues](https://github.com/drmoyassine/frontbase-framework/issues). The [roadmap](https://frontbase.dev/roadmap) leads to [static Markdown](../../ROADMAP.md). Keep both destinations available until their replacements are verified.
- The [Cloud chat component](../../packages/console/src/components/agent/WorkspaceAgentChat.tsx) has an unavailable Support tab. The [browser starter](../evidence/cloud-workspace-pilot.md) has limited page reads. Neither grants ticket access.
- Keep sensitive vulnerability reports on the [private security channel](../../SECURITY.md). Never turn security reports into public cards automatically.

## Where work happens

| Audience | Proposed surface | Responsibilities |
| --- | --- | --- |
| Workspace users | One Workspace Agent conversation and Dashboard → Help & Support | Ask for help, review a report, manage personal tickets, request features, vote and follow progress. Keep a manual path without model downloads. |
| Visitors and locked-out users | `frontbase.dev/support` | Search help and known issues, start a private request and verify ownership before viewing replies. Provide account recovery without requiring access to the affected workspace. |
| Platform support staff | Owner workspace at `app.frontbase.dev` → Support Center | Inbox, assigned and unassigned work, escalations, saved replies, knowledge base and analytics. Limit queues by staff role. |
| Product maintainers | Owner workspace → Product | Moderate feedback, link bugs to engineering issues, curate cards and approve release notes. |
| Public | `frontbase.dev/roadmap` and `frontbase.dev/changelog` | Browse approved cards and verified releases by product and distribution. |

Use Frontbase applications for these surfaces. Reuse Builder, permissions, forms, records, workflows and the shared FrontAgent harness. Keep product-specific queues and content in the application. Qualify reusable framework improvements separately. Leave pinned consumers unchanged.

## Ticket operations

Use a three-column staff inbox with a filterable queue, conversation and authorized context. Include table and Kanban views as the queue grows. Show assignee, priority, tags, age and related incidents. Separate customer replies from internal notes in storage, search, notifications, exports and agent retrieval. Keep attachments private.

1. Open a **New** ticket with a reference, requester, scope and source. Triage into **Open** and assign an owner.
2. Move to **In progress**, **Waiting for customer** or **Waiting for engineering**. Preserve the thread through reassignment, escalation and duplicate merges. Keep each reporter's updates private.
3. Explain the resolution, mark **Resolved**, then **Closed**. A recurrence can be **Reopened** and reassigned. Record status changes, actor, time and reason in an append-only audit trail.
4. Track delivery attempts separately from ticket state. Keep the portal usable when mail fails. Deduplicate repeated submissions and provider events. A failed notification must never recreate a ticket.

### Records and access

- **Private ticket** — requester, tenant and project where applicable, messages, internal notes, attachments, authorized diagnostic snapshots, assignments and audit events. Support membership grants no implicit project access. Recheck actor and scope on every read and write, including file downloads and agent calls.
- **Engineering issue** — reproducible, reviewed problem linked privately to one or more tickets. A public GitHub issue receives only a reviewed, sanitized reproduction. Keep private mappings and customer identifiers out of GitHub, public cards and public CI logs.
- **Public feedback and roadmap** — approved summaries, moderated comments, votes and subscriptions. Link multiple reports to one card without exposing who reported them. Allow private feature suggestions and merge duplicates without double-counting votes.
- **Release evidence** — issue, PR, commit, artifact version, distribution, environment, verification result and rollback history. Keep instance details visible only to authorized users.

## Workspace Agent

Remove the mode switch when the unified experience is ready. Discover capabilities by intent within the existing permission boundary. Use generative UI for editable reports, matching cards, status and subscriptions. Provide equivalent ordinary controls when inference is disabled, offline or unavailable. Clearly distinguish an unsent draft from an acknowledged submission.

| Intent | Proposed scoped tools |
| --- | --- |
| Discover | `search_documentation`, `search_known_issues`, `search_roadmap`, `get_release_status` |
| Report | `collect_diagnostics`, `report_bug`, `request_feature` |
| Follow | `get_my_tickets`, `vote_feature`, `subscribe_updates` |

Show a preview before transmitting a report. Let the user remove fields and explicitly approve optional attachments and diagnostics. Exclude credentials, raw logs, private workspace content and unrelated chat history. Extra diagnostic access must be scoped, revocable and time-limited. Self-hosted users opt in before sharing anything with Frontbase Cloud.

Staff use the same harness with separate grants to classify, find duplicates, summarize, draft replies and suggest engineering issues or knowledge articles. Require staff review before sending replies, publishing content or taking consequential actions.

## Public board and release automation

Public columns are **Ideas → Under review → Planned → In progress → Testing → Ready for release → Released**, with **Deferred** available during triage. Support category filters, voting, discussions and change subscriptions. Maintainers decide priority and commitments. Votes inform prioritization.

| Evidence | Allowed update |
| --- | --- |
| Moderated request or maintainer decision | Create, link, plan or defer a card. |
| Linked development or PR enters qualification | Show In progress or Testing. Display failed checks to maintainers. |
| Required work merged with passing checks on the candidate | Mark Ready for release. An issue closure or merge alone cannot mark Released. |
| Verified Cloud rollout, published npm package or tested Docker artifact | Mark availability separately for each applicable distribution. Show the exact version and date. Publish reviewed notes and notify affected subscribers once. |
| Rollback, withdrawal or conflicting evidence | Correct affected availability, retain history and notify affected subscribers. Never infer a deployment from a tag alone. |

Use GitHub Issues and PRs for engineering work. Link them to curated cards through stable IDs. Ingest authenticated GitHub events and release receipts with least privilege. Handle duplicates, missing events, replay and out-of-order delivery. Reconcile periodically against authoritative evidence. A public comment cannot trigger CI or deployment. Report installation status as available, upgrade required or unknown using the authorized local version and verified distribution. A Cloud rollout says nothing about a pinned installation.

Use [workflow diagnostics and recovery](cloud-public-launch.md#workflow-diagnostics-and-recovery) as the first proposed example. Multiple reports of saved records and failed confirmations should map to one sanitized issue and card. Do not expose customer details, infer historical causes or replay real submissions.

## Delivery plan

R0–R3 cover P0 before wider invitations. R4–R7 cover P1 and R8–R9 cover P2. The owner requested back-to-back implementation. Each row below describes the acceptance target. No dates or response-time guarantees are implied.

| Phase | Deliverable | Acceptance evidence |
| --- | --- | --- |
| R0 | Architecture audit and build-versus-buy comparison | Map existing components and gaps. Compare native Frontbase, GitHub Projects, [Canny](https://help.canny.io/en/articles/3481076-github-integration) and [Featurebase](https://help.featurebase.app/en/articles/9380267-github-integration) on privacy, cost, portability, export, moderation, agent APIs and actual deployment tracking. Record what to reuse, build, integrate or defer. |
| R1 | Ticket records, permissions and staff inbox | Assign, reply, add private notes, escalate, resolve and reopen. Prove peer, cross-project and cross-tenant denials, including attachments and revoked staff access. |
| R2 | Customer portal and unified Workspace Agent | Complete the same private report and status journey manually and with the agent. Verify redaction, consent refusal, account lockout and rejected duplicate submissions. |
| R3 | Threaded conversations and notifications | Use controlled inboxes to verify correct threading, authorized recipients, delivery, failure recovery and reopening. Prove no duplicate sends or leaked notes. Name the queue owner and escalation contact. |
| R4 | Collaborative public board | Moderate a suggestion, merge duplicate votes, comment, subscribe and unsubscribe. Confirm anonymous readers see approved material only. |
| R5 | GitHub and CI/CD integration | Replay synthetic issue, PR, failed and successful CI, deployment and rollback events. Prove a merge cannot announce a release and replays cannot duplicate updates. |
| R6 | Knowledge base and staff assistance | Verify scoped answers, duplicate suggestions and reviewed drafts. Confirm unpublished notes cannot appear in customer answers. |
| R7 | Changelog and installation-aware notifications | Verify independent Cloud, npm, Docker and pinned installation states, including unknown versions, opt-outs and rollback corrections. |
| R8 | Analytics, service levels and automation | Validate queue age, response and resolution metrics, escalation rules and privacy limits before offering service commitments. |
| R9 | Reusable Marketplace templates | Clean-install Helpdesk for X, Feedback & Roadmap for X and Knowledge Base for X in an unrelated workspace without platform credentials, staff identities or customer data. |

**Next gate · R3 controlled delivery.** Assign the queue owner and escalation contact. Verify email and the staff and requester journeys using a disposable installation before widening access. Use synthetic data for qualification. This plan does not authorize vendor signup, ticket creation, live mail, publication, deployment or changes to current customer projects.
