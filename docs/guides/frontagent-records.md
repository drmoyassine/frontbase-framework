# Connect AI Agents to a current record

This guide covers the development checkout. Existing deployments and published agent prompts stay unchanged until you upgrade and publish.

## In the dashboard

1. Open **AI Agents → Workspace agent**. Administrators can edit the prompt and loop, test changes, save a draft and publish. The header identifies the active revision. Changing the model has a separate save action in **Settings**.
2. In the seven-tab editor open **Memory**. Older versions group these controls under **Settings → Memory**. Choose **People assigned to this record** or **Members of a group**. Select an **App connection** by name. If your application supplies no choices, enter the identifiers agreed with its administrator. A source ID names the collection. Never put a customer's ID, account password or API token in these boxes.
3. Save and publish. Give the application owner the resulting revision. For a second person, publish their agent with the same memory space, source and record type. Each profile has its own revision and must be assigned separately.
4. The application selects the current record and field and grants access. Choose **Browser**, **Docker** or **Remote** under **Published access** and run the check on the published profile. A successful check reports reachability without displaying the value. A missing value, missing assignment, wrong revision or lack of permission prevents a successful check. Publishing a new revision requires review of its grant.
5. Ask a question in workspace chat. Open **Memory explorer** to see the configured source and the result of a fresh check for the selected runtime. Browser, Docker and remote permissions are separate. A successful check confirms access to the record only. It does not check provider availability. Linked chat uses the live reference and current question. Old messages, tools, private notes and pending corrections are excluded. Use a new question after a correction syncs. For personal offline chat, use **Personal** instead.

**Copying an identifier.** For a profile dedicated to reading codes, test this instruction in a draft before you publish it.

> Read the approved record. Treat identifiers as text. Copy the entire requested value from start to finish, preserving every digit in order. Return the value only. If absent, say unavailable.

The [Nano replay](../evidence/frontagent-memory.md#sprint-2k4) preserved the four-digit values in all 60 cases. Some replies included a label. Test your own formats, especially leading zeros. Use the application's approved field directly if another system needs an exact machine-readable value.

**When access changes.** For a linked answer, the harness rechecks the assignment and field before inference. It holds the answer until it verifies the same reference again. A failed check withholds the answer. This adds latency and cannot recall data already sent to an authorized model. Ordinary chat continues to stream. A rollback publishes a new revision, so review its assignment before using the restored profile.

**Visitor agents** opens the existing Local Edge profile editor on eligible self-hosted workspaces. **API keys** manages FrontAgent keys. Other Edge API keys stay in Settings. The presence of a visitor profile, model or API key does not grant access to a workspace record. Cloud and non-admin users retain the controls their account already permits.

## First messages in browser chat

With the original Workspace Agent prompt and Smart mode, the browser can use shorter instructions for a first text message when no tool or extra context is needed. The wording depends on the model and can change how the assistant introduces itself. Save a custom Persona or other instruction to keep your own wording on every turn.

For a qualifying first message with default generation settings, the browser can count through a short range of integers or calculate an exact integer answer directly. An explicit request for the title of one page by ID or for Local Edge health can also use an authorized read. These reads require their published grant and a valid response. Linked records still use the assigned source and a fresh permission check.

For visitor chat, **Chat saving is on** refers to the conversation store. Use **Prepare this device** while connected and wait for **Offline model ready** before relying on a browser model offline. After an interruption, retry while connected. The downloader can reuse a verified partial file when the server supports matching byte ranges. A Docker agent still requires a connection to its server.

## Personal memory and review

In workspace chat, open **Saved chats, notes and search**. Turning off chat saving changes the heading to **Temporary chat, notes and search**. Saving chat text, allowing manual edits, and including notes in browser replies are independent choices.

- **Use for** sets availability until removed, or for 1, 7 or 30 days from saving. **Expire now** immediately excludes a note from new retrieval. Expiry leaves the note available to its owner for review. It is evaluated on the device clock and is unsuitable as an access control or a hard deletion deadline.
- **Details** shows the last change and one prior text revision. **Restore previous text** keeps the current expiry. To allow recall again, choose **Reactivate** separately. **Forget** removes the note and undo revision from the active store and queues deletion for sync. Messages that already quoted a note remain part of their own conversation.
- Two edits against the same base require review. Both competing versions stay out of new recall. **Keep synced version** discards the conflicting offline edit. **Use my offline change** queues it against the current version. A disconnected device can only apply changes it has received. Check pending changes before clearing local storage.
- **Memory explorer** shows the working state, message sources and corrections inside the current history window. **Test → Stats** separates reserved capacity, required input, allocated tokens and omitted items. The editor shows the static prompt. The inspector does not copy injected reference text. Hosted token measurements appear only when provided.

## Optional named connections

The host can attach an optional `choices` callback to its existing workspace connection. Return only labels and presets that this authenticated user may see. Each name can include the record type and a short description of the policy. A policy label is informational. The application continues to select the record and authorize every read, including after a user edits the identifiers manually. This example assumes an application-provided membership lookup.

```ts
const workspaceMemory = Object.assign(connection, {
    async choices({tenant, user}: {tenant: string, user: string}) {
        if (!await canViewEquipment(tenant, user)) return []
        return [{
            name: 'Service jobs',
            policy: 'Assigned equipment only',
            preset: {preset: 'record' as const, space: 'work', source: 'service', entity: 'job'}
        }]
    }
})
```

Return a group preset such as `{preset:'shared',space:'work',audience:'operators'}` only with a group-aware host resolver. The record adapter below is for current records. The editor accepts up to 50 options with labels up to 100 characters. Use public configuration labels only. Keep names, subject IDs, grants and private values out of them.

## Application-owned learning

Run `node packages/backend/test/record-learning.mjs` after building the backend. [This executable example](../../packages/backend/test/record-learning.mjs) separates an application observation, an operator proposal, human approval, publication and authorized use. A separate ledger confirms the action and its outcome. A correction that records harm triggers review. A reviewer can restore an earlier version only if its source is still authorized. The example uses synthetic memberships and receipts. Replace those callbacks with your own signed-in assignment and workflow lookups. The application owns the review action. Workspace chat cannot promote its own answer to shared guidance.

## In the application

The application supplies the assignment. Installing the dashboard alone leaves access closed. The [example application](../../packages/backend/test/record-application.mjs) uses disposable accounts and in-memory assignments. In a real integration, query the application’s authoritative, current authorization data on every lookup. Use independently approved user and agent permissions. Do not copy the example's owner roles or use its mock completion as a provider.

```ts
import { createApiApp, recordMemoryConnection } from '@frontbase/backend'

// deps contains the existing database runner, session secret, user store
// and principal resolver. The application implements lookupApprovedAssignment.
const workspaceMemory = recordMemoryConnection(async ({ tenant, user }) => {
    const row = await lookupApprovedAssignment(tenant, user)
    if (!row) return null
    return {
        user: row.userId,
        agent: { id: row.agentId, revision: String(row.approvedRevision) },
        scope: {
            tenant: row.tenant, workspace: row.workspace, preset: 'record',
            space: row.space, source: row.source, entity: row.type, record: row.recordId,
        },
        key: row.approvedField,
        userGrant: row.userGrant,
        agentGrant: row.agentGrant,
    }
})
const app = await createApiApp({ ...deps, workspaceMemory })
```

The import above is for workspace development. Both grants specify access (`read` or `write`) and the allowed destinations. Grant only the destinations that should receive this field. The workspace adapter expects the authenticated tenant as workspace ID and `workspace.<user ID>` as agent ID. Resolve and verify the relationship from the authenticated session. Reject deleted, ambiguous or expired relationships. Never populate grants, current record, approved revision or field from request parameters or a model response.

**Data ownership.** The adapter reads the approved entry in Frontbase memory. It does not replicate application tables. The host must write or update that entry from an approved source. Treat field names as part of the access policy. Store an operation ID and expected version for edits. Handle conflicts explicitly. The [round-trip test](../../packages/backend/test/record-connection.mjs) shows how to seed, correct, retry, reject another field and delete a value.

**Offline corrections.** For an application with device enrollment, create [recordMemoryDevice](../../packages/backend/src/api/record-connection.ts) per request with the same database, secret and connection, a session-version-checked authentication callback and a callback that verifies the enrolled device and returns its ID and generation. Authenticate the device independently of client-supplied IDs. Call `issue()` to obtain a permit and `exchange(permit)` to load or save the approved field. Use the existing encrypted [offline queue](../../packages/agent/src/control-plane/offline-memory.ts) on the device. A cached record may be read for the life of its permit (14 minutes by default, 15 maximum). On expiry lock reads and preserve pending edits for review. Live chat still requires current access. Personal offline history follows [separate rules](offline.md).

**Removal.** Revoke either grant or remove the assignment in the host. Rotate the device generation or remove its enrollment to invalidate exchange permits on reconnect. Already disconnected devices cannot observe revocation until reconnection or permit expiry. Deleting the underlying entry is a separate authorized operation. If erasure is required, delete the entry with its current version before retiring the final authorized writer. Set the agent back to **Personal** and republish to stop requesting a linked reference. Disconnect the host adapter after retiring its assignments.
