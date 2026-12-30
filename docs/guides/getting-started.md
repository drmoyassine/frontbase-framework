# Build your first Frontbase app

[Documentation](../README.md) / Getting started

Use the **0.8.0 Developer Preview** to run a new app locally and verify a page as a visitor. This walkthrough uses Docker Compose. For an existing app, follow [the upgrade guide](updating-deployed-frontbase.md) instead.

## 1. Check your tools

Use Node.js 22.19 or later in the 22.x series, npm and a running Docker engine with Compose v2. You need an internet connection for package and image downloads. The default stack also downloads a model.

```sh
node --version
npm --version
docker compose version
docker info
```

Choose an empty parent directory and keep the generated app folder. Leave port 8787 available. Use a local development machine for first setup.

## 2. Create and check the project

```sh
npx --yes --package @frontbase-framework/frontbase@0.8.0 frontbase init my-app --full
cd my-app
npm install
npx frontbase deploy --target docker --dry-run
```

Look for `package.json`, `compose.yaml`, `.env.example` and the generated `README.md`. The dry run validates the Compose configuration. It does not start the services.

## 3. Start the app

```sh
npx frontbase deploy --target docker
docker compose ps -a
```

The default stack includes PostgreSQL, Redis, Garage and the FrontAgent model service. To choose fewer services on a fresh machine, use `npx frontbase deploy --target docker --interactive` **in place of** the first command above, before creating a local `.env`. You can build a page without running a model.

Wait for the application to become healthy. The one-time setup container can exit with code 0. In a private terminal, follow the generated README to retrieve your single-use setup token. Open `http://localhost:8787/setup#/setup?claim=<SETUP_TOKEN>` with the placeholder replaced locally. Keep the full link out of logs, screenshots and issue reports.

Create the first administrator and sign in at [the local console](http://localhost:8787/frontbase-admin).

## 4. Publish a test page

1. Open **Pages → New page** and create a blank page named **Welcome** with the path `/welcome`.
2. Add a heading such as **Hello from Frontbase**. Save the draft and check the preview.
3. Publish the page on this local app. Open [the visitor URL](http://localhost:8787/welcome) in a private browser window.
4. Edit the heading and save another draft. Check the visitor URL again. Visitors should still see the published heading until you publish the edit.

You now have a simple way to check what is public. Try [connecting a record](visual-data-binding.md), [adding a form](inquiry-form.md) or [setting up an agent](frontagent.md).

## Stop and reopen

```sh
docker compose stop
docker compose start
```

Run these from the same project. Keep its volumes, configuration and secrets. After restart, sign in and confirm the published page is still available. Review [backup and restore](../backup-restore.md) before moving or upgrading a real site.

## If something fails

| Symptom | First check |
| --- | --- |
| Docker cannot connect | Start the local engine and check `docker info` again. |
| App does not start | Run `docker compose ps -a`. Check port 8787 and available disk space. Inspect service logs privately. |
| Setup link fails | Check that the token belongs to this installation and has not expired. Follow [Docker setup and recovery](self-host-docker.md) before changing any volumes. |
| Preview works but visitors see a missing page | Verify the published path and the active revision. A draft preview requires an editor session. |

For Cloudflare and Vercel, use the generated README and [deployment support matrix](deployment-support-matrix.md). Hosting accounts, persistent storage and secrets are specific to the destination.
