# Self-Hosting Without Cloudflare (Docker / Node)

The default single-tenant Compose stack starts five services. The `frontbase`
container runs the same Hono engine as the Cloudflare Worker and serves the
published site, admin console, APIs, and Local Edge runtime.
The `frontbase-setup` job prepares credentials for those services and exits.

| Service | Role | Opt out in `.env` |
|---|---|---|
| `frontbase` | Application, Local Edge, and the BullMQ consumer | Required |
| `postgres` | PostgreSQL application state | `FRONTBASE_POSTGRES_REPLICAS=0` |
| `frontagent` | CPU model server for Workspace Agent | `FRONTBASE_AGENT_REPLICAS=0` |
| `s3-garage` | Private S3-compatible object storage | `FRONTBASE_GARAGE_REPLICAS=0` |
| `redis` | Shared cache and BullMQ backend | `FRONTBASE_REDIS_REPLICAS=0` |

| Concern | Cloudflare Worker | Node / Docker |
|---|---|---|
| App database | D1 binding by default | PostgreSQL on fresh Compose. Volume-backed SQLite is the local fallback. |
| Console + static assets | Workers Static Assets binding | Disk-backed ASSETS shim over `console-dist/` (same binding contract, ETag/304 included) |
| Background tasks | `ctx.waitUntil` | Fire-and-forget dispatcher (failures logged, never crash the process) |

Schema migrations self-apply at every boot (`migrateUp`), the homepage template
seeds once, and `ADMIN_*` seeds are idempotent — existing users are never
reseeded, so restarts are safe.

Disabling local Redis falls back to in-process caching and direct workflow
execution, unless external services are configured. Disabling Garage leaves
storage unconfigured unless you supply S3 credentials. Disabling the hosted
model keeps the browser FrontAgent available. A page or workflow datasource is
configured separately from the app database.

## Prerequisites

- Docker Engine with Docker Compose v2, or Node ≥ 22.19 for bare metal.
  Use the pinned pnpm10.15.1. The Docker image uses the maintained Node22 line.
- Nothing pre-built: the console + hydration artifacts are staged from this
  repo's own source (`packages/console` + `packages/hydrate` — never committed)
  **inside the image build**, so a clean checkout (git archive, CI, a VPS)
  builds as-is.

The Dockerfile runs `pnpm build --target docker`. The host compiler stages
`examples/cf-full/console-dist/` (self-healing a missing stage on a fresh
clone) and copies the hydration bundle from `packages/hydrate/dist` to
`console-dist/react/`. After the build, `scripts/docker-gate.mjs` verifies the
staged tree — shell ↔ bundles agreement + hydration present — the same check
`scripts/deploy.mjs` runs post-build, so the image cannot ship a shell
pointing at 404s or dead client hydration. Pre-building locally
(`pnpm console:build && pnpm --filter @frontbase/example-cf-full build`) is
optional warm-up; the one case it still matters is refreshing a stale local
stage after `git pull` (see Upgrades).

## Run with Docker

```bash
docker compose up -d --build --wait
docker compose ps
```

Run the commands from the repository root. A fresh install needs Docker Compose
and the checkout. The setup job generates unique credentials for bundled
PostgreSQL, Garage, and Redis, plus the BullMQ callback secret and administrator
setup token. It saves them in private Docker volumes and reuses them on restart.
`frontbase-setup` normally shows `Exited (0)` in `docker compose ps -a`.

To enroll the first administrator, retrieve the token on the Docker host:

```bash
docker compose exec -T frontbase sh -c '. /run/frontbase/credentials.env && printf "%s\n" "$SETUP_TOKEN"'
```

Open `/setup#/setup?claim=<SETUP_TOKEN>` on your deployment's URL. Keep the
token private. Generated tokens expire 24 hours after the setup job creates
them. To renew an expired token before enrollment, supply a fresh `SETUP_TOKEN`
and `SETUP_EXPIRES_AT` and run `docker compose up -d --wait` again. Alternatively,
set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before first boot. After enrollment,
open `/frontbase-admin`.

Set `FRONTBASE_OPEN_SETUP=1` in the Compose environment to create the first
administrator directly in the browser. Leave `ADMIN_EMAIL` and `ADMIN_PASSWORD`
empty and open `/frontbase-admin`. Anyone who reaches a public setup page first
can enroll. Frontbase closes setup after one successful enrollment.

Use [`.env.example`](../../.env.example) to set options in `.env` or in the
deployment dashboard's Compose stack environment. The older
`node scripts/self-host/init-env.mjs` command is still available if you prefer
to keep explicit installation credentials in `.env`. Keep existing values
when upgrading an initialized stack.

| Variable | Required | Notes |
|---|---|---|
| `SESSION_SECRET` | recommended | Signs sessions AND derives the at-rest cipher for secret variables — see rotation below. When unset, a strong secret is generated on first boot and **persisted in the state DB** (`settings['_system']`), so sessions survive restarts; setting it explicitly keeps the at-rest cipher out of the database. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_ROLE` | no | First-admin seed at boot; idempotent |
| `SETUP_TOKEN` / `SETUP_EXPIRES_AT` | no | Browser setup flow (alternative to seeding) |
| `FRONTBASE_PORT` | no | Host port (container always listens on 8787) |
| `FRONTBASE_BIND_ADDRESS` | no | Host bind address. Use `127.0.0.1` for a reverse proxy running on the same host. |
| `FRONTBASE_PUBLIC_ORIGIN` | for public account links | Canonical HTTPS origin, such as `https://frontbase.example.com` |
| `PORT` / `HOST` | no | Listen port and address for bare-metal or direct image runs. Compose uses 8787 and 0.0.0.0 in the container. |

Nothing secret is ever baked into the image; the build context
(`.dockerignore`) excludes `.dev.vars`, `.env`, and `*.secret`.

### Choose the app database

Configure one application database. The app database stores Frontbase pages,
settings, users, and workflow definitions. Frontbase applies migrations at boot.

| Set this | State DB |
|---|---|
| *(nothing on a fresh Compose install)* | Bundled PostgreSQL using the dedicated `frontbase` application login. |
| `FRONTBASE_POSTGRES_REPLICAS=0` on a new install | SQLite at `/data/app.db` on the Frontbase volume, or the explicitly configured external database. |
| `APP_DB_URL=:memory:` | In-memory SQLite (ephemeral — testing only) |
| `APP_DB_URL=file:/data/app.db` | Same as the default (explicit) |
| `APP_DB_URL=postgresql://…` or `postgres://…` | Direct PostgreSQL over TCP. Optional `APP_DB_POSTGRES_SCHEMA` sets the app schema. |
| `APP_DB_URL=libsql://…` + `APP_DB_AUTH_TOKEN` | Turso or self-hosted sqld over HRANA |
| `APP_DB_POSTGREST_URL` + `APP_DB_POSTGREST_TOKEN` | PostgreSQL over HTTPS with [Frontbase state RPCs](supabase-setup.md). Optional `APP_DB_POSTGREST_RPC_SCHEMA` and `APP_DB_POSTGREST_RPC_PREFIX` identify the deployed RPCs. |
| `APP_DB_D1_ACCOUNT_ID` + `APP_DB_D1_DATABASE_ID` + `CLOUDFLARE_API_TOKEN` | Cloudflare D1 over REST |

For PostgreSQL on a new install, create a dedicated database and login with
permission to run Frontbase migrations. A configured schema also requires the
login to be able to create it if needed. Use the DSN supplied by your database
host, with TLS parameters appropriate to that host. For a PostgreSQL container,
use its service name on a shared Docker network. For Supabase over IPv4, check
the session pooler connection string in your project's Connect panel.
[Supabase connection options](https://supabase.com/docs/guides/database/connecting-to-postgres)

```dotenv
APP_DB_URL='postgresql://frontbase:URL_ENCODED_PASSWORD@db.example.com:5432/frontbase?sslmode=verify-full'
APP_DB_POSTGRES_SCHEMA=frontbase
```

With an external database, set `FRONTBASE_POSTGRES_REPLICAS=0` to skip the
bundled PostgreSQL service. Run `docker compose up -d --build` from the repository root. Wait for
`docker compose ps` to report healthy, then check **Edge Resources → Edge
Database** for the resolved provider. Back up PostgreSQL through its own
backup tooling. Changing `APP_DB_URL` on an existing SQLite installation opens
the selected database. Moving pages, accounts and settings requires a separate
data migration.

Set `APP_DB_URL=` (an empty value) for PostgREST or D1 when running the
image directly. The Compose runtime can also detect the transport settings
when `APP_DB_URL` is unset. Missing required
PostgREST or D1 values fail at startup.

### Optional services

| Service | Configuration | Default behavior |
|---|---|---|
| Shared cache | `FRONTBASE_CACHE` JSON with `provider` set to `redis` or `upstash` | Bundled Redis, database 1 |
| Workflow queue | `FRONTBASE_QUEUE` JSON with `provider` set to `bullmq` or `qstash` | BullMQ on bundled Redis, database 0 |
| S3-compatible file storage | `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_ENDPOINT`, `STORAGE_REGION` | Garage with a private tenant-scoped `files` binding |
| Vector search and embeddings | `FRONTBASE_VECTOR` for libSQL or Vectorize, `FRONTBASE_EMBEDDING` for an OpenAI-compatible embeddings endpoint | Unconfigured |
| Account mail | `RESEND_API_KEY` and accepted sender, or `FRONTBASE_MAIL_API_URL` and `FRONTBASE_MAIL_API_TOKEN`. Set `FRONTBASE_PUBLIC_ORIGIN` for account links. | Unconfigured |
| Form protection | `FRONTBASE_FORM_TURNSTILE_SITE_KEY` and `FRONTBASE_FORM_TURNSTILE_SECRET`, or `FRONTBASE_FORM_SCANNER_URL` and `FRONTBASE_FORM_SCANNER_TOKEN` for file scanning | Unconfigured |

Redis can provide both the shared cache and the BullMQ backend. The BullMQ
consumer runs inside the `frontbase` process and requires
`FRONTBASE_QUEUE_CALLBACK_SECRET` to authenticate its loopback callbacks.
QStash calls `PUBLIC_URL` externally and verifies its configured signing keys.
Resources adopted as defaults in Edge Resources take precedence over
environment defaults for service resolution.
[System services](../system-services.md) · [Reset email delivery](password-reset-delivery.md)

Redis uses AOF persistence and `noeviction`. Database numbers separate cache
and queue keys. Both share the same server's memory. Dragonfly is a candidate
for the external Redis endpoint settings and has yet to be qualified in this stack.
[BullMQ and Dragonfly](https://docs.bullmq.io/guide/redis-tm-compatibility/dragonfly)

Garage provisions one physical bucket and a scoped access key on first startup.
Its S3 port stays on the Compose network. **File Storage** shows two defaults
with isolated object namespaces. `files` keeps existing uploads private and
issues signed download links for up to one hour. `public` starts empty and
issues links that anyone can open without signing in or waiting for a new URL.

Admins can choose **File Storage → New Bucket** to create custom Garage buckets,
then use **Settings** to change visibility or set upload limits. Confirm before
making an existing private bucket public. Switching it back to private revokes
anonymous links. Custom buckets can be deleted once empty. The two default
buckets remain managed by the deployment.

Share links include the dashboard's origin and use `/api/storage/objects/`.
Previously issued `/_frontbase/garage/` links remain usable until they expire.
Back up the Frontbase database, Garage data and metadata, and `.env`
credentials together. The database holds custom bucket settings.

## Hosted FrontAgent

The source Compose stack defaults to **Qwen3.5-0.8B**. In `.env`, choose one
`FRONTAGENT_PROFILE` for the app and the model server. Accepted IDs are
`nano`, `mini`, `vision` and `qwen`. Recreate both services together after a
change and reselect the Docker model in **AI Agents → Workspace Agent → Settings**.
Existing profile selections can refer to the prior model. To revert, restore
the previous setting and matching media and recreate both services. Do not
delete the model volume. Check the [model and hardware evidence](../evidence/frontagent-10.md)
before enabling a different combination. The LFM profiles use Liquid's terms.
The browser can select its own model independently.

**Hardware.** The default stack uses CPU. For an isolated CUDA trial from source,
provision a compatible local llama.cpp server image and the [offline media](offline.md).
Set `FRONTAGENT_GPU_IMAGE` to its reviewed local digest, `FRONTAGENT_DEVICE_ID`
to one device, `FRONTAGENT_DRIVER_REQUIREMENT` to the image's driver constraint and
`FRONTAGENT_GPU_LAYERS` to an integer from 1 to 256. The image needs
`/app/llama-server`, a POSIX shell, `grep`, `curl` and `sha256sum`. Check the merged
configuration with `docker compose -f docker-compose.yml -f docker-compose.offline.yml -f docker-compose.gpu.yml config --quiet`.
The overlay disables downloads and refuses startup without a CUDA device.
Confirm actual offloaded layers in the server logs. Omit the GPU overlay
and recreate the CPU service before accepting the next turn to switch back.
No automatic replay or live GPU qualification is implied.
Cloudflare and Vercel use the browser FrontAgent for this feature.

The Frontbase web image serves the wllama and MiniLM browser assets.
The browser loads wllama on demand and stores the
downloaded weights on the user's device. The separate `frontagent` service
runs the native CPU build of llama.cpp with its own model volume.

On startup, the model service checks its volume for the configured GGUF.
If the file is missing or invalid, the startup script downloads it to a
temporary file, verifies its checksum, and atomically renames it into place
before launching inference. Restarts reuse a valid file, including a verified
file supplied for an offline install. The model endpoint becomes ready after
the server loads the weights. Frontbase can start independently and report the
hosted model as unavailable while it is warming up or if startup fails.

The Compose defaults use two CPU threads, 4K context and one inference slot.
Set `FRONTAGENT_THREADS` and `FRONTAGENT_CONTEXT` in `.env` to size the service
for your VPS. The model server keeps its port private.
Model weights stay on the VPS volume and working KV data stays in inference
memory. SQLite is sufficient for this setup. PostgreSQL and Redis are
independent choices for the rest of Frontbase.
[llama.cpp Docker images](https://github.com/ggml-org/llama.cpp/blob/master/docs/docker.md)

Open **AI Agents → Workspace agent** as an administrator. To toggle the editor, hold **Ctrl+Shift** and press **Plus**, then **Minus**. Saved settings follow
your account in the workspace. Enable tools individually. Tools marked
**write** can change workspace data or run a workflow.

The editor groups instructions, capabilities, knowledge, memory, loop, channels and settings into seven tabs.

- **Prompt** starts new profiles with Persona, Objectives and Guardrails. Edit the tool-use and conversational guidance in Guardrails. Existing single-text prompts open as one section. Use **Duplicate section** or **Add block** to create more sections. The toolbar supports paragraphs, headings 1–6, bulleted and numbered lists, highlighting, undo and redo. **Edit source** shows the underlying text. You can rename every text block. Drag its handle, use the up and down buttons or focus the handle and press **Space**, an arrow key and **Space**. **Escape** cancels a drag.
- **Loop** shows how the model receives a tool result and decides again. Select a step to inspect it. Set the preferred tool format, maximum calls and overall turn deadline. Blank limits follow runtime defaults.
- **Settings** holds the profile name and draft reset. Model selection, account preferences and keys have separate save actions. Changing the response timeout and setting a deadline for the entire turn are independent operations.

**Preview prompt** displays section titles as level-two headings. Only the body text and formatting markers go into the model prompt. Blank lines between sections count toward the 4,000-character limit. You can use up to 32 sections with titles of up to 80 characters each. **Live context** optionally includes a recognized workspace role or screen label. It can also limit previous turns sent to the model while retaining the visible chat. Tools and skills have fixed names and separate controls.

**Test** runs free-form messages on the selected runtime. Draft tests use current edits and only tools already allowed in the published profile. Browser drafts use the device runtime, Docker drafts use the text tool loop and other remote drafts preview the prompt only. Switch to **Published** to test the live agent. Switching versions starts a fresh conversation. Inspect **Steps**, **Input** and **Stats** for reported events, instructions and timing. Tests can call real tools.

**Save draft** leaves the published profile unchanged. **Publish draft** activates the saved version. Open **Revision history** to review an earlier revision and **Roll back** to publish it again, including its section layout.

For a visitor chat, open **Edge Compute → Inspect → AI Agents → Agent
Profiles** on Local Edge. Set the public instructions and choose **Browser
Hosted** or **Docker Hosted**, then add the displayed iframe to your page.
Saving a Docker Hosted profile enables bounded, public inference on the
VPS. It uses public visitor instructions and has no workspace tools.

### External API and MCP clients

In **AI Agents → API keys**, create a key under **FrontAgent API keys**.
Copy the key and endpoint URLs from the same screen.
The key works with both transports and can be disabled or revoked from the
key list. Workspace owners manage these keys. Each request uses the
workspace attached to the key.

| Client | Configuration |
|---|---|
| OpenAI-compatible | Base URL `https://your-host.example/api/frontagent/v1`. Model `qwen3.5-0.8b`. Text chat supports JSON responses, SSE with `stream: true`, and function calls. Your client supplies function definitions, executes calls, and sends their results back as tool messages. |
| MCP | Streamable HTTP URL `https://your-host.example/api/frontagent/mcp`. Send `Authorization: Bearer <key>`. Tools include `list_engines`, `local_date`, and `frontagent_chat`. Clients that request progress receive incremental generated text via MCP progress notifications and the complete text in the tool result. |

```bash
curl -N https://your-host.example/api/frontagent/v1/chat/completions \
  -H "Authorization: Bearer $FRONTAGENT_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"model":"qwen3.5-0.8b","stream":true,"messages":[{"role":"user","content":"Say hello briefly."}]}'
```

Set `FRONTBASE_PUBLIC_ORIGIN` to the public HTTPS origin and pass streaming
responses through your reverse proxy without buffering. Requests carrying a
browser `Origin` must match that setting. The model server stays on the
private Docker network. Chats are stateless and clients supply conversation
history. Both endpoints are available when the Docker FrontAgent service is
enabled.

## Run bare-metal (no Docker)

```bash
pnpm -F @frontbase/example-cf-full build
cd examples/cf-full
APP_DB_URL=file:./local.db PORT=8788 \
SESSION_SECRET=<hex> ADMIN_EMAIL=owner@example.com ADMIN_PASSWORD='<pw>' \
node dist/node.mjs
```

(`start:node` npm script wraps the last line.) The same artifact the container
runs — useful for quick iteration without a rebuild.

## Health, persistence, operations

- **Health probes:** `GET /health` runs a real `SELECT 1` against the app
  database (the image HEALTHCHECK uses it). `GET /api/console/health` is a
  static liveness 200. Do **not** use `/api/queue/health` — it reports
  `unhealthy` by design.
- **SQLite persistence:** one file on the named volume `frontbase-data`
  (`/data/app.db`). Back up by stopping the container and copying the file —
  sqlite's single-file property makes this trivial. `docker compose down`
  keeps the volume; `down -v` destroys it.
- **Upgrades:** retain `.env` and project volumes, including the four
  `*-credentials` volumes. For a stack initialized with the previous Compose
  file, supply the original service credentials on the first upgrade. The setup
  job reports a missing value for an initialized service without replacing it.
  On an existing single-container install, set the four replica switches to `0`
  to keep that footprint. An existing `/data/app.db` keeps SQLite when no database is
  explicitly configured. A volume that has booted with bundled PostgreSQL
  requires an explicit database selection before PostgreSQL can be disabled.
  Rebuild with `docker compose up -d --build --wait`. Migrations apply
  automatically at boot.
- **Disabling a running service:** stop it with `docker compose stop SERVICE`
  before changing its switch to `0`. Then run `docker compose up -d` to update
  Frontbase's binding. Its volume remains available if you enable it again.
- **Behind a reverse proxy:** the engine builds URLs from the request URL; pass
  `Host` through (nginx `proxy_set_header Host $host;`). `X-Forwarded-*` is not
  trusted by default — terminate TLS at the proxy and proxy plain HTTP, or host
  the container port directly.

### SESSION_SECRET rotation

Rotating `SESSION_SECRET` invalidates every session cookie **and** the at-rest
encryption of stored secret variables (the cipher is derived from it,
`packages/backend/src/index.ts`). After a rotation, sessions re-login and
previously stored secrets must be re-entered. Treat it as a break-glass
operation, not routine.

A boot-generated secret (no `SESSION_SECRET` set) is never rotated by the
system — it persists in the state DB and is reused verbatim. Setting an
explicit `SESSION_SECRET` later replaces it, with exactly the rotation
caveats above. Compose preserves an explicit `SESSION_SECRET` in its
`frontbase-credentials` volume after the operator supplies it.

## Troubleshooting

- **Setup job fails:** run `docker compose logs frontbase-setup`. If it reports
  missing credentials for an initialized service, restore the original values
  in the stack environment and run `docker compose up -d --wait` again.
  A failed first Garage boot can leave an empty SQLite metadata file and a
  zero-byte write-ahead log. Setup can reuse them when the volume contains
  no storage objects or other metadata.
- **Build fails at `docker-gate.mjs`** — the `pnpm build --target docker` step above it
  failed to stage a complete console artifact (this should be near-impossible:
  that step validates its own staging). Reproduce locally with `pnpm install
  && pnpm build --target docker`; if a stale local stage is the cause, `pnpm console:build`
  refreshes it.
- **Context upload errors on Windows (OneDrive paths)** — cloud-sync
  placeholders can break the context; build from a local (non-synced) clone.
- **`libsql` native module errors** — the runtime stage installs per-platform
  optional dependencies; build on the architecture you deploy (no multi-arch
  `buildx --platform a,b` without configuring pnpm `supportedArchitectures`).
- **First boot is slow to go healthy** — cold volume runs all migrations;
  `start_period=30s` covers it, extend on slow disks.

## Opt-in hosted setup (implementation preview, 2026-10-26)

The Node/Docker entry can start the shared Bindings wizard before opening an application database. Ordinary startup remains unchanged unless `FRONTBASE_BOOTSTRAP=1` is explicitly set. This mode is for a new installation, not changing the state database of an installed app.

The base Compose file starts the normal application. To use the Bindings
preview, pass these runtime variables in a Compose override or the private
environment of a direct image run:

- `FRONTBASE_BOOTSTRAP=1`.
- `FRONTBASE_PUBLIC_ORIGIN=https://your-host.example`: exact public origin. Terminate TLS at your reverse proxy and preserve its Host header. The app does not trust forwarded-host headers.
- `FRONTBASE_BOOTSTRAP_DIRECTORY=/data/bootstrap`: private directory on the persistent mounted volume, writable by the container's node user.
- `FRONTBASE_INSTALLATION_ID`: a fresh UUID, retained across restarts.
- `FRONTBASE_BOOTSTRAP_TOKEN`: a securely generated 32–256 character owner capability.
- `FRONTBASE_BOOTSTRAP_EXPIRES_AT`: a short-lived ISO timestamp.

Do not supply ADMIN_EMAIL/ADMIN_PASSWORD or an existing configured database for this flow. The image's default `file:/data/app.db` is allowed only when that file does not exist. An existing runtime configuration takes precedence on restart; an unavailable database never reopens setup.

Open `/frontbase-bootstrap/`, unlock with the owner capability, select adapters and enter their credentials, review, then apply. Docker defaults to SQLite on the mounted volume; the shared dropdowns also expose compatible HTTP providers such as Turso/libSQL and Upstash. External state must be empty. Application state lives at `/data/bootstrap/application.db` for the SQLite choice. Successful activation opens the existing administrator form, including password confirmation. No administrator password is collected by the bindings wizard.

The volume contains private `runtime.json` (0600 on Linux), the durable operation journal and, for SQLite, the application database. Back up and protect this volume as credential-bearing application state. Retain the bootstrap mode, installation ID, public origin and directory when restarting this installation. The owner capability can expire after activation. Changing volume/identity does not migrate data.

A failed or interrupted activation is recorded as uncertain and never automatically dispatched again. Preserve the volume; inspect/recover the recorded operation before any new attempt. A malformed/partial runtime file or failed configured startup fails closed. The initial administrator handoff capability is in the private runtime configuration if the browser response is lost; it expires after one hour. There is no new automatic credential-reset mechanism in this preview.

Acceptance covers the actual bundled Node server and a non-root Linux Docker container: no initial database, protected owner exchange, shared form assets, SQLite activation, existing setup handoff, private file permissions, mounted-volume restart and closed bootstrap. Existing Node login/create/publish/restart acceptance also passes. The test simulates TLS termination with the configured HTTPS origin; an external reverse-proxy/browser deployment and live external-provider credentials are not covered. Cloudflare/Vercel hosted executors and native-button replacement remain pending.
