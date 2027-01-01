# Frontbase roadmap

[Documentation](docs/README.md) · [Build your first app](docs/guides/getting-started.md) · [FrontAgent](docs/guides/frontagent.md) · [Release history](CHANGELOG.md)

**Developer Preview · Reviewed 1 January 2027**

Our priority is a self-hosted app that you can build visually, run on infrastructure you control and use with an AI agent whose access you can inspect. The next release will focus on making the existing work available as a verified upgrade. Dates and a version number will follow package testing.

## Frontbase Cloud preview

[Publish a first page in the browser](docs/guides/cloud-first-page.md) on a `.frontbase.app` address. The hosted preview currently supports public, read-only visitor pages. Use sample content. The next milestone is for independent builders to publish changes, verify them signed out and return to their workspace without help.

[Workspace Agent on Cloud](docs/plans/cloud-workspace-agent.md) remains a launch priority. The [source pilot](docs/evidence/cloud-workspace-pilot.md) has working browser and hosted turns with read-only page permissions. Deployed qualification and reversible draft edits remain open.

We are checking onboarding, account recovery, service reliability and support before inviting a wider audience. Paid checkout, visitor sign-in and form delivery have separate acceptance checks. [See the launch plan](docs/plans/cloud-public-launch.md).

## What can I use?

| Area | Published in 0.8.0 | In the source tree for the next preview |
| --- | --- | --- |
| Build and publish | Visual builder, reusable components, connected data and workflows | Retain existing layouts and bindings through upgrades. |
| Self-hosting | Full npm starter with Docker, Cloudflare and Vercel targets | Check fresh installs, migrations and rollback against the same candidate. [Target support varies](docs/guides/deployment-support-matrix.md). |
| Offline use | Eligible pages on visit, local drafts and scoped synchronization | Recheck disconnected restart, model recovery and access changes. [Offline limits](docs/guides/offline.md) apply. |
| FrontAgent | Workspace and visitor profiles, tools, memory, approved views and reviewed tasks | Shared seven-tab editor, context and permission checks, host-assisted discovery and more portable CPU profiles. |
| Models | Browser profiles and a stock Qwen reference for Docker | Shared model registry and compute selection. A listed resource still needs a compatible, authorized host. |

The [published package record](docs/evidence/npm-0.8.0-published.json) identifies the eleven archives. Your deployed version determines what you see. A change to this repository does not update a pinned installation.

## Next preview

We will keep the existing models, ship the verified agent controls and fix narrow regressions such as a page-title request falling through to generation. The current scope ends at the following checks.

- **Apps keep working.** Build and test the framework, rerun the affected agent, permission and offline checks, and investigate any incorrect record, unexpected write or disclosure. A safety regression blocks release.
- **An adopter can install and upgrade.** Check all eleven packages from clean projects, run the full starter, and verify migration and rollback for each target we advertise as tested. Distinguish local checks from a hosted deployment.
- **Operators can make an informed decision.** Publish the artifact versions, support matrix, changelog, known limitations and recovery steps. Review the [release gates](docs/history/PUBLIC-RELEASE-STRATEGY.md#release-gates) before publishing. Existing installations choose when to upgrade.

A passing build is one of these checks. It does not establish general answer accuracy. Small models still struggle with unsupported fields and exact response formats. [Read the test results and limitations](docs/evidence/frontagent-11.md).

## After the next preview

| Priority | User outcome | How we will evaluate it |
| --- | --- | --- |
| 1 · Reliable answers | Ask ordinary questions, get a useful clarification when a field is missing and receive only the requested output. | Freeze new tasks, judge usefulness separately from exact formatting, and track both prevented errors and delivered answers. |
| 2 · Reasoning when useful | Choose whether a harder task merits extra compute. | Compare stock Qwen and Horizon under equal budgets on fresh work. Keep direct replies fast and preserve permissions. |
| 3 · More hardware choices | Run locally or on an approved host with explicit control over where data goes. | Measure six-thread CPU execution, real GPU inference, fallback, cancellation and resource limits on available hardware. |
| 4 · Broader device coverage | Recover reliably on more devices and deployment targets. | Test real mobile storage eviction and report fresh hosted checks separately from emulators. |

Training, weight edits, automatic GPU placement, native apps and nearby agent networks remain research topics. No automatic changes to models, billing or data sharing are scheduled.

[Engineering plan](docs/plans/frontagent-modules-9-11.md) · [Post-release experiments](docs/plans/frontagent-training.md#post-release-work) · [Contribute](CONTRIBUTING.md) · [Report a security issue privately](SECURITY.md)
