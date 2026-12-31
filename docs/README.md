# Frontbase documentation

[First page on Cloud](guides/cloud-first-page.md) · [First app with Docker](guides/getting-started.md) · [Set up FrontAgent](guides/frontagent.md) · [Public roadmap](../ROADMAP.md) · [Support and limits](guides/developer-preview-support.md)

Frontbase is a self-hostable visual app builder. Use the admin console to create pages, connect data and publish. The same application serves the site and its APIs.

**Choose the right version.** The [0.8.0 Developer Preview](evidence/npm-0.8.0-published.json) is the published baseline for these instructions. Guides marked **source** describe the development checkout. Check the version of your own installation before following a source-only step.

## Start here

| I want to… | Start with | What I should have at the end |
| --- | --- | --- |
| Start in the browser | [First page on Frontbase Cloud](guides/cloud-first-page.md) | A changed homepage verified in a private window |
| Run an app on my computer | [First app with Docker](guides/getting-started.md) | A page I can open as a visitor |
| Pick a deployment target | [Deployment matrix](guides/deployment-support-matrix.md) and [full app CLI](../packages/frontbase/README.md) | A host, persistence plan and list of credentials |
| Work on an existing site | [Updates](guides/updating-deployed-frontbase.md) and [backup and restore](backup-restore.md) | An upgrade path with a recovery point |
| Give an agent a task | [FrontAgent walkthrough](guides/frontagent.md) | A tested draft with explicit permissions |
| Extend the framework | [Contributor guide](../CONTRIBUTING.md) and [architecture](ARCHITECTURE.md) | A local checkout and verification commands |

## Build an application

- **Pages** · [Install a starter template](guides/installing-booking-for-x.md) · [Edit text in context](guides/frontend-text-editing.md)
- **Data** · [Bind data visually](guides/visual-data-binding.md) · [Start with a record card](guides/record-card-starting-points.md) · [Connect Supabase](guides/supabase-setup.md)
- **Automation** · [Build an inquiry form](guides/inquiry-form.md) · [Author a workflow](guides/workflow-authoring.md) · [Configure account mail](guides/password-reset-delivery.md)
- **Offline use** · [What saves locally, what syncs and how recovery works](guides/offline.md)

## Work with AI agents

| Guide | Use it for |
| --- | --- |
| [FrontAgent](guides/frontagent.md) | Workspace and visitor profiles, drafts, tools, revisions and access checks |
| [Browser models](guides/frontagent-browser.md) | Download sizes, MiniLM, offline preparation and device settings |
| [Authorized records](guides/frontagent-records.md) | Scope a connection to a person, group or record |
| [Runtime handoff](guides/frontagent-handoff.md) | Understand the boundaries of browser, Docker and remote execution |
| [MCP SDK](guides/mcp-sdk.md) | Integrate supported tools and clients |
| [Coding agent templates](guides/agent-authoring.md) | Use a coding assistant to author Frontbase components and workflows |

## Operate and develop

| Area | References |
| --- | --- |
| Deployment | [Docker from source](guides/self-host-docker.md) · [Console and host deployment](guides/console-and-deploy.md) · [Hosted setup](guides/hosted-cloud-setup.md) |
| Infrastructure | [Service configuration](system-services.md) · [Database providers](guides/infra-providers.md) · [Deployment bindings](guides/deployment-binding-providers.md) · [Database limitations](known-limitation-postgres-mysql.md) |
| Framework | [Package exports](../packages/frontbase/README.md) · [Package structure](PACKAGE-STRUCTURE.md) · [Stack](STACK.md) · [Compiler CLI](guides/cli.md) · [Author components](guides/authoring-components.md) |
| Verification | [Test plan](testing-plan.md) · [Package checks](../scripts/quality/README.md) · [Rendering tests](../golden-corpus/README.md) · [Security reporting](../SECURITY.md) |

## Project history

The [public roadmap](../ROADMAP.md) explains current priorities. [Decisions](history/DECISIONS.md), [engineering milestones](history/MILESTONES.md), [release audit](history/PUBLIC-RELEASE-AUDIT.md) and [historical plans](history/README.md) describe specific revisions. Use the [API router](../packages/backend/src/api/app.ts) for the current server layout.
