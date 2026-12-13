# Frontbase

**Build, publish, and self-host web apps.**

Frontbase is an open-source visual app builder and edge framework. Use the admin console to build pages, connect data, and publish your site. One application serves the site, console, and API on Docker, Cloudflare Workers or Vercel Node Functions.

> **Developer Preview.** Install Frontbase from the standard npm release channel.

## Start a full app

```sh
npx --yes --package @frontbase-framework/frontbase frontbase init my-app --full
cd my-app
npm install
```

Starting with 0.4.0, `init` creates a full app by default. Use `--pure` for the minimal engine starter. Choose a deployment target from the generated project.

| Target | Command | What to configure |
| --- | --- | --- |
| Docker | `npx frontbase deploy --target docker` | The [self-host stack](https://github.com/drmoyassine/frontbase-framework/blob/main/docs/guides/self-host-docker.md) includes PostgreSQL, Redis/BullMQ, Garage and hosted FrontAgent. Use `--interactive` on a fresh project or edit `.env` to opt out. |
| Cloudflare | `npx frontbase deploy --target cloudflare` | Sign in with Wrangler, bind D1 in `wrangler.jsonc`, and pass a private `--secrets-file .dev.vars` on first deploy. |
| Vercel | `npx frontbase deploy --target vercel` | Stage with `--dry-run`, link `.frontbase/vercel`, then set a persistent external database and secrets in the Vercel project. The default is a preview. Add `--prod` to deploy to production. |

Each target accepts `--dry-run`. Docker checks the Compose configuration, Wrangler validates the Worker locally, and Vercel stages a self-contained function and static console. The generated README covers setup and credentials. Cloud hosts use their own storage and environment settings. Only Docker starts local infrastructure containers.

## Build and run your app

- **Build pages visually.** Edit layouts, connect data sources, and publish server-rendered pages from the admin console.
- **Automate with workflows.** Use the same app runtime for public pages, API routes, and workflows.
- **Choose where your agents run.** In Settings → FrontAgent, choose Nano (146 MiB), Mini (219 MiB), Vision (219 MiB plus 98 MiB for the first image) or Qwen for CPU inference in the browser. Workspaces without a saved choice start on Nano. Docker Hosted keeps Qwen3.5-0.8B. You can also select a connected model provider.
- **Add document processing.** Extract text from PDFs, Office files, and images. Add local OCR, transcription, or a vision fallback when needed.

## Use Frontbase in your own code

```sh
npm install @frontbase-framework/frontbase
```

| Import | Use it for |
| --- | --- |
| `@frontbase-framework/frontbase/builder` | Visual editing and canvas primitives |
| `@frontbase-framework/frontbase/edge-core` | Server rendering, routing, and workflows |
| `@frontbase-framework/frontbase/edge-infra` | Server-side data and infrastructure adapters |
| `@frontbase-framework/frontbase/backend` | Admin API and data stores |
| `@frontbase-framework/frontbase/compiler` | Schemas, manifests, and the CLI |
| `@frontbase-framework/frontbase/console`, `@frontbase-framework/frontbase/app` | File URLs for built assets and host entry points |
| `@frontbase-framework/frontbase/ui-components`, `@frontbase-framework/frontbase/translation` | Isomorphic components and translation primitives |
| `@frontbase-framework/frontbase/agent`, `@frontbase-framework/frontbase/liteparse` | Agent execution and document processing |

### Install individual packages

Install any of the standalone packages below with `npm install <package>`. npm installs the sibling packages it needs.

| Public package | Scope |
| --- | --- |
| `@frontbase-framework/agent`, `@frontbase-framework/liteparse` | Agent runtime and document processing |
| `@frontbase-framework/builder`, `@frontbase-framework/ui-components` | Visual editor and shared components |
| `@frontbase-framework/edge-core`, `@frontbase-framework/edge-infra` | Rendering runtime and infrastructure adapters |
| `@frontbase-framework/backend`, `@frontbase-framework/compiler` | Admin API and schema and CLI tooling |
| `@frontbase-framework/translation` | Translation contracts and adapters |
| `@frontbase-framework/console` | Prebuilt console, first-admin setup, and hydration assets |

For host entry points, migrate existing `@frontbase-framework/app` imports to `@frontbase-framework/frontbase/app`. The full package includes these assets.

## Documentation

- [Self-host with Docker](https://github.com/drmoyassine/frontbase-framework/blob/main/docs/guides/self-host-docker.md)
- [CLI reference](https://github.com/drmoyassine/frontbase-framework/blob/main/docs/guides/cli.md)
- [Agent authoring](https://github.com/drmoyassine/frontbase-framework/blob/main/docs/guides/agent-authoring.md)
- [Source and issues](https://github.com/drmoyassine/frontbase-framework)

The framework is Apache-2.0. The Agent engine and LiteParse retain their MIT licenses. Bundled third-party notices are included in the archives.
