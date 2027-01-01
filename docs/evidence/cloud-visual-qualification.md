# Cloud publishing and platform site qualification

The platform homepage integration and its pins below describe the earlier release. [Project publishing](project-engine-publishing.md) supersedes that integration and records the new operator path.

31 December 2026 · Developer Preview · [Launch plan](../plans/cloud-public-launch.md) · [Site operations](../../examples/marketing/README.md)

[PR #100](https://github.com/drmoyassine/frontbase-framework/pull/100) merged at `e9bc3d3d` after 14 successful checks. [Main CI](https://github.com/drmoyassine/frontbase-framework/actions/runs/52930926566) passed. The visual publishing, platform site and recovery changes below follow that PR on `codex/cloud-visual-qualification`. The Cloud release retained the existing deployed backend except for the two authentication fixes below. The marketing and OAuth wrappers use their respective prior Worker entry points as private build inputs.

## Live observations

| Surface | Result |
| --- | --- |
| Registration and Builder | Two disposable free owners registered via the signup UI. For both, edit and save a heading, publish, inspect signed out, save a private change, confirm the public copy stayed unchanged, republish and reload the correct .frontbase.app address. The Publish picker now supports the managed host without a customer-owned compute engine. |
| Withdrawal and separation | Six reciprocal page read, write and withdrawal attempts returned 404. The first withdrawal returned 404 on the public site while the second remained online. After both withdrawals, removed the synthetic accounts, drafts, versions, publication records and credentials. Database checks found no matching identities or workspace records. Both hosts returned 404 again. No other tenant was restored or changed. |
| Visitor capabilities | No console cookie on the public host. Administrative paths, the visitor account probe and an empty form submission returned 404. The gateway is read-only. Live form delivery and signed-in visitor applications are unqualified. |
| Website | The homepage and enterprise page returned 200. The www redirect preserved path and query. Docs redirected to the public repository. Checked 13 links, interactive preview and reset, and five widths from 320 to 1440 pixels. The homepage is a Developer Preview. Editorial and legal sign-off, recorded demo and activation monitoring remain open. |
| Site management | Anonymous access and ordinary customer owner operations were denied (403). Master administration was exercised locally with a disposable root account, the console and simulated Worker bindings. No production root account was used or homepage draft created. A signed-in live root check is open. |
| Recovery | A disposable inbox alias received two messages, both in Gmail Spam. The first return path led to a 404. After fixing the return path, gateway headers and separate rate-limit buckets, the live reset returned 204. Old password rejected (401), new login successful (200) in the original workspace. Reopening the used email link offered no reset form. Delivery placement still needs work. |
| Billing | Simulated Stripe events passed. No real Stripe sandbox checkout or live charge. Preserve the existing billing configuration. |
| Compatibility | 14/14 read-only English and Arabic checks on Study in USA passed after rollout. No Study in USA changes. |

The visual journey needed retries. Some concurrent console requests for pages, projects and variables intermittently yielded Cloudflare 1101 before and during qualification. A final repeat of three sets of five reads in sequence and five in parallel returned 200 on all 30 requests. That sample does not establish a fix. Capture request IDs and timings for failed requests, then repeat the full browser journey and run a monitored pilot before opening acquisition.

## Deployment and recovery

Versions checked at 100% after propagation. Each row is independently pinned.

| Worker | Active | Previous |
| --- | --- | --- |
| frontbase-cloud-staging | `ee72f7f6-6156-4287-a2d3-fe613c901a55` | `295a0209-46eb-4d1c-9c7f-f223a0f253cf` console only, `25e93f64-1cef-42a7-adc0-1e62bd4a824f` before the console upgrade |
| frontbase-site | `ca6e27a5-2d47-4a53-beae-80657f93a0bf` | `9a937c26-bca7-49ff-bdde-4ef9f935c701` |
| frontbase-oauth-production | `f5937f39-97d8-4cd5-ae30-c02aff829a9b` | `fce23c8e-6c14-46ea-bc4b-3c9b9a310e42` |
| frontbase-community-sites | `a39776b0-da3a-4620-ae30-e7822ddec552` | Unchanged in this follow-up |

Use the [operator guide](../../examples/marketing/README.md) for draft review, restoring an earlier revision or returning to the previous handler. Keep the additive D1 release table on rollback. The generated site structure, pricing, navigation, arbitrary Worker deployment, secrets and DNS stay outside the visual editor.

The recovery entry wraps the original OAuth module as `relay.mjs`. It serves the HTML root return and a fixed same-origin recovery POST via a Cloud service binding. Ordinary callbacks still delegate to the original relay. Privacy, terms and setup status routes retained their previous responses. A rollback attempt during propagation was refused because the prior version lacked the new binding. Verify bindings and route ownership before any rollback. A full production rollback was not rehearsed. Reverting the recovery path would reintroduce the broken email link.

## Reproduction

- Workspace checks and builds passed serially with `pnpm -r --workspace-concurrency=1 check` and `pnpm -r --workspace-concurrency=1 build`.
- The Cloud visual Playwright journey, local Cloud smoke (29/29), gateway checks (5/5), page targeting (4/4), backend regressions and authentication mutation checks passed. Billing and provider events were simulated locally.
- Run `node --test examples/marketing/managed.test.mjs examples/oauth-relay/recovery.test.mjs` on a Node version with SQLite support. The local root flow exercised draft creation, Builder editing, review, publication, restore and the original site handler. The live owner check must use an authorized platform account.
- Before wider promotion, resolve intermittent request failures, qualify inbox delivery, verify the master account, and run a separate Stripe test-mode checkout. Limit public claims to the verified read-only publication scope.
