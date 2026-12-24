# FrontAgent foundation handoff

This guide covers the development branch after [F6.3](../evidence/frontagent-foundation-f63.md). Match the package and host to the [F7 evidence](../evidence/frontagent-foundation-f7.md) before relying on a capability. The public version number alone cannot identify a development build.

## Choose a runtime

| Capability | Browser | Docker Hosted | Remote |
| --- | --- | --- | --- |
| Signed-in workspace | wllama on the device | Configured llama-server binding | Connected model through the host |
| Studio | Published Prompt, Loop and Settings | Same revision | Same revision, within provider support |
| Local model selection in qualification | Nano, Mini, Vision (text), stock Qwen | Stock Qwen | Workers AI Gemma as one provider example |
| Inference without a network | Prepared device and local assets | Reachable server on the local network | Requires provider connectivity |
| Visitor | Published browser profile | Published Docker profile | Unsupported |
| Visitor authority | Public policy and optional local clock | Same restricted policy | No visitor route |
| External service | Browser session required | [API and MCP](self-host-docker.md) when configured | Provider behind the authenticated application |
| CPU threads | Requested in the device profile, verify actual count | Configure on the server | Provider controlled |

Read the [browser setup](frontagent-browser.md), [offline limits](offline.md) and [deployment matrix](deployment-support-matrix.md). A larger context or a vision profile does not establish support for all inputs. A browser copy of the weights does not provide access to a disconnected server's tools.

## Administrator smoke test

1. In **AI Agents** open the workspace agent. Save the current revision and runtime selection. Use a private test workspace with two distinct records. Start with one read-only capability and a denied write.
2. In **Prompt**, order the instruction sections and inspect their preview. Review live context, tools and skills. Keep credentials outside instructions and examples. In **Loop** select Smart for automatic routing. Use Direct to check a response without tools. In **Settings** choose the model, context and service limits supported by the selected runtime.
3. Save the draft, try an ordinary question in **Test**, then ask for a specific record. Check the selected source and returned fields. Ask an ambiguous follow-up, correct the target and cancel a second attempt. A wrong record, an unexpected call or an effect after cancellation blocks handoff. Verify access through the tool audit, even if the answer sounds plausible.
4. Publish explicitly and save any separate model setting. Start a fresh chat. Verify the active revision, the read and a denied action. Test the same revision after a runtime switch. Record permission, inference and response quality separately.
5. For shared memory follow [record assignments and access checks](frontagent-records.md). Recheck access after a revision change. A visitor needs a separate public profile. Test the visitor link without an admin session before embedding it. Never copy workspace credentials or a private prompt into a visitor profile.

### Saved metric smoke test on the Module 4 branch

Use an isolated workspace with the original Smart instructions, no skills or additional tool guidance, and a read-only page list. Enable **Settings → Response settings → Allow cards and metrics in replies** and publish. In ordinary persistent workspace chat on a prepared device, ask “How many pages can I access?” Save the metric with a new title. Create a page, then reopen the view under **Saved chats, notes and search**. Verify the label stays the same and the count increases by one.

Use **Rename view** to edit an existing title. If that name is taken, enter a different one. If another tab changed or deleted the view, cancel the edit and reopen the current entry. Deleting removes the device copy. The definition does not sync to other devices.

A live metric checks the published grant when opened. The count expires after one minute or when the document is hidden. Refresh to check access again. Use **Refresh count** after changes outside this browser. A disconnected device should show that the count is unavailable. Previously saved snapshots retain their original values. To roll back, publish the previous revision with views off. See [limits and evidence](../evidence/frontagent-module4.md) before reusing this path.

### Try the visual loop

Open the Workspace Agent editor and choose **Loop → Visual loop**. In Smart or Tool loop, give the draft a permitted read tool and at least two model passes. Drag **First**, **Next** or **Image** from **Choose route** onto the top of **Check context**. The selected condition sends a matching turn directly to the model without tools. The first two conditions refer to the messages in context. Use **Skip tools when** to make the same edit by keyboard or remove the exception.

Pick **Check & run** to review the write policy. Pick **Reply** to enable visual replies. Switch to **Steps** and verify the same settings. Save a draft, test it and publish only when ready. Restore a previous revision from history to undo the policy change. Node positions are temporary.

With **Test** open, run a message, then move **Replay test events** to inspect the observed path. This only replays local observations. The panel clears them on session change or close. Token counts appear when reported. A browser context count includes the current context. A hosted pass can report separate input and output. A missing count is unknown.

For a self-contained display, try “Show a bar chart titled Capacity. Lake has 31 and River has 19.” With the factory Smart profile, “Visualize: Site|Units;Lake|31;River|19” allows a choice between two validated displays. Copying a number from a different row is unnecessary because the host fills the cells. See [coverage and limitations](../evidence/frontagent-module5.md).

### Check the current browser

In **AI Agents → Workspace agent → Prompt → Live context**, enable **Current screen name**. Choose **Enable in Test**, then open **Test**. **Check screen** shows the section, window dimensions and horizontal overflow. **Request Tools panel** asks before opening Tools. Choose **Decline** to leave it closed. Choose **Open once** to expand the section. Neither choice changes tool access or publishes a draft. If the panel disappears or becomes unavailable during review, the check stops. Return to the editor and start a fresh check. Never substitute another panel with the same name.

**Share with WebMCP** appears when the browser offers a registration API. Choose it only when you want to share these capabilities with browser agents. Use local Test on older experimental Chromium builds such as 151, where a browser agent can retain access to a name across a new grant. The local option works without WebMCP. Both stop on panel close, hidden document, navigation, account or project change, or after two minutes. Select **Stop browser checks** to end earlier. A pending review expires after 30 seconds. A new session needs fresh consent. A declined action closes the requesting inspector handle.

A trusted DevTools host that already owns the approved tab can use the [scoped inspector](../../packages/agent/src/control-plane/screen-inspector.ts) with a browser that can consume WebMCP tools. The host selects the exact URL from trusted configuration and retains the browser handle. Within the source workspace, with a Playwright Page, for example, the host can call the following code after the operator starts sharing.

```ts
import { connectScreenInspector } from '@frontbase/agent/control-plane'

const inspector = await page.evaluateHandle(connectScreenInspector, approvedEditorUrl)
try {
    const screen = await inspector.evaluate(session => session.check())
    // Use the four diagnostic fields locally. Opening Tools is a separate request.
    await inspector.evaluate(session => session.requestTools())
} finally {
    await inspector.evaluate(session => session.close()).catch(() => {})
    await inspector.dispose()
}
```

Keep the debugger, page object, URLs and arbitrary evaluation outside agent control. The inspector itself cannot discover tabs, approve its own request, inspect arbitrary fields, capture screenshots or change the project. A debugger with full page privileges remains trusted infrastructure. For browser support and limitations see [Module 6 evidence](../evidence/frontagent-module6.md).

## Review a hosted transfer

In the published Workspace Agent, use **Loop → End turn** to set two independent choices. Save and publish the revision before testing in the workspace chat.

- **Offer a hosted second opinion after a reply** lets the operator choose an available hosted destination. An empty list permits all available hosted destinations when enabled. Add up to four specific source and model pairs to restrict it.
- **After a failed reply** offers up to four fallback models in the order you set. An empty list disables fallback. A successful or cancelled turn does not trigger recovery.

Open **Ask a hosted model** or **Review fallback models** after a text turn. Check the destination and replace the message with only the text you want sent. The Workspace Agent receives that text and its workspace instructions and skills. Named reviewers receive the text and their own published public instructions. Keep secrets out of all of these. The transfer omits prior exchanges, live context, notes, attachments and tools. Offline chat never queues a transfer for later.

**Send text** streams a second opinion in the open chat. **Run in background** and **Send to approved models** save one current run per workspace owner on the server. Background operation requires an active published profile and personal chat storage. Temporary, linked-memory, draft and visitor sessions cannot start these runs. Named reviewers are available on Docker Hosted.

Reopen chat in the same session and profile revision to check progress. **Reconnect** reads status only. **Cancel background run** stops further attempts and discards any late reply. A provider may already have received and billed a request. **Clear result** removes the stored answer. A new run replaces it. A changed sign-in or profile can make the previous result inaccessible without deleting it.

A fallback can advance if a destination is missing, unavailable before dispatch or returns HTTP 429 or 503 before an answer. If delivery is uncertain or a stream breaks, the run stops. Check the provider before manually requesting another answer. A host that shuts down may leave an interrupted run. See the [local qualification and limits](../evidence/frontagent-module7.md).

### Ask a reviewer

1. Publish the Docker visitor profiles you want to use as reviewers. Enable second opinions on the workspace profile and permit its Docker destination.
2. Open **Ask a hosted model**, select Docker and choose a published revision under **Who should answer?** Edit the outgoing text. **Send text** streams one answer. **Ask reviewer in background** saves it for later.
3. For a separate opinion on the same material, choose **Compare with** and **Compare in background**. This appears only when two distinct reviewers are available and the parent permits two passes and at least two output tokens. Both reviewers see exactly the same text, unless an exact-field check gives each one its own question. Neither sees the other’s reply. They run in sequence and share the deadline. Each gets half the output allowance, rounded down.
4. Check the names and revisions beside the answers. Cancelling the parent discards incomplete results. If a published reviewer changes, start a fresh review before using the new revision.
5. To require an exact value, tick **Require an exact field value in this run** and pick one `Label: value` line of your own text for each reviewer. Each reviewer then receives your text plus one question about its field. The server stores the replies only when every one is that field’s exact value. A copy of the whole labeled line, in the spacing it was written, is accepted without its label. Any other reply, including a different case, discards the whole set and the run shows `unverified`. No value is copied from your text into an answer. The check applies to background runs only, so **Send text** is hidden while it is on.

The parent supplies no tools, private instructions or memory to reviewers. An exact-field check never widens what a reviewer may receive: it adds one question built from a label you chose from your own text. See the [reviewer tests](../evidence/frontagent-module8.md).

### Schedule a review

On a self-hosted Compose installation with Docker Hosted enabled, select one or two published reviewers as above. Open **Schedule this review** in a saved workspace chat. Ordinary messages and one-off handoffs never opt you in.

1. Review the message, choose a future time in the next seven days and set a limit of 1–12 runs. Repeats use elapsed intervals of 15 minutes, one hour or 24 hours. Times display in the original browser time zone. A 24-hour repeat can move by an hour on a daylight-saving change.
2. With two reviewers and multiple runs, choose whether to continue, pause on different replies, or finish early on matching replies. These rules compare trimmed text, including case. Agreement cannot establish whether a claim is true.
3. For a labeled record, put one field per line, such as `Region: West`. Choose **Require an exact field value** and assign a field to each reviewer. Each sees the full message plus the displayed question. Only unique labels are eligible. Use short English labels containing letters, digits, spaces, underscores or hyphens and start with a letter. The server checks each answer against its assigned value after trimming outer whitespace. It accepts the bare value or the complete original line exactly as written, such as `Region: West`, `Region : West` or `Region:West`, in any spacing the field list accepts. In the second form it removes only the assigned label and separator from the reply itself. A different label, a line that is not in the record, extra text or changed case fails the check. If either check fails, it stops the schedule and withholds the entire result. This verifies a copy against the supplied record. It cannot verify the record itself.
4. Check the cost limits and choose **Save message and schedule**. This saves the message on your server, including across sign-out. Use non-sensitive text. No session credentials, files, linked data, browser context, tools or actions accompany it. The input stays fixed, so this cannot monitor a changing data source.
5. Reopen chat and expand **Scheduled review** to see the latest result and activity. Pause between runs, resume, or cancel, including during inference. Cancellation prevents further dispatch and discards late results. It cannot recall text already sent to Docker. Clear the finished review and its activity before approving another.

The clock checks roughly every 15 seconds on a running host. Each slot has a five-minute start window. A late or paused slot is skipped once the window closes. Resuming within it can still run that slot. Scans are serial on the Docker host, so a long generation for one administrator can delay another administrator's slot within the same five-minute window. A restart preserves the schedule, including its original expiry. A claimed run with an uncertain outcome consumes its allowance and stops without retry. Profile changes and credential revocation invalidate approval. The next check drops the saved message when the schedule ends. A completed result remains until cleared or withdrawn. See [the schedule tests](../evidence/frontagent-module8.md#scheduled-reviews).

## Integrate an application

Use **one** import path from the tested archive. The standalone is `@frontbase-framework/agent/control-plane`. In the full package use `@frontbase-framework/frontbase/agent/control-plane`. Pin the exact archive integrity and your lockfile. Keep the application editor and authorization in the application. Use the shared definition as the revision contract.

```js
import {
  parseFrontbaseWorkspaceDraft, definitionFromFrontbaseWorkspace,
  frontbaseWorkspaceFromDefinition, workspaceGrants
} from '@frontbase-framework/agent/control-plane'

const draft = parseFrontbaseWorkspaceDraft({
  name: 'Inventory',
  systemPrompt: 'Show stock levels.',
  tools: ['inventory_read'],
  skills: [],
  loop: { mode: 'smart', writePolicy: 'deny' }
})
if (!draft.ok) throw new Error('Invalid agent draft')
const definition = definitionFromFrontbaseWorkspace(draft.value)
const profile = frontbaseWorkspaceFromDefinition(definition)
const authorized = [{ name: 'inventory_read', write: false }]
const tools = workspaceGrants(profile.loop, profile.tools, authorized)
```

This example validates and converts a draft. It does not publish it, authenticate anyone or bind a live tool. Replace the example list with the host's grants for the authenticated caller, workspace and record. Store identity, definition, revision and publication state together. Never accept a client-specified tenant as authorization.

- **Extend tools** by registering a stable name, minimal schema and description, read/write classification and a scoped handler. Validate arguments and resolve the target again on the server. Reauthorize at execution and before releasing protected output. A successful model proposal grants nothing. Require approval where policy demands it and deduplicate writes across retries.
- **Extend a model provider** at the transport boundary. Resolve the active profile, tools and skills through `resolveWorkspaceTurn` and `resolveWorkspaceInstructions`. Use [the hosted adapter](../../packages/backend/src/api/routes/workspace-harness.ts) or [the device bridge](../../packages/agent/src/browser-turn.ts) to enter the [shared loop](../../packages/agent/src/workspace-turn.ts). Carry forward the signal, timeout, history, budget and finish reason. Keep provider secrets on the server. Avoid a second loop in a provider plug-in.
- **Extend retrieval** only after the host filters the catalog and records to authorized candidates. Refresh on changes to data, grants, profile or model. Recheck selected evidence at release. Untrusted content belongs in reference data, never in system instructions. A request to share a subject does not authorize every user who mentions it.
- **Test an extension** with an empty grant set, a missing field, two conflicting sources, a revoked assignment, an interrupted stream and a rejected write. Include identifiers that are prefixes of other identifiers. Confirm denied and cancelled turns have no unapproved effects. Keep raw prompts, credentials and private notes out of telemetry.

## Upgrade and rollback

1. Record the installed application revision, package integrities, profile revision, model ID, deployment configuration and schema version. Back up the database and persistent volumes. Sync pending offline work and keep unsynced devices intact.
2. Upgrade a disposable instance first. Round-trip the draft through the adapter above and compare the prompt, tool grants, settings and scope. Check existing private and visitor profiles separately. Review any unsupported configuration explicitly. Rehearse a disconnected restart and a reconnect against synthetic data.
3. Stage the app, console assets and model manifest as a matching set. Recheck setup closure, login, deployment bindings and isolation. Follow the [deployment update guide](updating-deployed-frontbase.md) for the target. Verify the revision and the same read-only checks on the intended host.
4. If the problem is confined to instructions, restore the previous published revision from revision history and recheck grants. Restore the separate model selection if it changed. If the runtime changed, return the application, console and configuration to the previous compatible build. Only restore a database snapshot as an explicitly approved recovery operation after reconciling newer writes. Preserve device queues. Verify source checks, active revision, cancellation and public access again.
