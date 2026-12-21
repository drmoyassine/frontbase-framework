# Full CMS on one Cloudflare Worker (`cf-full`)

The Frontbase CMS — the SSR engine (`@frontbase/edge-core`), the
login-gated admin console (`@frontbase/backend`), and a Cloudflare **D1** binding
(`@frontbase/edge-infra`) — deployed as one Worker plus Workers Static Assets.

Contrast [`cf-worker`](../cf-worker), which is the renderer only. This one has
identity, storage, and the console API.

```
GET  /                     public page, server-rendered on the edge
GET  /about                public page
GET  /sw.js                the browser engine (service-worker handover)
GET  /frontbase-admin      admin console
GET  /setup                first-admin setup only; initialized apps redirect to /frontbase-admin/dashboard
POST /api/auth/login       login → frontbase_session cookie
GET  /api/auth/me          current user
GET  /api/console/health   public
GET  /api/console/setup/*  retained first-run initialization surface
ANY  /api/console/*        410 Gone for every other legacy route
```

For Vercel, run `pnpm build --target vercel` from the workspace root with no provider or timestamp overrides. Commit the regenerated `api/cms.mjs` with any changes to its inputs. CI checks the committed file against the rebuilt function before archiving. Run `node scripts/ci/vercel-snapshot.mjs` after committing to repeat this check. A provider-specific native setup build can contain different installation metadata.

## Build one host

Run from the repository root after `pnpm install --frozen-lockfile`. Each command rebuilds the workspace dependencies and shared browser assets before emitting its own server files in `examples/cf-full`. These commands build locally and do not deploy.

| Command | Host output |
| --- | --- |
| `pnpm build --target docker` | `dist/node.mjs` and `dist/notices/` for the application image |
| `pnpm build --target cloudflare` | `dist/worker.mjs` and `dist/pg-worker.mjs` |
| `pnpm build --target vercel` | `dist/vercel.mjs` and the tracked `api/cms.mjs` |
| `pnpm build --target deno` | `dist/deno.mjs` and the standalone `deno-dist/` tree |

All targets stage `console-dist/`. Vercel and Deno also build `dist/state-db.mjs` for local deployment validation. The Vercel build may update the tracked function. Review the diff before committing a Vercel release.

Use `pnpm build` or `pnpm -r build` for all hosts, npm packaging, operators and smoke fixtures. After workspace dependencies are built, `node build.mjs --target cloudflare` from this directory runs just the host compiler. Substitute any target above. The direct compiler reuses existing package builds and builds missing prerequisites. Docker notice staging runs through the root command.

Building one host leaves previous outputs for other hosts in place. Publish only that host's artifacts. To verify selection, run `node examples/cf-full/test/build-targets.mjs` from the root in a disposable checkout after a full build.

## What deploys

The Cloudflare build inlines the service worker into `dist/worker.mjs` and emits a separate PostgreSQL adapter. [Wrangler](wrangler.toml) uses `no_bundle` and `nodejs_compat`. The Console is served through the `ASSETS` binding from `console-dist/frontbase-admin/`. The build reports the current entry size.

Optional AI / queue / object-store SDKs are dynamic-imported behind feature
executors a basic D1 CMS never invokes; they're mapped to a throwing stub so the
artifact is self-contained and using one of those features fails with a clear
message. `@neondatabase/serverless` is bundled for real — the console's
edge-database connect/schema flows (Supabase/Neon Postgres) invoke it at runtime.

## Prove it before you deploy

```bash
pnpm --filter @frontbase/example-cf-full smoke
```

Boots the **same** worker in-process over an in-memory SQLite runner (only the D1
binding is swapped) and exercises the public pages, the SW handover, and the full
login gate: default-deny → login → authenticated `/me` → wrong-password 401 →
idempotent re-seed.

## Self-host (Docker, no Cloudflare)

The same engine also runs as one backendless Node container — sqlite file on a
volume, console from disk, no sidecars. The `Dockerfile` and
`docker-compose.yml` live at the **repo root** (the build needs the whole
workspace), so from the repo root:

```bash
cp .env.example .env                              # set SESSION_SECRET (+ optional ADMIN_* seeds)
docker compose up -d --build                      # http://127.0.0.1:8787/frontbase-admin
```

No pre-build needed: the image runs `pnpm build --target docker`, which stages the console
(`packages/console` source → `console-dist/frontbase-admin`) and the hydration
bundle (`console-dist/react`) itself.

Bare metal works too: `pnpm --filter @frontbase/example-cf-full build` then
`SESSION_SECRET=… node dist/node.mjs` (npm script `start:node`).
Full reference: [docs/guides/self-host-docker.md](../../docs/guides/self-host-docker.md).

## Deploy (your machine — needs a Cloudflare account)

```bash
# 0. Stage the console (from packages/console source) and build the artifact
pnpm console:build
pnpm --filter @frontbase/example-cf-full build

cd examples/cf-full
wrangler login

# 1. Create the D1 database and paste the printed database_id into wrangler.toml
wrangler d1 create frontbase-full-cms

# 2. Apply the schema to D1 (the worker also migrates idempotently on first boot)
#    — optional; first request will run migrations too.

# 3. Set secrets (NEVER put these in wrangler.toml or git) when deploying manually
wrangler secret put SESSION_SECRET     # 32+ random bytes, base64
wrangler secret put ADMIN_EMAIL        # seed the first master admin…
wrangler secret put ADMIN_PASSWORD     # …idempotent, only if users table is empty
# Browser setup also needs SETUP_TOKEN + SETUP_EXPIRES_AT. Prefer the CLI below,
# which generates both safely and prints the one-time setup link.

# 4. Ship
wrangler deploy
```

Or let the CLI do steps 1 + 3 + 4 for you. A fresh deployment without seeded
credentials automatically prints a secure setup link that expires after 30 minutes:

```bash
pnpm run deploy:cf-full -- --app-name my-app
```

The link uses a URL fragment, which is removed immediately by the setup page and
never reaches Worker URL logs or referrers. It is exchanged for a 15-minute,
`HttpOnly; SameSite=Strict` setup cookie. After account creation the setup app
signs in at `/api/auth/login` and navigates to `/frontbase-admin/dashboard`.
The setup asset contains no legacy dashboard routes. If the link expires before use:

```bash
pnpm run deploy:cf-full -- --app-name my-app --setup-link
```

To bypass the browser wizard, seed the administrator during deployment:

```bash
pnpm run deploy:cf-full -- --app-name my-app \
  --admin-email you@example.com --admin-password '…'
```

Then log in:

```bash
curl -i https://<your-worker>.workers.dev/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"you@example.com","password":"…"}'
# → 200 + Set-Cookie: frontbase_session=…
```

The console itself uses `/api/auth/login` and is available at
`https://<your-worker>.workers.dev/frontbase-admin`.

---

## Deploy matrix: the same app on four hosts

This example is the deploy-matrix home. One Hono app, per-host entries in
`src/`, a pluggable SQLite-family state DB resolved by
[`src/state-db.ts`](src/state-db.ts):

| Host | Entry | Statics | Default state DB | Deploy |
|---|---|---|---|---|
| Cloudflare | `src/worker.ts` → `dist/worker.mjs` | Workers Static Assets | **D1 binding** | `pnpm run deploy:cf-full` (root) |
| Node/Docker | `src/node.ts` → `dist/node.mjs` | `src/assets-disk.ts` over `console-dist/` | **`file:/data/app.db`** | `docker compose up -d --build` |
| Vercel Node | `src/vercel.ts` → `dist/vercel.mjs` ≡ `api/cms.mjs` | `vercel.json` CDN matrix | **Turso** (or D1-over-REST) | `pnpm run deploy:vercel -- --project <name>` |
| Deno Deploy | `src/deno.ts` → `deno-dist/deno.mjs` | disk shim over `deno-dist/console-dist/` | **Turso** (or D1-over-REST) | `pnpm run deploy:deno -- --project <name>` |

State-db precedence on every host: `APP_DB_URL` (Turso/`:memory:`/`file:`) → the
D1-over-REST trio (`APP_DB_D1_ACCOUNT_ID` + `APP_DB_D1_DATABASE_ID` +
`CLOUDFLARE_API_TOKEN`) → host default. A half-configured set fails at boot
naming the missing variable; credentials never appear on any system card or
error. The menu is SQLite-family by design — see
[`docs/known-limitation-postgres-mysql.md`](../../docs/known-limitation-postgres-mysql.md).

### Route ownership (what the function owns vs. the static layer)

Function-owned on EVERY host (needs state or is a redirect): `/` and `/<slug>`
SSR, `/api/*`, `/static/assets/:filename` (KV branding assets),
`/frontbase-admin` + SPA fallbacks (the `needsSetup` 302 must run server-side),
`/setup`, `/frontbase-setup/spa.js`, `/sw.js`, `/builder/client.js`, `/console`
(301). Static-owned: `/frontbase-admin/assets/*` (hashed, immutable),
`/static/react/*` (hydration bundle), `/static/icon.png`. On Cloudflare the
ASSETS binding serves them; on Vercel `vercel.json`'s rewrite phases translate
engine-emitted URLs onto the CDN tree; on Deno/Docker the disk shim serves them
from the deployed `console-dist/`.

### `deno-dist/` layout

The Deno deploy root is self-contained (deployctl ships this tree):
`deno.mjs` (byte-identical to `dist/deno.mjs`), `deno.json`
(`compilerOptions.lib: ["deno.window", "esnext"]`), and a fresh `console-dist/`
copy including the root `icon.png`. It is gitignored and rebuilt by
`node build.mjs --target deno`; the artifact gate
([`scripts/verify-host-artifact.mjs`](../../scripts/verify-host-artifact.mjs))
asserts the staged entry ≡ the dist entry before any deploy.
