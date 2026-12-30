# Work offline and sync with your Frontbase deployment

This guide describes the **source implementation under test**. The published 0.6.0 packages predate it. Use a single-site deployment with a stable `SESSION_SECRET`, the normal backend database and migrations, same-origin assets, and HTTPS or localhost. Use a trusted Chromium profile with service workers, Cache Storage, Web Locks, IndexedDB, OPFS and WebAssembly available. Keep enough disk space for the selected model, application assets and local data. A private browsing session or storage eviction can lose unsynced changes.

**Saving and sync are on by default.** Sign in once while online, or open an eligible public app. Large language model files are separate and load when you first use or explicitly download the browser model. On a shared device, turn off saving before starting a conversation. Guest text also syncs to this deployment.

### Keep public Saved View records on a device

**Deploy the complete browser bundle together.** Keep the generated `offline-db/runtime-…/` directory, its worker entry points, manifest and service worker from the same build. A change to the runtime creates a new directory name. A completed installation can reuse exact database files locally. This does not cache live record responses or extend their expiry. Clients with older workers may still download these dependencies again until updated.

**Change coverage in Builder**

1. Open **Data Inspector** from a data source and select a table, or open a Saved View. Expand **Offline coverage**. Only administrators on single-site deployments can change it.
2. Choose **Viewed records only**, **Keep full list on device** or **Saving off**. To remove an override, choose **Use deployment default** for a table or **Use table default** for a Saved View. The panel lists approved paths, component versions, retained fields and storage limits.
3. Click **Save coverage**. This updates the policy immediately for subsequent online checks, independently of **Save View** and publishing. If another administrator saved first, reload the settings before retrying. Reopen the public page online to prepare the new copy after a policy change.

A table setting covers the approved bindings on that source, schema and table across configured languages. A Saved View override takes priority except when table saving is off. No other tables or private records become available. Already disconnected devices keep their previous copy until expiry or an online check.

**Set deployment limits**

In the M6 source branch an operator can grant anonymous, single-site access to a specific published list. Without a matching policy, existing deployments save no list records. Set `FRONTBASE_OFFLINE_LISTS` to one JSON string on the server. This example uses two different lists. Substitute the deployed origin, path including any query, component ID, source ID, table, Saved View ID and public response fields.

```json
{
  "origin": "https://example.org",
  "deployment": "public-reference-v1",
  "lists": [
    {
      "path": "/explore/",
      "component": "campuses",
      "source": "directory",
      "table": "institutions",
      "view": "usa-institutions",
      "fields": ["title", "city"],
      "coverage": "viewed",
      "allowPin": true
    },
    {
      "path": "/stations/",
      "component": "reference",
      "source": "operations",
      "table": "public_stations",
      "view": "published-stations",
      "fields": ["code", "title"],
      "coverage": "pinned",
      "maxRows": 400,
      "maxBytes": 1048576,
      "maxAgeMinutes": 1440
    }
  ]
}
```

- Set `allowPin` to `true` to let administrators pin a list that starts in viewed mode. Rules with `coverage` set to `pinned` already allow it. A selection can enable full-list storage only if every affected rule permits it. Keep deployment identifiers distinct when reusing a host for a different site.
- Include `schema` when specified by the binding. Use `version` for a named block version. The default is `default`. Configure localized routes separately. Omitting `view` allows the exact source, schema and table **only at this route, component and version**. A Saved View is still required. Overlapping matches grant nothing.
- **Viewed** is the default. Only visible rows of a hydrated Grid, DataTable or Repeater in a visible document qualify. The browser requests their stable IDs again without credentials. The server applies the published view and projects the allowed scalar fields. Treat these as public on a shared browser profile. A visibility signal is a storage optimization, never proof of authorization.
- **Pinned** starts when someone opens the configured list online. It pages through the bounded published results, including unseen rows. It uses the published filters, independent of the visitor's temporary search. Only a complete set replaces the previous one. Totals and unique IDs are checked across pages. This cannot guarantee one database snapshot during concurrent edits.
- Each rule defaults to 100 rows, 1 MiB of JSON and 24 hours. Maximums are 2,000 rows, 8 MiB and seven days. The shared 32 MiB eviction budget covers stored list payloads in this profile, excluding PGlite and shell files. Browser storage can be evicted independently.

**What happens on refresh**

For a viewed list, the browser checks the installation without sending saved IDs, then rechecks retained IDs in batches of at most 20. The server reads the current public projection and approved translations. Unchanged batches can return an empty response. Changed batches include new values and identify removals. The local count is the number saved on this device. A filtered or deleted row disappears after successful refresh.

Each list and language has its own checkpoint. The browser commits the complete update and checkpoint together. After an interruption, reopen Saved records and press Refresh to retry. A temporary failure keeps the previous copy until expiry. A confirmed denial or scope mismatch discards the affected copy. Reopen the public list online to start again after a scope change. Existing copies without checkpoints get a full retained-ID check first. This behavior does not queue writes.

**Before expanding coverage**, test reconnect time on the intended device. With 12 IDs per request, refreshing 100 retained records takes nine batches per language. At 2,000 it takes 167 even if nothing has changed. Keep the default for ordinary browsing. Test a larger grant with your actual network and expiry requirements. An offline device cannot receive an immediate remote wipe. See the [local compatibility matrix](../evidence/m6-sync-compatibility.md#p21--local-coverage-and-limits).

**When several tabs or deployments share a browser**

- An open records viewer reads updated copies when another tab commits a change. A random change token is the only value placed in the notification. Each tab reads the shared device database. A stale Builder settings save requires **Reload** before retrying.
- When an offline copy reaches its age limit, it disappears from the viewer. Suspended tabs check again on return. A successful full check can renew a copy. Adding a newly viewed record alone cannot extend the deadline for older rows.
- Give each replacement site a **new deployment identifier**, even if it uses the same hostname and URLs. Before requesting list data the browser checks the server's deployment identity and publication without sending saved row IDs. A confirmed change of deployment removes the previous site's copies across routes and languages. A change to a list's allowed fields invalidates its old projection on the next check. Reopen the public list online to prepare the replacement.
- Until an online check or expiry, a disconnected device cannot know that a deployment or permission changed. Saving is for anonymous public material on a trusted browser profile. A different site operating under the same origin can access that origin's browser storage. Use separate origins for separate trust boundaries.

Wait for **Saved records on this device** before disconnecting. Scrolling or leaving during a write cannot guarantee that the newest row is saved. Bookmark `/frontbase-admin/frontagent/records.html` or append `#ar` for Arabic controls. This separate, read-only viewer searches local copies across languages. Refresh it online or reconnect with it open to check every retained list. A mounted list refreshes its own saved IDs on reconnect. Removed IDs disappear, a denied request clears the list and a temporary outage leaves the previous unexpired copy. A disconnected browser cannot learn about revocation until it reconnects. **Clear records and stop saving** removes local list data and opts out.

Keep sensitive information, personal manifests, bookings, writes and operational decisions that require current authoritative state online. This feature does not provide private offline credentials, an offline replica of arbitrary pages or a guarantee of availability during outages.

### Prepare the workspace from local media

Use this option with a built source checkout on Node or the source Docker Compose stack. It replaces the download source only for authenticated workspace model assets. The browser still installs its own copy. A public visitor embed has a separate installer. This option does not provision a public visitor, a Cloudflare Worker, Vercel, another identity provider or remote inference.

1. On a build machine, build the framework and stage the application, dependencies or container images for transfer. Keep the model directory outside the repository and web root. Use the exact revisions and files in [the browser catalog](../../packages/agent/src/browser-models.ts). Obtain the weights, encoder and tokenizer under their applicable licenses.
2. From the repository root, create a new directory. Paths below are examples. The script checks byte sizes and SHA-256 pins. It never downloads files or overwrites an existing directory.

```sh
node scripts/self-host/prepare-models.mjs /srv/frontbase-models \
  encoder=/media/model_int8.onnx tokenizer=/media/tokenizer.json \
  nano=/media/LFM2.5-230M-Q4_K_M.gguf mini=/media/LFM2.5-350M-Q4_K_M.gguf \
  vision=/media/LFM2.5-VL-450M-Q4_K_M.gguf \
  vision-projector=/media/mmproj-LFM2.5-VL-450m-Q8_0.gguf \
  qwen=/media/Qwen3.5-0.8B-Q4_K_M.gguf
```

3. Include both MiniLM files and the selected browser decoder. Docker Hosted needs the decoder for `FRONTAGENT_PROFILE` (default `qwen`). With `FRONTAGENT_VISION=1`, include `qwen-projector=/media/mmproj-F16.gguf` for Qwen or `vision-projector=/media/mmproj-LFM2.5-VL-450m-Q8_0.gguf` for Vision. Nano and Mini support text only. Mount the verified directory read-only. Never modify active media in place.
4. For Node set `FRONTBASE_OFFLINE_MODELS_DIR` to the absolute directory seen by the Node process. For Compose set `FRONTBASE_MODEL_MEDIA` to the absolute **host** directory in `.env`. With all images preloaded, run `docker compose -f docker-compose.yml -f docker-compose.offline.yml up -d --no-build --pull never`. The overlay replaces the hosted model volume with a read-only bind mount. Remove the overlay to return to the normal model volume. Configure internet isolation separately at the deployment boundary.
5. Reach the local application on localhost or trusted HTTPS. Sign in locally, select the provisioned browser profile under **AI Agents**, download the model and optional image support, then enable offline reopening below. Keep the host accessible until both installation and offline reopening are ready. A missing or corrupt model fails locally. Correct the media and retry. The server will not contact the Hub as a fallback.

To search only personal notes in a browser chat, enable notes in the published profile and start the question with `/notes `. This uses the current question, excludes other chat turns, attachments and tools, and asks for more information if no evidence qualifies. The answer still uses the agent's instructions and local model. For automatic retrieval from one personal note, enable notes as the only reference source and choose a reference limit of one. Check important answers against the source.

### Install a published visitor agent without internet access

A first visit needs access to the local Frontbase site. The site and the visitor can be isolated from the internet throughout. After preparation the visitor can close the browser and reopen the saved chat even when the site is unreachable. Use the single-site Node or source Compose deployment and trusted HTTPS or localhost.

1. Choose the browser model in a published visitor profile. Use only files you have permission to redistribute. Anyone with that profile link can download its selected model. With the local clock tool enabled, visitors can also download the two MiniLM files. Visitor chat is text only, including on Vision.
2. On a built checkout, stage a **new, separate** directory outside the web root and Docker build context. For example, prepare Nano with the following command. The helper checks sizes and SHA-256 digests without calling the Hub.

```sh
node scripts/self-host/prepare-models.mjs /srv/frontbase-visitor-models \
  encoder=/media/model_int8.onnx tokenizer=/media/tokenizer.json \
  nano=/media/LFM2.5-230M-Q4_K_M.gguf
```

3. Transfer the directory to the isolated host. For Node, set `FRONTBASE_VISITOR_MODELS_DIR=/srv/frontbase-visitor-models` and restart the server. For Compose, set `FRONTBASE_VISITOR_MODEL_MEDIA=/srv/frontbase-visitor-models` in `.env` and add `-f docker-compose.visitor.yml` to the existing Compose command. The following example keeps both public and private media on the local network. It assumes the private media above and all container images have already been prepared.

```sh
docker compose -f docker-compose.yml -f docker-compose.offline.yml \
  -f docker-compose.visitor.yml up -d --no-build --pull never
```

   If your host accepts only one Compose file, select **docker-compose.visitor-host.yml** and set the same `FRONTBASE_VISITOR_MODEL_MEDIA` variable. This entry point includes the regular stack and the public visitor overlay. It requires Compose support for a list of paths in `include`. Check the resolved mount with `docker compose -f docker-compose.visitor-host.yml config` before deployment. The directory must already exist on the Docker host. Private models still use the regular defaults.

4. Open `/frontbase-admin/frontagent/visitor.html#profile=<published-profile-id>` on the same site. Check for **Files come from this site**. Choose **Offline access → Prepare this device** and wait for **Offline model ready**. Reopen the same link in the same browser profile with the network off and send a message. Preparing the device enables saved chat and sync. First use can also download files on demand.

Browser visitors can expand **Model licenses** without connecting to a third party. The notices cover the available families. Review redistribution terms for the files you select, including the LFM commercial use conditions. For initial installation the browser must reach this site over HTTPS or loopback. A device can report no internet connectivity even when that local origin is reachable.

The visitor overlay mounts only the approved public directory read-only. It can run alone if other services are already provisioned or disabled. It does not disable internet access or prepare hosted inference. Without the overlay or Node option, the regular public download source remains in use. Private workspace media is never a fallback. Keep the two mounts distinct.

If preparation fails, check the published model, the file set and free browser storage. Correct the media offline, mount a verified replacement and retry. Never edit active media in place. Missing or invalid files fail locally. Publishing a different model changes new downloads immediately. A device that already received public files can keep them while disconnected. Reconnect and prepare again after changing the published profile.

### Use the builder

1. Sign in as a workspace manager. Frontbase opens encrypted local storage, starts sync and saves the page list, published agent configuration and app files in the background. In **AI Agents → Workspace agent → Settings → Offline access**, check for **Saving locally and syncing**. Use **Save** as usual. With local storage available the builder journals an existing page before sending the edit to the server.
2. The open session can keep working during a connection loss. To reopen private pages after closing the tab or reloading offline, set a unique offline passphrase of at least ten characters and select **Enable offline reopening**. Wait for **Ready for offline reopening**. For offline replies use a Browser Hosted model on wllama once online or download it from settings first. If needed, download image support separately.
3. While disconnected, reopen `/frontbase-admin/pages` in the same browser and unlock it with the passphrase. You can edit layouts, preview using the local renderer, create drafts, and **Save offline**. Live data previews, translation and publication need the server.
4. Open Workspace Agent from the offline pages list. **Saved chats, notes and search** restores chats for the selected model, saves or forgets notes, and searches enabled capabilities, components, saved page names, saved view titles or notes. Choose a result to insert it into your message. Selection never runs a tool. A prepared profile can use the local clock and list up to ten saved page names if those read-only tools are enabled. Remote tools, server writes, remote providers and server-only skills stay unavailable offline.
5. Save outstanding edits before reconnecting. Sign back into the original workspace if needed. Existing drafts sync after authorization and revision checks. Open **Review offline drafts** to create a private server draft for a new page, save a conflicting version as a separate private copy, download JSON or discard a local copy. Check Pages before retrying any interrupted creation. Publishing remains a separate action.

**AI Agents → Workspace agent → Settings → Offline access** also offers **Sync now**, conflict review and **Refresh offline copy**. Uncheck **Save on this device and sync automatically** to stop saving and unlink the workspace on this device. This preference survives a reload. Refresh after changing the model, instructions, page set or app version. For concurrent edits to personal records, the current server value is retained with an offline copy to review. Choose **Keep synced version** or **Use my offline change**. Model weights, KV state, raw files, auth tokens and tool execution traces are excluded from replication. Messages can contain sensitive text, including any results the assistant quotes. Browser, Docker and connected provider chats save text under separate model identities. History does not turn a hosted provider into an offline model. Start a new thread before a serialized conversation grows past 120 KiB.

### Choose what browser chat can look up

In the profile editor, open **Prompt → Live context → Look up on this device**. Select the sources the browser may search automatically and set a limit of 1–8 matches. Leave a source unchecked to keep it out of automatic lookup. Manual search remains available. Selecting a result puts it in your message, which can be sent to the selected provider when you press Send.

The browser considers up to 24 entries per private source and 80 components, prioritizing matching words. With MiniLM available it compares the query with candidate descriptions. At most two matches per source enter a reply. Automatic excerpts stay in the latest browser request. The agent turns off tools for that reply. A model can still quote an excerpt in its answer, which may sync with chat history.

### Use a published app or visitor chat

- In an eligible same-site visitor chat, sending the first message starts local storage and sync. The visible saving checkbox lets visitors opt out before sending. For a browser model, first use also prepares the offline runtime. You can save a memory under **Remember for future conversations**. Saving a blank note clears it. Other open browser chats refresh saved notes after sync and check again before replying. Disconnected devices can still use their last saved copy until they reconnect. Reopen the same URL to use the saved browser model offline. The visitor restores up to 15 recent pairs. Offline chat is text only. Docker visitor history can sync, but new replies require a connection.
- Visiting an eligible published page with hydration saves an anonymous copy of just that page. Ordinary page visits do not download PGlite or model weights. A page can opt out with `<meta name="frontbase-offline" content="off">`. To stop automatic public snapshots for this browser origin, set `localStorage.setItem('fb.offline.v1.public.disabled', '1')`. This is separate from saving personal records.
- The live layout renderer can save simple anonymous static pages containing headings, plain text, layout containers and separators. Signed-in responses, forms, live records, lists, dynamic templates and custom widgets remain excluded. The saved representation has no frontend editor. Check a clean browser visit and then reopen the same URL offline before relying on it.
- For explicit preloading, link to `/frontbase-admin/frontagent/visitor.html#page=/my-page`. Confirm **Save offline** while online. A same-origin embedded agent also tries to save its containing page. You can nominate up to 31 additional public links on the first page with `<a href="/help" data-frontbase-offline>Help</a>`.
- Preparation fetches anonymous copies without cookies. Each page must pass explicit public snapshot eligibility. Queries, admin routes, API responses, private pages, authenticated overlays, private forms and arbitrary third-party resources are excluded. Offline pages show a copy notice. Live responses always win, including access denials. A previously saved public copy cannot be remotely revoked on a disconnected device.
- **Guest conversations and notes also sync.** A guest's private partition depends on a secure site cookie. Losing it or changing browsers does not confer access to that history. Signing in starts the verified app account's partition, without silently importing guest data. Signed-in app sync uses the site's configured Supabase app-user verification. No shared guest inbox exists.

### Save app records without installing a language model

The same-site SDK can prepare ordinary personal app data under a published visitor profile. Opening a collection or queuing the first submission initializes storage automatically. Explain sync to visitors and offer a way to opt out before collecting data. The app author explicitly selects the fields to retain. Do not pass passwords, credentials, payment details or sensitive forms. Code runs in the site's trust boundary, so only run trusted same-origin scripts.

```js
import {
    openOfflineCollection, queueOfflineSubmission
} from '/frontbase-admin/frontagent/frontagent.js'

// First use needs a connection. Subsequent reads and writes can be offline.
const progress = await openOfflineCollection(profileId, 'courses')
await progress.put('chapter-3', { lesson: '4', status: 'started' })
const record = await progress.get('chapter-3')
const records = await progress.list()

// Use a stable submission ID for retries of the same form.
await queueOfflineSubmission(profileId, 'feedback', { message: text }, submissionId)

// Optional explicit sync while online.
await progress.sync()
const conflicts = await progress.conflicts()
// After the user reviews a conflict and chooses their version
// await progress.resolve(conflicts[0].op, 'keep-local')
// await progress.resolve(conflicts[0].op, 'keep-server')
// await progress.remove('chapter-3')
```

Call `disconnectOfflineApp(profileId)` to opt out. Call `prepareOfflineApp(profileId, "/courses")` to explicitly re-enable and preload. Both are exported by the same SDK. Collections are personal to one site, profile and principal. Collection names, IDs and form IDs allow 1–80 letters, digits, underscores or hyphens. Store 1–64 ordinary named string fields, each up to 8,192 characters within the record size limit. The queue records explicit submissions in Frontbase's database. It does not send emails, invoke arbitrary APIs or write to external application tables. No forms are automatically intercepted. An app that needs a separate data source must provide a permission-checked mapping and idempotent delivery for that source.

### Saving a form for later

For a single-step inquiry, open **General** in the form properties and expand **Save for later**. Choose a published visitor profile from Local Edge, then check the fields visitors may save. Leave sensitive information out. Selecting a profile by itself does not enable saving. To disable new drafts, choose **Off** and republish. Existing copies are retained until deleted.

Choose **Delivery** after selecting fields. **Send inquiry online** keeps the normal form. **Personal inbox only** shows just those fields and saves a private copy for the visitor. Remove any attached workflow before choosing this mode. Switching off drafts restores normal online delivery.

For a personal copy, use **Check receipt** after reconnecting. Retrying in the same browser uses the same receipt across reloads. A pending copy has not yet synced. After sync, choose **Start another copy** to save different answers. The site team receives no inquiry. Clearing browser storage before sync can permanently lose unsent changes.

After publication, use **Save draft** once while online. Check the message beside the buttons before closing the tab.

- If it says you can reopen offline, visit the same address in the same browser and choose **Restore draft**. The offline editor starts blank and shows only the fields selected for saving. Save again after editing.
- If it says to keep the tab open, you can still save your work and sync later. Leave the page open for disconnected editing.

Reopening requires a simple public page with one eligible inquiry, literal labels and no personalized content. Use the direct page address without a query or fragment. The browser needs to retain the editor, its scripts and the visitor data. Clearing site storage can erase unsynced changes.

Sync resumes when connected. If two devices changed a draft, choose the device or synced copy and then restore it. Drafts are scoped to the visitor, profile, page path and form ID. Changing a path or replacing a component can make the old draft unavailable.

**Submit** requires a connection. If the signed ticket expires, reopen the published page online and restore the draft before submitting. Saving never queues a workflow or stores the ticket. Only the blank editor is eligible for public caching. Reopen the live page online and restore your draft to get the full form and a fresh ticket. Uploads, appointments, record forms, consent, hidden and conditional controls are excluded. The separate inbox is also available through the SDK below.

An app can use the browser SDK to save an explicit selection of ordinary fields as a personal draft. Tell the visitor which fields are saved on the device and synced. Give them separate **Save draft**, **Restore** and **Clear draft** buttons. Keep the final submission under their control.

```js
import { openOfflineForm } from '/frontbase-admin/frontagent/frontagent.js'

const draft = await openOfflineForm(profileId, 'feedback', ['message', 'rating'])
// In the Save draft handler
await draft.save(form)
// In the Restore handler after reopening the page
const restored = await draft.restore(form)
// Only when the user chooses Clear draft
await draft.clear()
```

Each form ID has one draft per profile and user in the personal `form-drafts` collection. Reserve that collection for these records. Use the same field names when reopening a draft. Restore validates all selected fields before changing any values. A changed choice list, missing control or incompatible input can stop restoration. Show a review message and keep the draft. Read `draft.conflicts()` and pass a reviewed conflict's operation ID to `draft.resolve(op, 'keep-local')` or `draft.resolve(op, 'keep-server')`. Clearing a draft syncs a deletion marker. Older encrypted change records can still exist on the server.

Native forms with an action or signed ticket must be reopened online for a fresh ticket, current permissions, validation and normal submission. Private form pages remain excluded from offline caching. Never include credentials, hidden fields, uploads, consent or payment data in the selected fields.

For a separate **inbox-only** form without an action, call `await draft.queue(form, submissionId)` from an explicit submit handler that prevents normal navigation. Use the same stable submission ID for retries. `await draft.receipt(submissionId)` returns `missing`, `pending`, `synced` or `conflict`. Show **Saved locally** until sync is confirmed. Retry with `await draft.sync()` after reconnecting. A failed sync must remain visible to the user. A synced receipt confirms storage in the personal inbox only. Business workflows and external writes require a separate authorized submission.

### Storage, sync and recovery

- The service worker uses installed assets only after transport failure. PGlite runs in a worker with IndexedDB storage and pgvector. Optional MiniLM catalog vectors are reusable on that device. Query vectors and private notes or page embeddings are excluded from the persistent index. Model weights stay in the browser model cache.
- Device changes are recorded before sending. Sync runs while the app is open after changes, on reconnect, when reopened and periodically in visible tabs. Closing every tab pauses transfers. Requests use `POST /api/offline/workspace` or `POST /api/offline/visitor/{profileId}` with the current same-origin session. Batches carry up to 16 changes and 256 KiB. The server checks tenancy and identity, deduplicates operation IDs and retains encrypted current values and deletion markers in `offline_changes` (migration 33). Page layouts use the regular Pages API with additional revision and identity checks.
- Keep the deployment's secret and database backups together and protected. The server can decrypt synchronized records. The active workspace key lives in memory. Only when you enable offline reopening is a wrapped copy stored under your passphrase. Local visitor records are readable to people using the same browser profile. Turning saving off unlinks device access. It does not securely erase the files or delete server data. After confirming successful sync, clear site storage to remove the browser copy and model weights. If a logout could not reach the server, finish sign-out or sign in again online before preparing another visitor profile.
- Offline support applies to these operations on a previously connected browser. Initial installation, first login, private site navigation, account and infrastructure administration, external services, arbitrary application data sources, deployment and publishing require connectivity. It does not mirror an entire database to every browser.
