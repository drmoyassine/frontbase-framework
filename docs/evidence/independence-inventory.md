# Independence review at 14df66e7b8eca5ab1de0d5421e1d2082aaac138e

This is a candidate list from tracked text, not a list of files to delete. Branding covers historic names and repository terminology. Historical identifies reliance on old comparison data. Convention includes unrelated technology examples. API and sync include every file under the affected implementation directories. Paths and identifiers include consumers. Review mixed files at assertion level. Preserve protocol behavior, licensed notices, user data and tenant isolation. No runtime removal is authorized by this list.

## Recursive mutation tests (42)

Preserve every invocation and its restoration checks. The workflow also runs setup and deployment mutations separately.

- packages/admin-console/test/mutation.mjs
- packages/backend/test/mutation.mjs
- packages/backend/test/auth-form-primary-mutation.mjs
- packages/backend/test/external-request-mutation.mjs
- packages/backend/test/sdk-http-mutation.mjs
- packages/backend/test/site-configuration-mutation.mjs
- packages/backend/test/site-page-reference-mutation.mjs
- packages/backend/test/directory-preview-mutation.mjs
- packages/backend/test/directory-layout-mutation.mjs
- packages/backend/test/editorial-mutation.mjs
- packages/backend/test/editorial-approval-mutation.mjs
- packages/backend/test/site-publication-mutation.mjs
- packages/backend/test/site-publication-seo-mutation.mjs
- packages/backend/test/site-publication-controls-mutation.mjs
- packages/backend/test/site-publication-chunks-mutation.mjs
- packages/backend/test/site-publication-manifest-mutation.mjs
- packages/backend/test/site-publication-chunk-integration-mutation.mjs
- packages/backend/test/page-changes-mutation.mjs
- packages/backend/test/template-preflight-mutation.mjs
- packages/backend/test/template-artifact-mutation.mjs
- packages/backend/test/landing-publication-mutation.mjs
- packages/backend/test/translation-storage-mutation.mjs
- packages/backend/test/translation-generation-mutation.mjs
- packages/backend/test/translation-live-list-mutation.mjs
- packages/backend/test/translation-locale-d1-prefix-mutation.mjs
- packages/compiler/test/mutation.mjs
- packages/edge-core/test/mutation.mjs
- packages/edge-core/test/directory-bindings-mutation.mjs
- packages/edge-core/test/public-form-draft-mutation.mjs
- packages/edge-core/test/template-landing-mutation.mjs
- packages/edge-core/test/direction-mutation.mjs
- packages/edge-core/test/localization-mutation.mjs
- packages/edge-core/test/patterns-mutation.mjs
- packages/edge-core/test/deployment-mutation.mjs
- packages/edge-infra/test/mutation.mjs
- packages/edge-infra/test/d1-rest-count-mutation.mjs
- packages/translation/test/localization-mutation.mjs
- packages/translation/test/revisions-mutation.mjs
- packages/translation/test/jobs-mutation.mjs
- packages/translation/test/postgrest-mutation.mjs
- packages/translation/test/accounting-mutation.mjs
- packages/translation/test/accounting-http-mutation.mjs

## Review candidates (769)

File | Signals | Proposed treatment
--- | --- | ---
.github/workflows/cf22-fresh-deploy.yml | branding | refactor references
.github/workflows/contracts.yml | branding | refactor references
docs/CLOUD-LAUNCH.md | convention, paths | refactor references
docs/backup-restore.md | paths | refactor references
docs/guides/console-and-deploy.md | identifiers | refactor references
docs/history/ARCHITECTURE-SPLIT.md | convention | remove obsolete prose after review
docs/history/DECISIONS.md | branding, historical, convention, paths, module | remove obsolete prose after review
docs/history/MILESTONES.md | branding, convention | remove obsolete prose after review
docs/history/OPENQUESTIONS.md | branding, convention | remove obsolete prose after review
docs/history/PUBLIC-RELEASE-AUDIT.md | branding, historical, paths | remove obsolete prose after review
docs/history/PUBLIC-RELEASE-R0-2026-10-08.md | branding, paths | remove obsolete prose after review
docs/history/PUBLIC-RELEASE-R2-AUTH-PRIMARY-REPAIR.md | paths | remove obsolete prose after review
docs/history/PUBLIC-RELEASE-R2-REQUEST-TRANSPORT-DELIVERY.md | paths | remove obsolete prose after review
docs/history/PUBLIC-RELEASE-R2-REQUEST-TRANSPORT-DESIGN.md | paths | remove obsolete prose after review
docs/history/PUBLIC-RELEASE-R2-SDK-HTTP-DELIVERY.md | paths | remove obsolete prose after review
docs/history/PUBLIC-RELEASE-R2-TRANSPORT-AUDIT.md | paths | remove obsolete prose after review
docs/history/cf-21-admin-parity-audit.md | convention, module | remove obsolete prose after review
docs/history/cf-22-admin-visual-parity-gap.md | branding, historical, convention, paths | remove obsolete prose after review
docs/history/cf-22-closure-plan.md | branding, historical, convention, paths | remove obsolete prose after review
docs/history/cf-22-handover.md | branding, historical, convention, paths | remove obsolete prose after review
docs/history/comprehensive-analysis.md | convention | remove obsolete prose after review
docs/history/connected-accounts-parity-delivery.md | branding, convention, paths | remove obsolete prose after review
docs/history/delivery/console-db-identity-delivery-report.md | branding | remove obsolete prose after review
docs/history/delivery/m3.0.1-mutation-harness-report.md | branding | remove obsolete prose after review
docs/history/delivery/phase1-delivery-report.md | branding | remove obsolete prose after review
docs/history/delivery/phase2-delivery-report.md | branding | remove obsolete prose after review
docs/history/frontbase_framework_proposal_v1 | convention | remove obsolete prose after review
docs/history/phase-3-consolidated-delivery.md | branding | remove obsolete prose after review
docs/history/phase-3b-delivery.md | branding | remove obsolete prose after review
docs/history/phase-3c-delivery.md | branding | remove obsolete prose after review
docs/history/plans/console-db-provisioning-sprint.md | branding | remove obsolete prose after review
docs/history/plans/frontbase_agentic_framework_plan.md | branding | remove obsolete prose after review
docs/history/plans/identity-and-provisioning-sprint.md | branding, convention | remove obsolete prose after review
docs/history/plans/phase1-compiler-cli-sprint.md | branding | remove obsolete prose after review
docs/history/plans/phase2-cms-sprint.md | branding | remove obsolete prose after review
docs/history/plans/phase3-agent-experience-sprint.md | branding | remove obsolete prose after review
docs/history/reports/CF22_A3_differential_parity_run.md | branding, historical, convention | remove obsolete prose after review
docs/history/reports/CF22_B_C_E_closure_report.md | branding, historical, convention | remove obsolete prose after review
docs/history/reports/CF22_closing_A_QA_review.md | branding, historical | remove obsolete prose after review
docs/history/reports/CF22_closing_A_delivery_report.md | historical, paths | remove obsolete prose after review
docs/history/reports/CONSOLE_CONSUMER_MAP.md | branding | remove obsolete prose after review
docs/history/reports/facade-audit.html | historical, convention, paths | remove obsolete prose after review
docs/history/reports/provider-coverage.md | branding, paths | remove obsolete prose after review
docs/known-limitation-postgres-mysql.md | paths | refactor references
docs/plans/claude-usa-verification/capacity.md | paths | refactor references
docs/plans/connected-provider-roadmap-20261101.md | paths | refactor references
docs/plans/frontbase-ai-native-translation-architecture-20261016.md | paths | refactor references
docs/plans/frontbase-app-menus-plan-20261013.md | module | preserve behavior and review naming
docs/plans/frontbase-current-product-gaps-20261022.md | branding, historical, paths | replace decision criteria
docs/plans/frontbase-datasource-test-feedback-20261019.md | paths, module | refactor references
docs/plans/frontbase-deployment-profiles-20261020.md | paths | refactor references
docs/plans/frontbase-native-postgrest-inspector-20261019.md | paths | refactor references
docs/plans/frontbase-public-release-finalization-20261022.md | branding | refactor references
docs/plans/frontbase-study-in-usa-translations-execution-20261020.md | historical, paths, module | replace decision criteria
docs/plans/frontbase-translation-accounting-http-20261017.md | paths | refactor references
docs/plans/frontbase-translation-ai-dispatch-plan-20261017.md | paths | refactor references
docs/plans/frontbase-translation-ai-t1-20261017.md | paths | refactor references
docs/plans/frontbase-translation-allowance-reconciliation-20261018.md | paths | refactor references
docs/plans/frontbase-translation-host-allowance-20261017.md | paths | refactor references
docs/plans/frontbase-translation-review-ui-20261018.md | paths | refactor references
docs/plans/frontbase-translation-reviewed-batches-20261018.md | paths | refactor references
docs/plans/frontbase-translation-saved-view-inputs-20261018.md | paths | refactor references
docs/plans/frontbase-translation-storage-20261017.md | paths | refactor references
docs/plans/frontbase-wizard-provider-split-multistep-20261031.md | paths | refactor references
docs/plans/history/wordpress-pilot-parallel-handoff-2026-10-09-before-replan.md | paths | refactor references
docs/plans/history/wordpress-pilot-roadmap-2026-10-09-before-replan.md | paths | refactor references
docs/plans/local-deployment-onboarding-20261026.md | paths | refactor references
docs/plans/seo-and-discovery-20261130.md | paths | refactor references
docs/plans/template-binding-consolidation-20261102.md | paths | refactor references
docs/plans/wordpress-migration-pilot.md | paths | refactor references
docs/plans/wordpress-pilot-active-capture-route-audit.md | paths | refactor references
docs/plans/wordpress-pilot-catalog-route-inventory.md | paths | refactor references
docs/plans/wordpress-pilot-claude-verification-packet.md | paths | refactor references
docs/plans/wordpress-pilot-garage-storage.md | paths | refactor references
docs/plans/wordpress-pilot-inquiry-production-contract.md | paths | refactor references
docs/plans/wordpress-pilot-namespace-writer-inventory.md | paths | refactor references
docs/plans/wordpress-pilot-p0-results.md | paths | refactor references
docs/plans/wordpress-pilot-p0.md | paths | refactor references
docs/plans/wordpress-pilot-p2a-contract.md | paths | refactor references
docs/plans/wordpress-pilot-packaging-review.md | paths | refactor references
docs/plans/wordpress-pilot-page-route-audit-admin.md | paths | refactor references
docs/plans/wordpress-pilot-parallel-wave1-behavior.md | paths | refactor references
docs/plans/wordpress-pilot-public-host-contract.md | paths | refactor references
docs/plans/wordpress-pilot-publication-chunks.md | paths | refactor references
docs/plans/wordpress-pilot-route-namespace-audit.md | paths | refactor references
docs/plans/wordpress-pilot-route-policy-reconciliation.md | paths | refactor references
docs/plans/wordpress-pilot-settings-ownership-analysis-20261012.md | paths | refactor references
docs/reports/CF22_A3_differential_parity_report.json | branding, historical, module | replace decision criteria
docs/reports/console-type-inventory-20261026.json | module | preserve behavior and review naming
docs/reports/frontbase-finalization-20261022.json | historical | replace decision criteria
docs/reports/study-in-usa-rehearsal-cutover-runbook.md | historical | replace decision criteria
docs/reports/task14-package-acceptance.md | paths | refactor references
docs/system-services.md | paths | refactor references
docs/translation-exclusions.md | historical | replace decision criteria
examples/cf-full/api/cms.mjs | branding, identifiers, module | regenerate
examples/cf-full/build.mjs | paths | refactor references
examples/cf-full/e2e/console.spec.ts | convention | preserve behavior and review naming
examples/cf-full/e2e/pilot-quality/seed/global-setup.ts | paths | refactor references
examples/cf-full/e2e/publication/browser.ts | paths | refactor references
examples/cf-full/src/form-security-env.ts | identifiers | refactor references
examples/cf-full/src/hosted-cloud.ts | paths | refactor references
examples/cf-full/src/manifest.ts | branding | refactor references
examples/cf-full/src/smoke-cloud.ts | branding | refactor references
examples/cf-full/src/smoke-publication.ts | paths | refactor references
examples/cf-full/src/smoke.ts | branding, convention | refactor references
examples/cf-full/src/worker.ts | branding, convention, identifiers | refactor references
examples/cf-full/test/admin-passkeys-browser.mjs | identifiers | refactor references
examples/cf-full/test/booking-detail-browser.mjs | paths | refactor references
examples/cf-full/test/garage-storage.mjs | identifiers | refactor references
examples/cf-full/test/legacy-pages-upgrade.mjs | paths | refactor references
examples/cf-full/test/route-dispatch-audit.mjs | paths | refactor references
examples/cf-full/test/shared-layout-browser.mjs | paths | refactor references
examples/cf-full/test/template-editorial.mjs | paths | refactor references
examples/education-template-proof/src/proof.mjs | identifiers | refactor references
examples/education-template-proof/src/selfcheck.mjs | identifiers | refactor references
examples/education-template-proof/test/destination-proof.test.mjs | identifiers | refactor references
examples/education-template-proof/test/recovery-contract.test.mjs | identifiers | refactor references
golden-corpus/layouts/enterprise.json | convention | preserve behavior and review naming
golden-corpus/layouts/homee.json | convention | preserve behavior and review naming
golden-corpus/manifest.json | branding | refactor references
golden-corpus/pages/enterprise.html | convention | preserve behavior and review naming
golden-corpus/pages/homee.html | convention | preserve behavior and review naming
packages/admin-console/src/lib/api.ts | branding | refactor references
packages/backend/contracts/framework.openapi.json | branding, module | refactor references
packages/backend/contracts/openapi.community.json | branding, module | refactor references
packages/backend/contracts/openapi.full.json | branding, module | refactor references
packages/backend/package-DESKTOP-3M67GL2.json | historical | replace decision criteria
packages/backend/package.json | historical | replace decision criteria
packages/backend/scripts/emit-openapi.mjs | branding, identifiers, paths | refactor references
packages/backend/scripts/selfhost-ops.mjs | paths | refactor references
packages/backend/src/compat/agent-revisions.ts | api | refactor references
packages/backend/src/compat/app-user-sessions.ts | api | refactor references
packages/backend/src/compat/app.ts | branding, convention, identifiers, api | refactor references
packages/backend/src/compat/appointments.ts | api | refactor references
packages/backend/src/compat/assets.ts | branding, convention, api | refactor references
packages/backend/src/compat/backup-restore.ts | api | refactor references
packages/backend/src/compat/booking-site-palette.ts | api | refactor references
packages/backend/src/compat/booking-template.ts | api | refactor references
packages/backend/src/compat/bucket-upload-security.ts | api | refactor references
packages/backend/src/compat/capture-route-inventory.ts | api | refactor references
packages/backend/src/compat/catalog-route-inventory.ts | api | refactor references
packages/backend/src/compat/community-spec.ts | branding, module, api | regenerate
packages/backend/src/compat/connect-enrichment.ts | api | refactor references
packages/backend/src/compat/credential-resolver.ts | api | refactor references
packages/backend/src/compat/datasource-schema.ts | api | refactor references
packages/backend/src/compat/deployment-storage.ts | api | refactor references
packages/backend/src/compat/directory-configuration.ts | api | refactor references
packages/backend/src/compat/document-structured-data.ts | api | refactor references
packages/backend/src/compat/editable-view-conversion.ts | api | refactor references
packages/backend/src/compat/editorial-adapter.ts | api | refactor references
packages/backend/src/compat/editorial-approval-store.ts | api | refactor references
packages/backend/src/compat/element-settings-capture.ts | api | refactor references
packages/backend/src/compat/email/messages.ts | api | refactor references
packages/backend/src/compat/email/resend.ts | branding, api | refactor references
packages/backend/src/compat/email/transactional.ts | api | refactor references
packages/backend/src/compat/enrichment.ts | branding, convention, api | refactor references
packages/backend/src/compat/external-http.ts | api | refactor references
packages/backend/src/compat/form-protection.ts | api | refactor references
packages/backend/src/compat/form-record-write.ts | api | refactor references
packages/backend/src/compat/form-view-choices.ts | api | refactor references
packages/backend/src/compat/frontagent-access.ts | api | refactor references
packages/backend/src/compat/frontend-copy.ts | api | refactor references
packages/backend/src/compat/frontend-editor.ts | api | refactor references
packages/backend/src/compat/frontend-layout-editor.ts | api | refactor references
packages/backend/src/compat/frontend-records.ts | api | refactor references
packages/backend/src/compat/inquiries.ts | api | refactor references
packages/backend/src/compat/inquiry-attachments.ts | api | refactor references
packages/backend/src/compat/landing-publication-prepare.ts | api | refactor references
packages/backend/src/compat/live-document-seo.ts | api | refactor references
packages/backend/src/compat/live-layout-publication.ts | api | refactor references
packages/backend/src/compat/live-layout-reader.ts | api | refactor references
packages/backend/src/compat/live-layout-runtime.ts | api | refactor references
packages/backend/src/compat/live-layout-serving.ts | api | refactor references
packages/backend/src/compat/live-layout-sitemap.ts | api | refactor references
packages/backend/src/compat/live-page-settings.ts | api | refactor references
packages/backend/src/compat/live-query-batch.ts | api | refactor references
packages/backend/src/compat/live-translation-identities.ts | api | refactor references
packages/backend/src/compat/live-translation.ts | api | refactor references
packages/backend/src/compat/locale-route-reservation.ts | api | refactor references
packages/backend/src/compat/menu-audience-host.ts | api | refactor references
packages/backend/src/compat/menu-audience-supabase.ts | api | refactor references
packages/backend/src/compat/menu-audience.ts | api | refactor references
packages/backend/src/compat/menus-capture.ts | api | refactor references
packages/backend/src/compat/menus-runtime.ts | api | refactor references
packages/backend/src/compat/menus-snapshot.ts | api | refactor references
packages/backend/src/compat/menus-store.ts | api | refactor references
packages/backend/src/compat/menus-workflow.ts | api | refactor references
packages/backend/src/compat/page-change-store.ts | api | refactor references
packages/backend/src/compat/pages-organization.ts | api | refactor references
packages/backend/src/compat/pages-store.ts | api | refactor references
packages/backend/src/compat/pages-workspace.ts | api | refactor references
packages/backend/src/compat/pilot-live-lists.ts | api | refactor references
packages/backend/src/compat/plans/catalog.ts | branding, api | refactor references
packages/backend/src/compat/plans/gates.ts | branding, api | refactor references
packages/backend/src/compat/postgrest-connection-test.ts | api | refactor references
packages/backend/src/compat/postgrest-inspector.ts | api | refactor references
packages/backend/src/compat/providers/cloudflare.ts | api | refactor references
packages/backend/src/compat/providers/google_sheets.ts | api | refactor references
packages/backend/src/compat/providers/index.ts | api | refactor references
packages/backend/src/compat/providers/merge-account.ts | branding, api | refactor references
packages/backend/src/compat/providers/neon.ts | api | refactor references
packages/backend/src/compat/providers/supabase.ts | api | refactor references
packages/backend/src/compat/providers/turso.ts | api | refactor references
packages/backend/src/compat/providers/types.ts | api | refactor references
packages/backend/src/compat/providers/wordpress.ts | api | refactor references
packages/backend/src/compat/publication-binding-diagnostics.ts | api | refactor references
packages/backend/src/compat/publication-hash.ts | api | refactor references
packages/backend/src/compat/publication-list-source.ts | api | refactor references
packages/backend/src/compat/publication-record-context.ts | api | refactor references
packages/backend/src/compat/publication-version.ts | api | refactor references
packages/backend/src/compat/published-live-access.ts | api | refactor references
packages/backend/src/compat/published-live-query.ts | api | refactor references
packages/backend/src/compat/published-route-bindings.ts | api | refactor references
packages/backend/src/compat/rag/embedding.ts | branding, api | refactor references
packages/backend/src/compat/rag/processor.ts | branding, api | refactor references
packages/backend/src/compat/rag/routes.ts | api | refactor references
packages/backend/src/compat/rate-limit-store.ts | identifiers, api | refactor references
packages/backend/src/compat/read-failure.ts | api | refactor references
packages/backend/src/compat/record-fields.ts | api | refactor references
packages/backend/src/compat/remote-agent-personas.ts | api | refactor references
packages/backend/src/compat/request-validation.ts | branding, convention, identifiers, api | refactor references
packages/backend/src/compat/route-namespace-audit.ts | api | refactor references
packages/backend/src/compat/routes/account.ts | api | refactor references
packages/backend/src/compat/routes/actions.ts | branding, api | refactor references
packages/backend/src/compat/routes/admin-mfa.ts | api | refactor references
packages/backend/src/compat/routes/admin-plans.ts | convention, api | refactor references
packages/backend/src/compat/routes/admin-tenants.ts | convention, api | refactor references
packages/backend/src/compat/routes/agent-compat.ts | api | refactor references
packages/backend/src/compat/routes/app-users.ts | api | refactor references
packages/backend/src/compat/routes/auth-compat.ts | branding, convention, api | refactor references
packages/backend/src/compat/routes/auth-forms.ts | convention, api | refactor references
packages/backend/src/compat/routes/billing.ts | api | refactor references
packages/backend/src/compat/routes/bucket-upload-security.ts | api | refactor references
packages/backend/src/compat/routes/data-execute.ts | branding, api | refactor references
packages/backend/src/compat/routes/database.ts | branding, convention, api | refactor references
packages/backend/src/compat/routes/deployment-bindings.ts | api | refactor references
packages/backend/src/compat/routes/directory-preview.ts | api | refactor references
packages/backend/src/compat/routes/edge-databases.ts | branding, api | refactor references
packages/backend/src/compat/routes/edge-engines.ts | api | refactor references
packages/backend/src/compat/routes/edge-generic.ts | branding, convention, api | refactor references
packages/backend/src/compat/routes/edge-misc.ts | branding, convention, api | refactor references
packages/backend/src/compat/routes/edge-providers.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/basic.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/bearer.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/custom.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/index.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/cache.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/cloudflare.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/deno.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/google_sheets.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/index.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/neon.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/netlify.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/supabase.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/turso.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/upstash.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/vercel.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/wordpress.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/resources/wordpress_plugin.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/s3.ts | api | refactor references
packages/backend/src/compat/routes/edge-providers/strategies/types.ts | api | refactor references
packages/backend/src/compat/routes/edge-shapes.ts | branding, api | refactor references
packages/backend/src/compat/routes/editorial.ts | api | refactor references
packages/backend/src/compat/routes/email-inbound.ts | api | refactor references
packages/backend/src/compat/routes/frontagent-visitors.ts | api | refactor references
packages/backend/src/compat/routes/frontend-edit.ts | api | refactor references
packages/backend/src/compat/routes/huggingface-app.ts | api | refactor references
packages/backend/src/compat/routes/huggingface-spaces.ts | api | refactor references
packages/backend/src/compat/routes/inquiries.ts | api | refactor references
packages/backend/src/compat/routes/kaggle-bridge.ts | api | refactor references
packages/backend/src/compat/routes/kaggle-deployments.ts | api | refactor references
packages/backend/src/compat/routes/kaggle-inference.ts | api | refactor references
packages/backend/src/compat/routes/kaggle-notebook.ts | api | refactor references
packages/backend/src/compat/routes/lightning-deployments.ts | api | refactor references
packages/backend/src/compat/routes/lightning-studio.ts | api | refactor references
packages/backend/src/compat/routes/live-layout-publication.ts | api | refactor references
packages/backend/src/compat/routes/menus.ts | api | refactor references
packages/backend/src/compat/routes/meta.ts | branding, identifiers, module, api | refactor references
packages/backend/src/compat/routes/page-changes.ts | api | refactor references
packages/backend/src/compat/routes/page-route-audit.ts | api | refactor references
packages/backend/src/compat/routes/pages-organization.ts | api | refactor references
packages/backend/src/compat/routes/pages-workspace.ts | api | refactor references
packages/backend/src/compat/routes/pages.ts | branding, identifiers, api | refactor references
packages/backend/src/compat/routes/passkeys.ts | api | refactor references
packages/backend/src/compat/routes/pilot-live-lists.ts | api | refactor references
packages/backend/src/compat/routes/project.ts | branding, convention, api | refactor references
packages/backend/src/compat/routes/rls.ts | branding, convention, api | refactor references
packages/backend/src/compat/routes/security-events.ts | branding, api | refactor references
packages/backend/src/compat/routes/settings.ts | convention, api | refactor references
packages/backend/src/compat/routes/site-configuration.ts | api | refactor references
packages/backend/src/compat/routes/site-publication-controls.ts | api | refactor references
packages/backend/src/compat/routes/site-publication.ts | api | refactor references
packages/backend/src/compat/routes/storage.ts | branding, api | refactor references
packages/backend/src/compat/routes/sync-shapes.ts | api | refactor references
packages/backend/src/compat/routes/sync.ts | branding, convention, api | refactor references
packages/backend/src/compat/routes/system-queue.ts | api | refactor references
packages/backend/src/compat/routes/template-artifact.ts | api | refactor references
packages/backend/src/compat/routes/template-install.ts | api | refactor references
packages/backend/src/compat/routes/template-preflight.ts | api | refactor references
packages/backend/src/compat/routes/tenants.ts | convention, api | refactor references
packages/backend/src/compat/routes/themes.ts | api | refactor references
packages/backend/src/compat/routes/translation-batches.ts | api | refactor references
packages/backend/src/compat/routes/translation-generation.ts | api | refactor references
packages/backend/src/compat/routes/translation-glossary.ts | api | refactor references
packages/backend/src/compat/routes/translation-homepage.ts | api | refactor references
packages/backend/src/compat/routes/translation-storage.ts | api | refactor references
packages/backend/src/compat/routes/variables.ts | api | refactor references
packages/backend/src/compat/routes/workflows.ts | branding, convention, api | refactor references
packages/backend/src/compat/routes/workspace-agent-profile.ts | api | refactor references
packages/backend/src/compat/routes/workspace-harness.ts | api | refactor references
packages/backend/src/compat/routes/workspace-logs.ts | api | refactor references
packages/backend/src/compat/routes/workspace-models.ts | api | refactor references
packages/backend/src/compat/rpc-body.ts | api | refactor references
packages/backend/src/compat/s3-bucket-selection.ts | api | refactor references
packages/backend/src/compat/saved-view-http.ts | api | refactor references
packages/backend/src/compat/saved-view-query.ts | api | refactor references
packages/backend/src/compat/single-table-rpc.ts | api | refactor references
packages/backend/src/compat/site-configuration-store.ts | api | refactor references
packages/backend/src/compat/site-publication-approval-check.ts | api | refactor references
packages/backend/src/compat/site-publication-chunk-prepare.ts | api | refactor references
packages/backend/src/compat/site-publication-chunk-queries.ts | api | refactor references
packages/backend/src/compat/site-publication-chunk-runtime.ts | api | refactor references
packages/backend/src/compat/site-publication-chunks.ts | api | refactor references
packages/backend/src/compat/site-publication-manifest.ts | api | refactor references
packages/backend/src/compat/site-publication-prepare.ts | api | refactor references
packages/backend/src/compat/site-publication-preview-links.ts | api | refactor references
packages/backend/src/compat/site-publication-review-store.ts | api | refactor references
packages/backend/src/compat/site-publication-runtime.ts | api | refactor references
packages/backend/src/compat/site-publication-serving.ts | api | refactor references
packages/backend/src/compat/site-publication-sitemap.ts | api | refactor references
packages/backend/src/compat/site-publication-store.ts | api | refactor references
packages/backend/src/compat/spec.ts | branding, convention, identifiers, api | refactor references
packages/backend/src/compat/store.ts | branding, api | refactor references
packages/backend/src/compat/stubs.ts | identifiers, api | refactor references
packages/backend/src/compat/supabase-cloud-auth.ts | api | refactor references
packages/backend/src/compat/supabase-setup-sql.ts | branding, api | refactor references
packages/backend/src/compat/sync-store.ts | api | refactor references
packages/backend/src/compat/system-services.ts | branding, api | refactor references
packages/backend/src/compat/template-artifact.ts | api | refactor references
packages/backend/src/compat/template-install-store.ts | api | refactor references
packages/backend/src/compat/template-listing.ts | api | refactor references
packages/backend/src/compat/template-policy-preview.ts | api | refactor references
packages/backend/src/compat/template-policy-runtime.ts | api | refactor references
packages/backend/src/compat/template-policy.ts | api | refactor references
packages/backend/src/compat/template-publication-prepare.ts | api | refactor references
packages/backend/src/compat/template-registry.ts | api | refactor references
packages/backend/src/compat/template-route.ts | api | refactor references
packages/backend/src/compat/translation-allowance.ts | api | refactor references
packages/backend/src/compat/translation-batches.ts | api | refactor references
packages/backend/src/compat/translation-discovery.ts | api | refactor references
packages/backend/src/compat/translation-generation.ts | api | refactor references
packages/backend/src/compat/translation-glossary.ts | api | refactor references
packages/backend/src/compat/translation-homepage-serving.ts | api | refactor references
packages/backend/src/compat/translation-homepage.ts | api | refactor references
packages/backend/src/compat/translation-inputs.ts | api | refactor references
packages/backend/src/compat/translation-models.ts | api | refactor references
packages/backend/src/compat/translation-page-preview.ts | api | refactor references
packages/backend/src/compat/translation-record-preview.ts | api | refactor references
packages/backend/src/compat/translation-storage.ts | api | refactor references
packages/backend/src/compat/view-aggregate.ts | api | refactor references
packages/backend/src/compat/view-usage.ts | api | refactor references
packages/backend/src/compat/workflow-authoring.ts | api | refactor references
packages/backend/src/compat/zod.gen.ts | api | refactor references
packages/backend/src/db/migrations.ts | branding | refactor references
packages/backend/src/db/phase2-store.ts | branding | refactor references
packages/backend/src/db/schema.ts | branding | refactor references
packages/backend/src/index.ts | branding, convention, identifiers | refactor references
packages/backend/src/mw/errors.ts | branding, convention | refactor references
packages/backend/src/tenancy/host.ts | convention | preserve behavior and review naming
packages/backend/test/account-refresh-mutation.mjs | paths | refactor references
packages/backend/test/account-refresh.mjs | paths | refactor references
packages/backend/test/admin-account.mjs | identifiers, paths | refactor references
packages/backend/test/admin-mfa.mjs | identifiers | refactor references
packages/backend/test/admin-tenants.mjs | identifiers, paths | refactor references
packages/backend/test/app-user-session-mutation.mjs | paths | refactor references
packages/backend/test/app-user-session.mjs | identifiers, paths | refactor references
packages/backend/test/auth-form-primary-mutation.mjs | paths | refactor references
packages/backend/test/auth-form-primary.mjs | identifiers, paths | refactor references
packages/backend/test/backup-restore-mutation.mjs | paths | refactor references
packages/backend/test/backup-restore.mjs | paths | refactor references
packages/backend/test/behavior-isolation-diagnostic.mjs | paths | refactor references
packages/backend/test/behavior-measurement-mutation.mjs | paths | refactor references
packages/backend/test/block-versions-browser.mjs | identifiers, paths | refactor references
packages/backend/test/block-versions-mutation.mjs | paths | refactor references
packages/backend/test/capture-route-inventory-controls.mjs | paths | refactor references
packages/backend/test/capture-route-inventory.mjs | paths | refactor references
packages/backend/test/catalog-route-inventory-controls.mjs | paths | refactor references
packages/backend/test/catalog-route-inventory.mjs | paths | refactor references
packages/backend/test/cloud-billing-sandbox.mjs | identifiers, paths | refactor references
packages/backend/test/cloud-billing.mjs | identifiers, paths | refactor references
packages/backend/test/cloud-plan-gates.mjs | identifiers, paths | refactor references
packages/backend/test/cloud-rate-limit.mjs | convention, identifiers, paths | refactor references
packages/backend/test/cloud-serving.mjs | identifiers, paths | refactor references
packages/backend/test/cloud-signup.mjs | identifiers, paths | refactor references
packages/backend/test/cloud-supabase-auth.mjs | identifiers, paths | refactor references
packages/backend/test/compat-auth-guard.mjs | identifiers, paths | refactor references
packages/backend/test/compat-behavior-auth.mjs | identifiers, paths | refactor references
packages/backend/test/compat-conformance.mjs | historical, identifiers, paths | replace decision criteria
packages/backend/test/compat-database-security.mjs | branding, identifiers, paths | refactor references
packages/backend/test/compat-negative.mjs | identifiers, paths | refactor references
packages/backend/test/compat-parity-foundation.mjs | convention, identifiers, paths | refactor references
packages/backend/test/compat-security.mjs | identifiers, paths | refactor references
packages/backend/test/compat-sync-functional.mjs | identifiers, paths | refactor references
packages/backend/test/compat-tenant-matrix.mjs | branding, identifiers, paths | refactor references
packages/backend/test/compat-variables.mjs | identifiers, paths | refactor references
packages/backend/test/compat-wave1.mjs | identifiers, paths | refactor references
packages/backend/test/compat-wave1b.mjs | identifiers, paths | refactor references
packages/backend/test/compat-work-e.mjs | branding, identifiers, paths | refactor references
packages/backend/test/control-plane-personas.mjs | identifiers, paths | refactor references
packages/backend/test/datasource-schema.mjs | identifiers, paths | refactor references
packages/backend/test/datasource-selection.mjs | paths | refactor references
packages/backend/test/deployment-bindings.mjs | identifiers, paths | refactor references
packages/backend/test/deployment-storage.mjs | identifiers, paths | refactor references
packages/backend/test/deployment-supabase-storage.mjs | paths | refactor references
packages/backend/test/directory-configuration.mjs | identifiers, paths | refactor references
packages/backend/test/directory-layout-mutation.mjs | paths | refactor references
packages/backend/test/directory-preview-mutation.mjs | paths | refactor references
packages/backend/test/directory-preview.mjs | identifiers, paths | refactor references
packages/backend/test/edge-defaults.mjs | branding, identifiers, paths | refactor references
packages/backend/test/editable-view-conversion.mjs | paths | refactor references
packages/backend/test/editorial-approval-batch-mutation.mjs | paths | refactor references
packages/backend/test/editorial-approval-batch.mjs | paths | refactor references
packages/backend/test/editorial-approval-mutation.mjs | paths | refactor references
packages/backend/test/editorial-approval.mjs | identifiers, paths | refactor references
packages/backend/test/editorial-mutation.mjs | paths | refactor references
packages/backend/test/editorial.mjs | identifiers, paths | refactor references
packages/backend/test/element-settings-capture-mutation.mjs | paths | refactor references
packages/backend/test/email-inbound.mjs | identifiers, paths | refactor references
packages/backend/test/engine-remote-refusal.mjs | identifiers, paths | refactor references
packages/backend/test/engine-transfer-refusal.mjs | identifiers, paths | refactor references
packages/backend/test/enrichment.mjs | branding, convention, paths | refactor references
packages/backend/test/external-http-security.mjs | paths | refactor references
packages/backend/test/external-request-mutation.mjs | paths | refactor references
packages/backend/test/external-request.mjs | paths | refactor references
packages/backend/test/feature-gates.mjs | identifiers, paths | refactor references
packages/backend/test/form-protection.mjs | paths | refactor references
packages/backend/test/form-record-retry.mjs | paths | refactor references
packages/backend/test/form-view-choices.mjs | paths | refactor references
packages/backend/test/form-workflow-retry.mjs | paths | refactor references
packages/backend/test/frontend-edit-locales.mjs | identifiers, paths | refactor references
packages/backend/test/frontend-edit-mutation.mjs | paths | refactor references
packages/backend/test/frontend-edit.mjs | identifiers, paths | refactor references
packages/backend/test/frontend-layout-draft.mjs | identifiers, paths | refactor references
packages/backend/test/frontend-records-mutation.mjs | paths | refactor references
packages/backend/test/frontend-records.mjs | identifiers, paths | refactor references
packages/backend/test/homepage-seed-mutation.mjs | paths | refactor references
packages/backend/test/homepage-seed.mjs | paths | refactor references
packages/backend/test/http-policy-mutation.mjs | paths | refactor references
packages/backend/test/http-provider-repair-mutation.mjs | paths | refactor references
packages/backend/test/huggingface-spaces.mjs | identifiers, paths | refactor references
packages/backend/test/kaggle-bridge.py | paths | refactor references
packages/backend/test/kaggle-deployments.mjs | identifiers, paths | refactor references
packages/backend/test/landing-publication-mutation.mjs | paths | refactor references
packages/backend/test/landing-publication.mjs | paths | refactor references
packages/backend/test/lightning-deployments.mjs | identifiers, paths | refactor references
packages/backend/test/live-layout-routes.mjs | identifiers, paths | refactor references
packages/backend/test/live-layout-serving.mjs | paths | refactor references
packages/backend/test/live-list-browser.mjs | identifiers, paths | refactor references
packages/backend/test/live-list-consistency.mjs | identifiers, paths | refactor references
packages/backend/test/live-page-settings.mjs | paths | refactor references
packages/backend/test/live-query-batch.mjs | paths | refactor references
packages/backend/test/live-translation.mjs | paths | refactor references
packages/backend/test/menu-audience-host.mjs | paths | refactor references
packages/backend/test/menu-audience.mjs | paths | refactor references
packages/backend/test/menus-capture.mjs | paths | refactor references
packages/backend/test/menus-mutation.mjs | paths | refactor references
packages/backend/test/menus-preview-links.mjs | paths | refactor references
packages/backend/test/menus-publication.mjs | paths | refactor references
packages/backend/test/menus-snapshot.mjs | paths | refactor references
packages/backend/test/menus-workflow-mutation.mjs | paths | refactor references
packages/backend/test/menus.mjs | paths | refactor references
packages/backend/test/mutation.mjs | paths | refactor references
packages/backend/test/native-forms.fixture.mjs | identifiers, paths | refactor references
packages/backend/test/native-kv.mjs | paths | refactor references
packages/backend/test/native-r2.mjs | identifiers, paths | refactor references
packages/backend/test/neon-client-experiment.mjs | paths | refactor references
packages/backend/test/neon-http-runner.mjs | paths | refactor references
packages/backend/test/neon-transport-diagnostic.mjs | paths | refactor references
packages/backend/test/page-change-restart-fixture.mjs | paths | refactor references
packages/backend/test/page-changes-mutation.mjs | paths | refactor references
packages/backend/test/page-changes.mjs | identifiers, paths | refactor references
packages/backend/test/page-route-audit-controls.mjs | paths | refactor references
packages/backend/test/page-route-audit.mjs | identifiers, paths | refactor references
packages/backend/test/pages-organization.mjs | paths | refactor references
packages/backend/test/pages-workspace-mutation.mjs | paths | refactor references
packages/backend/test/pages-workspace.mjs | paths | refactor references
packages/backend/test/parallel-wave1-behavior-candidate.mjs | identifiers, paths | refactor references
packages/backend/test/pilot-live-lists-mutation.mjs | paths | refactor references
packages/backend/test/pilot-live-lists.mjs | identifiers, paths | refactor references
packages/backend/test/postgrest-connection.mjs | identifiers, paths | refactor references
packages/backend/test/postgrest-inspector.mjs | identifiers, paths | refactor references
packages/backend/test/project-site-identity.mjs | identifiers, paths | refactor references
packages/backend/test/provider-oauth-kaggle.mjs | identifiers, paths | refactor references
packages/backend/test/provider-oauth-resources.mjs | identifiers, paths | refactor references
packages/backend/test/provider-oauth-strategy.mjs | paths | refactor references
packages/backend/test/provider-oauth.mjs | identifiers, paths | refactor references
packages/backend/test/providers-cloudflare.mjs | paths | refactor references
packages/backend/test/providers-google_sheets.mjs | paths | refactor references
packages/backend/test/providers-kaggle.mjs | paths | refactor references
packages/backend/test/providers-neon.mjs | paths | refactor references
packages/backend/test/providers-openrouter.mjs | paths | refactor references
packages/backend/test/providers-s3.mjs | paths | refactor references
packages/backend/test/providers-supabase.mjs | identifiers, paths | refactor references
packages/backend/test/providers-turso.mjs | paths | refactor references
packages/backend/test/providers-wordpress.mjs | paths | refactor references
packages/backend/test/publication-binding-diagnostics.mjs | identifiers, paths | refactor references
packages/backend/test/publication-projected-postgres.mjs | paths | refactor references
packages/backend/test/publication-record-context-mutation.mjs | paths | refactor references
packages/backend/test/publication-record-context.mjs | identifiers, paths | refactor references
packages/backend/test/published-inquiry.fixture.mjs | identifiers, paths | refactor references
packages/backend/test/published-live-query.mjs | paths | refactor references
packages/backend/test/rag.mjs | identifiers, paths | refactor references
packages/backend/test/read-failure.mjs | paths | refactor references
packages/backend/test/record-fields-mutation.mjs | paths | refactor references
packages/backend/test/record-fields.mjs | paths | refactor references
packages/backend/test/route-identity-diagnostic.mjs | paths | refactor references
packages/backend/test/route-namespace-audit-controls.mjs | paths | refactor references
packages/backend/test/route-namespace-audit.mjs | paths | refactor references
packages/backend/test/routed-ops.mjs | identifiers, paths | refactor references
packages/backend/test/saved-view-mutation.mjs | paths | refactor references
packages/backend/test/saved-view-query-mutation.mjs | paths | refactor references
packages/backend/test/saved-view-query.mjs | paths | refactor references
packages/backend/test/sdk-http-mutation.mjs | paths | refactor references
packages/backend/test/sdk-http.mjs | identifiers, paths | refactor references
packages/backend/test/selfhost-reset.mjs | identifiers, paths | refactor references
packages/backend/test/single-binding-browser.mjs | identifiers, paths | refactor references
packages/backend/test/single-binding-filters-mutation.mjs | paths | refactor references
packages/backend/test/single-binding-filters.mjs | identifiers, paths | refactor references
packages/backend/test/site-configuration-mutation.mjs | paths | refactor references
packages/backend/test/site-configuration.mjs | identifiers, paths | refactor references
packages/backend/test/site-page-reference-mutation.mjs | paths | refactor references
packages/backend/test/site-page-reference.mjs | identifiers, paths | refactor references
packages/backend/test/site-publication-chunk-integration-mutation.mjs | paths | refactor references
packages/backend/test/site-publication-chunk-integration.mjs | identifiers, paths | refactor references
packages/backend/test/site-publication-chunks-mutation.mjs | paths | refactor references
packages/backend/test/site-publication-chunks.mjs | paths | refactor references
packages/backend/test/site-publication-controls-mutation.mjs | paths | refactor references
packages/backend/test/site-publication-controls.mjs | identifiers, paths | refactor references
packages/backend/test/site-publication-manifest-mutation.mjs | paths | refactor references
packages/backend/test/site-publication-manifest.mjs | paths | refactor references
packages/backend/test/site-publication-mutation.mjs | paths | refactor references
packages/backend/test/site-publication-seo-mutation.mjs | paths | refactor references
packages/backend/test/site-publication-seo.mjs | paths | refactor references
packages/backend/test/site-publication.mjs | identifiers, paths | refactor references
packages/backend/test/source-contract-compatibility.mjs | paths | refactor references
packages/backend/test/source-contract.mjs | paths | refactor references
packages/backend/test/storage-http-transport.mjs | paths | refactor references
packages/backend/test/supabase-bootstrap.mjs | paths | refactor references
packages/backend/test/supabase-management-renewal.mjs | identifiers, paths | refactor references
packages/backend/test/system-display.mjs | branding, identifiers, paths | refactor references
packages/backend/test/system-queue.mjs | identifiers, paths | refactor references
packages/backend/test/system-services.mjs | identifiers, paths | refactor references
packages/backend/test/template-artifact-mutation.mjs | paths | refactor references
packages/backend/test/template-artifact.mjs | identifiers, paths | refactor references
packages/backend/test/template-install-mutation.mjs | paths | refactor references
packages/backend/test/template-install.mjs | identifiers, paths | refactor references
packages/backend/test/template-namespace-diagnostic.mjs | paths | refactor references
packages/backend/test/template-policy-mutation.mjs | paths | refactor references
packages/backend/test/template-policy.mjs | paths | refactor references
packages/backend/test/template-preflight-mutation.mjs | paths | refactor references
packages/backend/test/template-preflight.mjs | identifiers, paths | refactor references
packages/backend/test/tenant-host.mjs | branding, convention | refactor references
packages/backend/test/transactional-mail.mjs | paths | refactor references
packages/backend/test/translation-allowance-fixture.mjs | paths | refactor references
packages/backend/test/translation-allowance-lifecycle-mutation.mjs | paths | refactor references
packages/backend/test/translation-allowance-lifecycle.mjs | paths | refactor references
packages/backend/test/translation-allowance-mutation.mjs | paths | refactor references
packages/backend/test/translation-allowance.mjs | paths | refactor references
packages/backend/test/translation-batches-mutation.mjs | paths | refactor references
packages/backend/test/translation-batches.mjs | identifiers, paths | refactor references
packages/backend/test/translation-coverage.mjs | identifiers, paths | refactor references
packages/backend/test/translation-generation-live.mjs | paths | refactor references
packages/backend/test/translation-generation-mutation.mjs | paths | refactor references
packages/backend/test/translation-generation.mjs | identifiers, paths | refactor references
packages/backend/test/translation-glossary-mutation.mjs | paths | refactor references
packages/backend/test/translation-glossary.mjs | identifiers, paths | refactor references
packages/backend/test/translation-history-mutation.mjs | paths | refactor references
packages/backend/test/translation-history.mjs | identifiers, paths | refactor references
packages/backend/test/translation-homepage-directory.mjs | identifiers, paths | refactor references
packages/backend/test/translation-homepage-explore.mjs | identifiers, paths | refactor references
packages/backend/test/translation-homepage-mutation.mjs | paths | refactor references
packages/backend/test/translation-homepage-records.mjs | identifiers, paths | refactor references
packages/backend/test/translation-homepage-versions.mjs | identifiers, paths | refactor references
packages/backend/test/translation-homepage.mjs | identifiers, paths | refactor references
packages/backend/test/translation-live-list-mutation.mjs | paths | refactor references
packages/backend/test/translation-live-list.mjs | identifiers, paths | refactor references
packages/backend/test/translation-locale-d1-prefix-mutation.mjs | paths | refactor references
packages/backend/test/translation-locale-d1-prefix.mjs | paths | refactor references
packages/backend/test/translation-memory-mutation.mjs | paths | refactor references
packages/backend/test/translation-memory.mjs | identifiers, paths | refactor references
packages/backend/test/translation-models.mjs | identifiers, paths | refactor references
packages/backend/test/translation-navigation.mjs | paths | refactor references
packages/backend/test/translation-page-preview-mutation.mjs | paths | refactor references
packages/backend/test/translation-page-preview.mjs | identifiers, paths | refactor references
packages/backend/test/translation-page-publication.mjs | identifiers, paths | refactor references
packages/backend/test/translation-publication-scale-mutation.mjs | paths | refactor references
packages/backend/test/translation-publication-scale.mjs | identifiers, paths | refactor references
packages/backend/test/translation-record-keys.mjs | identifiers, paths | refactor references
packages/backend/test/translation-record-preview-mutation.mjs | paths | refactor references
packages/backend/test/translation-record-preview.mjs | identifiers, paths | refactor references
packages/backend/test/translation-storage-live.mjs | identifiers, paths | refactor references
packages/backend/test/translation-storage-mutation.mjs | paths | refactor references
packages/backend/test/translation-storage.mjs | identifiers, paths | refactor references
packages/backend/test/translation-view-inputs-mutation.mjs | paths | refactor references
packages/backend/test/translation-view-inputs.mjs | identifiers, paths | refactor references
packages/backend/test/transport-denial-diagnostic.mjs | paths | refactor references
packages/backend/test/workflow-authoring-mutation.mjs | paths | refactor references
packages/backend/test/workflow-authoring.mjs | identifiers, paths | refactor references
packages/backend/test/workflow-http.mjs | paths | refactor references
packages/backend/test/workspace-agent-profiles.mjs | identifiers, paths | refactor references
packages/backend/test/workspace-device-weights.mjs | paths | refactor references
packages/backend/test/workspace-models.mjs | identifiers, paths | refactor references
packages/compiler/src/extractor/schema.ts | branding | refactor references
packages/compiler/src/manifest/migrate.ts | branding | refactor references
packages/console/README.md | branding | refactor references
packages/console/eslint.config.js | module | preserve behavior and review naming
packages/console/openapi-ts.config.ts | convention, paths | refactor references
packages/console/packages/datatable/src/hooks/useFilterOptions.ts | convention | preserve behavior and review naming
packages/console/packages/datatable/src/types.ts | convention | preserve behavior and review naming
packages/console/packages/form/src/hooks/useFormQuery.ts | convention | preserve behavior and review naming
packages/console/src/App.tsx | module | preserve behavior and review naming
packages/console/src/components/actions/editor/hooks/useDynamicOptions.ts | module | preserve behavior and review naming
packages/console/src/components/actions/editor/hooks/useTableColumns.ts | module | preserve behavior and review naming
packages/console/src/components/agent/WorkspaceAgentChat.tsx | convention | preserve behavior and review naming
packages/console/src/components/builder/data-binding/LiveSourceSelector.test.tsx | module | preserve behavior and review naming
packages/console/src/components/builder/data-binding/LiveSourceSelector.tsx | module | preserve behavior and review naming
packages/console/src/components/builder/form/FormPropertiesPanel.tsx | module | preserve behavior and review naming
packages/console/src/components/builder/form/InquiryFollowUpPreset.tsx | module | preserve behavior and review naming
packages/console/src/components/builder/templates/sections/featuresTemplate.ts | convention | preserve behavior and review naming
packages/console/src/components/builder/templates/sections/logoCloudTemplate.ts | convention | preserve behavior and review naming
packages/console/src/components/dashboard/DatabaseProviderSelector.tsx | module | preserve behavior and review naming
packages/console/src/components/dashboard/FileBrowser/api.ts | convention | preserve behavior and review naming
packages/console/src/components/dashboard/UserContactConfigPanel.tsx | module | preserve behavior and review naming
packages/console/src/components/dashboard/pages-workspace/PagesWorkspace.test.tsx | module | preserve behavior and review naming
packages/console/src/components/dashboard/pages-workspace/PagesWorkspace.tsx | module | preserve behavior and review naming
packages/console/src/components/dashboard/settings/hooks/usePrivacySettings.ts | module | preserve behavior and review naming
packages/console/src/components/dashboard/settings/hooks/useRedisSettings.ts | module | preserve behavior and review naming
packages/console/src/components/dashboard/settings/hooks/useSecuritySettings.ts | module | preserve behavior and review naming
packages/console/src/components/dashboard/settings/shared/AdminInviteForm.tsx | module | preserve behavior and review naming
packages/console/src/components/dashboard/settings/shared/EdgeProvidersSection.tsx | module | preserve behavior and review naming
packages/console/src/components/dashboard/settings/shared/HealthCheckPopover.tsx | convention | preserve behavior and review naming
packages/console/src/components/dashboard/settings/shared/PrivacySettingsForm.tsx | module | preserve behavior and review naming
packages/console/src/components/dashboard/settings/shared/ReconfigureEngineDialog.tsx | module | preserve behavior and review naming
packages/console/src/components/dashboard/settings/shared/edgeTestToast.tsx | convention | preserve behavior and review naming
packages/console/src/components/debug/BackendStatus.tsx | convention | preserve behavior and review naming
packages/console/src/components/debug/BackendSwitcher.tsx | convention | preserve behavior and review naming
packages/console/src/hooks/useVariables.test.ts | convention | preserve behavior and review naming
packages/console/src/hooks/useVariables.ts | convention | preserve behavior and review naming
packages/console/src/lib/__tests__/fkDetection.test.ts | module | preserve behavior and review naming
packages/console/src/lib/__tests__/resolveRelationships.test.ts | module | preserve behavior and review naming
packages/console/src/lib/auth/AUTHENTICATION_GUIDE.md | convention | preserve behavior and review naming
packages/console/src/lib/auth/CookieAuthClient.ts | convention | preserve behavior and review naming
packages/console/src/lib/edition.ts | convention | preserve behavior and review naming
packages/console/src/lib/fkDetection.ts | module | preserve behavior and review naming
packages/console/src/lib/portConfig.ts | convention | preserve behavior and review naming
packages/console/src/lib/resolveRelationships.ts | module | preserve behavior and review naming
packages/console/src/modules/dbsync/App.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/api/__tests__/client.test.ts | convention, module, sync | preserve behavior and review naming
packages/console/src/modules/dbsync/api/client.ts | convention, module, sync | preserve behavior and review naming
packages/console/src/modules/dbsync/api/datasources.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/api/index.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/api/settings.ts | convention, sync | preserve behavior and review naming
packages/console/src/modules/dbsync/api/sync.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/AccountMenu.test.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/AccountMenu.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/DataPreviewModal.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/DatasourceModal.test.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/DatasourceModal.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/DatasourceSchemaSelector.test.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/DatasourceSchemaSelector.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/ExpressionEditor.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/Layout.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/MyAccount.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/RecordEditor.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/RecordLocaleReview.test.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/RecordLocaleReview.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/RelationshipModal.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/SavedFilterEditor.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/SavedViewInspector.test.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/SavedViewInspector.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/dashboard/AutomationsContentPanel.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/dashboard/AutomationsStatsCards.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/dashboard/AutomationsTable.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/dashboard/DataSourcesContentPanel.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/dashboard/PagesContentPanel.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/dashboard/UsersContentPanel.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/dashboard/index.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/ApiDocs.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/ColumnsDropdown.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/DataPreviewContent.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/DataPreviewHeader.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/DataPreviewSidebar.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/DataPreviewTable.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/DataPreviewToolbar.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/LinkedViews.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/RelationshipsView.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/SearchBanners.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/TableSelectionView.test.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/TableSelectionView.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/data-preview/WebhookConfig.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/components/relationships-regression.test.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/hooks/data-preview/useDataPreviewData.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/hooks/data-preview/useDataPreviewFilters.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/hooks/useDataPreview.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/index.css | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/lib/connectionTestFeedback.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/lib/datasourceProviders.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/pages/Dashboard.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/pages/DataStudio.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/pages/Datasources.feedback.test.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/pages/Datasources.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/pages/SavedViews.test.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/pages/SavedViews.tsx | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/pages/Settings.tsx | module, sync | preserve behavior and review naming
packages/console/src/modules/dbsync/store/useLayoutStore.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/types/data-preview.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/types/index.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/types/relationship.ts | sync | preserve behavior and review naming
packages/console/src/modules/dbsync/vite-env.d.ts | sync | preserve behavior and review naming
packages/console/src/pages/auth/LoginPage.tsx | convention | preserve behavior and review naming
packages/console/src/services/database-api.ts | convention | preserve behavior and review naming
packages/console/src/services/pages-api.ts | convention | preserve behavior and review naming
packages/console/src/services/usersApi.ts | convention | preserve behavior and review naming
packages/console/src/services/variables-api.ts | convention | preserve behavior and review naming
packages/console/src/stores/actions/useActionsQuery.ts | convention | preserve behavior and review naming
packages/console/src/stores/auth.ts | convention | preserve behavior and review naming
packages/console/src/stores/dashboard.ts | convention | preserve behavior and review naming
packages/console/src/tests/fastapi-integration.test.ts | convention | preserve behavior and review naming
packages/console/src/tests/services.test.ts | convention | preserve behavior and review naming
packages/edge-core/src/engine.ts | branding, convention | refactor references
packages/edge-core/src/shell.ts | branding | refactor references
packages/edge-core/src/ssr/gatedPage.ts | convention | preserve behavior and review naming
packages/edge-core/src/ssr/lib/auth-seam.ts | branding | refactor references
packages/edge-infra/src/proxy/auth.ts | branding | refactor references
packages/edge-infra/src/storage/providers.ts | branding | refactor references
packages/edge-infra/src/vector/libsql-vector.ts | branding | refactor references
packages/hydrate/vite.config.ts | branding | refactor references
scripts/build-console.mjs | branding | refactor references
scripts/check-client-sync.mjs | paths | refactor references
scripts/console-pin.mjs | branding | refactor references
scripts/deployment-setup/profile-environment.mjs | paths | refactor references
scripts/deployment-setup/recovery.mjs | paths | refactor references
scripts/diagnostics/frontend-editor-load.mjs | paths | refactor references
scripts/embed-community-spec.mjs | branding, paths | refactor references
scripts/localization/accounting-http-evidence/host-import-graph.json | paths | refactor references
scripts/localization/ai-evidence/host-graph.json | paths | refactor references
scripts/localization/allowance-reconciliation-evidence/gates.json | paths | refactor references
scripts/localization/allowance-reconciliation-evidence/import-graph.json | paths | refactor references
scripts/localization/host-allowance-evidence/gates.json | paths | refactor references
scripts/localization/host-allowance-evidence/import-graph.json | paths | refactor references
scripts/localization/menu-live-inputs-evidence/import-graph.json | paths | refactor references
scripts/localization/openrouter-evidence/import-graph.json | paths | refactor references
scripts/localization/pickers-evidence/import-graph.json | paths | refactor references
scripts/localization/reviewed-batch-evidence/import-graph.json | paths | refactor references
scripts/localization/reviewed-batch-ui-evidence/import-graph.json | paths | refactor references
scripts/localization/saved-view-inputs-evidence/import-graph.json | paths | refactor references
scripts/localization/storage-evidence/host-graph.json | paths | refactor references
scripts/localization/verify-ai-host.mjs | paths | refactor references
scripts/localization/verify-http-graph.mjs | paths | refactor references
scripts/migration/directory-admin-preview.mjs | identifiers, paths | refactor references
scripts/test-binding-provider-mutation.mjs | paths | refactor references
scripts/test-deployment-bindings-mutation.mjs | paths | refactor references
scripts/test-deployment-recovery.mjs | paths | refactor references
scripts/test-deployment-storage-mutation.mjs | paths | refactor references
scripts/test-native-kv-mutation.mjs | paths | refactor references
scripts/test-postgres-http-state.mjs | paths | refactor references
scripts/test-template-install-d1.mjs | paths | refactor references
scripts/test-vercel-binding-changes-mutation.mjs | paths | refactor references
scripts/test-vercel-binding-changes.mjs | paths | refactor references
