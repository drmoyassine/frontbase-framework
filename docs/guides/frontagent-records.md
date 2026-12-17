# Connect AI Agents to a current record

This guide covers the development checkout. Existing deployments and published agent prompts stay unchanged until you upgrade and publish.

## In the dashboard

1. Open **AI Agents → Workspace agent**. Administrators can edit the prompt and loop, test changes, save a draft and publish. The header identifies the active revision. Changing the model has a separate save action in **Settings**.
2. In **Settings → Memory**, choose **Current record**. Enter the memory space, source ID and record type agreed with the application owner. A source ID names the collection. Never put a customer's ID, account password or API token in these boxes.
3. Save and publish. Give the application owner the resulting revision. For a second person, publish their agent with the same memory space, source and record type. Each profile has its own revision and must be assigned separately.
4. The application selects the current record and field and grants access. Open **Check browser access** on the published profile. A successful check reports reachability without displaying the value. A missing value, missing assignment, wrong revision or lack of permission prevents a successful check. Publishing a new revision requires review of its grant.
5. Ask a question in workspace chat. Open **Memory explorer** to see the configured source and the result of a fresh check for the selected runtime. Browser, Docker and remote permissions are separate. A successful check confirms access to the record only. It does not check provider availability. Linked chat uses the live reference and current question. Old messages, tools, private notes and pending corrections are excluded. Use a new question after a correction syncs. For personal offline chat, use **Personal** instead.

**When access changes.** For a linked answer, the harness rechecks the assignment and field before inference. It holds the answer until it verifies the same reference again. A failed check withholds the answer. This adds latency and cannot recall data already sent to an authorized model. Ordinary chat continues to stream. A rollback publishes a new revision, so review its assignment before using the restored profile.

**Visitor agents** opens the existing Local Edge profile editor on eligible self-hosted workspaces. **API keys** manages FrontAgent keys. Other Edge API keys stay in Settings. The presence of a visitor profile, model or API key does not grant access to a workspace record. Cloud and non-admin users retain the controls their account already permits.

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
