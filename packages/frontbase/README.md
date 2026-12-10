# Frontbase

**Build, publish, and self-host web apps.**

Frontbase is an open-source visual app builder and edge framework. Use the admin console to build pages, connect data, and publish your site. One application serves the site, console, and API on Docker or Cloudflare Workers.

> **Developer Preview.** Install Frontbase from the standard npm release channel.

## Start a full app

```sh
npx --yes --package @frontbase-framework/frontbase frontbase init my-app --full
cd my-app
docker compose up --build
```

Open [http://127.0.0.1:8787/frontbase-admin](http://127.0.0.1:8787/frontbase-admin) and create your first admin account. The generated Compose project binds to localhost and stores data on a named SQLite volume.

### Run on Cloudflare

From the same generated project, run the Worker with local D1.

```sh
npm install
npm run dev:cloudflare
```

For a live Worker, follow the generated README to create and bind D1, set the setup and session secrets, and deploy. [Cloudflare deployment guide](https://github.com/drmoyassine/frontbase-framework/blob/main/docs/guides/console-and-deploy.md)

## Build and run your app

- **Build pages visually.** Edit layouts, connect data sources, and publish server-rendered pages from the admin console.
- **Automate with workflows.** Use the same app runtime for public pages, API routes, and workflows.
- **Choose where your agents run.** Use Browser Hosted inference with wllama, Docker Hosted Qwen, or a connected model provider. Published profiles define the agent's instructions and tools.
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
| `@frontbase-framework/app` | Node and Cloudflare host entry points with the console assets |

The full starter remains available as `@frontbase-framework/frontbase`.

## Documentation

- [Self-host with Docker](https://github.com/drmoyassine/frontbase-framework/blob/main/docs/guides/self-host-docker.md)
- [CLI reference](https://github.com/drmoyassine/frontbase-framework/blob/main/docs/guides/cli.md)
- [Agent authoring](https://github.com/drmoyassine/frontbase-framework/blob/main/docs/guides/agent-authoring.md)
- [Source and issues](https://github.com/drmoyassine/frontbase-framework)

The framework is Apache-2.0. The Agent engine and LiteParse retain their MIT licenses. Bundled third-party notices are included in the archives.
