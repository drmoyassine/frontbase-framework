export {googleDestination,buildAnalyticsHead} from './google-analytics.js';
/**
 * @frontbase/edge-core — the Chimera Engine (M1.1, in extraction).
 *
 * Current surface: the eSSR renderer ported from the production string
 * renderers, with all host couplings behind `configureEngine()`.
 * Parity gate: golden-corpus byte-identical rendering (Decision A-15 §5).
 */
export { renderPage } from './ssr/PageRenderer.js';
export {compilePublishedRenderPlan, publishedListBinding, type PublishedRenderPlan} from './ssr/publication-plan.js';
export type { PageLayoutData, PageComponent } from './ssr/PageRenderer.js';
export { applyLayoutDraftOperation, layoutDraftTiles, type LayoutDraftOperation } from './layout-draft.js';
export { inlineTemplateSchema, inlineTemplateScopes, inlineTemplatePatch, readInlineTemplate, listCounts, listCountAlias, inlineVariableAllowed,
    detailBindingColumn, detailBindingColumnSchema, detailBindingColumnsSchema, maxDetailBindingColumns, detailBindingRoles, validateDetailBindings,
    type DetailBindingRole, type DetailBindingColumns,
    type ListCount, type InlineTemplate } from './inline-template.js';
export { mountInlineComposer, type InlinePickerRequest } from './inline-composer.js';
export { moveInsertionIndex, moveLayoutNode } from './layout-move.js';
export type { TemplateContext, PageData, SystemContext } from './ssr/lib/context.js';
export { buildTemplateContext, parseCookies } from './ssr/lib/context.js';
export { configureEngine, engineConfig, type EngineConfig, type Principal } from './config.js';
export { enforceScope } from './engine.js';
export type { UserContext, IAuthProvider } from './ssr/lib/IAuthProvider.js';
export { createEngine, renderResolvedPageDocument, type EngineOptions, type Environment } from './engine.js';
export { directProvider, proxyProvider, type DataProvider } from './data.js';
export type { SiteManifest, PageEntry, RegisteredQuery, QueryContext } from './manifest.js';
export { renderOfflineInquiry } from './ssr/components/publicForm.js';
export { HYDRATE_VERSION } from './ssr/htmlDocument.js';
export { renderDocument, type ShellOptions } from './shell.js';
export { attachServiceWorker, offlineFallback } from './sw.js';
export { startBehaviors, type VarScope } from './behaviors.js';
export { offlineDraftFields, publicFormDraftSchema, createPublicFormDraft, createInquiryForm, createApplicationForm, createConsultationForm, readInquiryFields, formWorkflowFields, type PublicFormDraft, type FormChoiceOptions, type FormValues } from './forms/public-form.js';
export { appointmentSlots, appointmentScheduleSchema, isAppointmentZone, defaultAppointmentSchedule, type AppointmentSchedule, type AppointmentSlot } from './forms/appointment.js';
export * from './conditions.js';
