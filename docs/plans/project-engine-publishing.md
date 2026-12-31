# Project publishing and the platform website

[Rollout evidence](../evidence/project-engine-publishing.md) · P1–P7 deployed. The live read-only owner walkthrough and [bounded concurrent Cloud check](../evidence/cloud-concurrency.md) passed. Monitor independent pilot traffic separately.

Approved 31 December 2026. A workspace owns membership and billing. A project owns application content. An environment selects an authorized registered engine and its verified host. Folders organize pages within a project. Saving, publishing and deploying engine software remain separate. Extend [Cloud projects](../evidence/cloud-scope-ab.md) and retire the [temporary website integration](../evidence/cloud-visual-qualification.md) after qualification.

| Phase | Delivery | Acceptance |
| --- | --- | --- |
| P1 | Bind project, environment, engine and host on the server. | Enforce roles. Reject mismatched, archived and unbound scopes. Keep project data, previews and browser state separate. A read grant cannot publish. |
| P2 | Standard Pages and Builder publishing and withdrawal. | Publish immutable copies to one destination. No default-project fallback. Test identical page slugs in two projects. |
| P3 | Discover and adopt existing engines via the registry. | Verify provider identity, domain and bindings. Inventory published content. Never copy credentials or assume arbitrary HTML is editable. |
| P4 | Create Frontbase Website and associate frontbase-site. | Ordinary Infrastructure row with project, provider, domain and environment. Only authorized operators can manage the project. |
| P5 | Convert public routes into editable Builder layouts. | Preserve navigation, interactions, SEO, legacy integrations and assets. Record unsupported items. Verify private drafts. |
| P6 | Qualify an isolated preview. | Test responsive rendering, links, metadata, permissions, environment separation, rollback, withdrawal and default Cloud behavior. Run framework checks, build and security gates serially. |
| P7 | Promote verified pins and retire the bespoke panel and routes. | Verify management and public URLs, active versions and 14 read-only Study in USA checks. Roll back on mismatch. Preserve history. |

No changes to Study in USA, billing, DNS or unrelated tenants. Preserve traffic until the preview and rollback rehearsal pass. Record exact checks, gaps and pins in linked evidence.