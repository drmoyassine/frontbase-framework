/** Existing authoring API, including templates, previews and migrations. */
import { directoryConfigurationSchema, type DirectoryConfiguration } from './configuration-schema.js';
import { siteBindingsSchema, validateSiteBinding } from './bindings.js';

export * from './contract.js';
export {liveViewBindingSchema,liveViewBindings} from './live-list.js';
export { projectRelativeSiteLinks } from './navigation.js';
export { siteMediaSchema, type SiteMedia, withHeroBanner, templateSettingsSchema, landingRootSchema, defaultTemplateSettings, readLandingSettings, projectTemplatePresentation, landingQueryParams, templateContrastIssues, templatePalette, templateColorHsl, bookingPaletteSchema, type BookingPalette, type TemplateSettings } from './template-settings.js';
export { createEducationLanding } from './landing.js';
export { siteBindingsSchema } from './bindings.js';
export { directoryQueryBindingSchema, directoryRecordBindingSchema, directoryLayoutQueries, directoryReadPlan, resolveDirectoryReads, compileDirectoryProjection, compilePublishedDirectoryProjection, restorePublishedDirectoryProjection, directoryListCollections, projectDirectoryRecords, type DirectoryQueryBinding, type PublishedDirectoryProjectionPlan } from './bindings.js';
export { directoryBrowsingSchema, directoryBrowsingStateSchema, projectDirectoryBrowsing, type DirectoryBrowsingState } from './browsing.js';
export {materializeElementSettings} from './template-settings.js';
export {templateRecordFields,bindingWithTemplateFields} from './live-list.js';
export { createVersionedExploreDraft, migrateExploreRepeater } from './standard-repeater.js';
export { standardPublicationQueries, publicationListSourceSchema } from './publication-list.js';

/** Display-only projection; caller keeps the original authoring layout for saving. */
export function projectSharedDirectoryPreview<T>(layout: T, configuration: DirectoryConfiguration): T {
    const config = directoryConfigurationSchema.parse(configuration);
    const values = { 'site.name': config.site.name, 'site.destination': config.site.destination ?? '',
        'contacts.email': config.contacts.email ? `mailto:${config.contacts.email}` : '',
        'contacts.whatsapp': config.contacts.whatsapp, 'routes.directory': config.routes.directory };
    const walk = (node: any): any => {
        if (!node || typeof node !== 'object') return node;
        const props = { ...node.props };
        if (props.siteBindings !== undefined) {
            const binding = siteBindingsSchema.parse(props.siteBindings);
            validateSiteBinding(node);
            if (binding.text) props.text = values[binding.text].replace(/\{(?=[{%])/g, '{\u200b');
            if (binding.href) props.href = values[binding.href];
            if (binding.hideWhenEmpty && !props.href) return { id: node.id, type: 'Container', props: {}, styles: { display: 'none' }, children: [] };
        }
        return { ...node, props, ...(Array.isArray(node.children) ? { children: node.children.map(walk) } : {}) };
    };
    const value = layout as { content?: unknown[] };
    return { ...value, content: Array.isArray(value.content) ? value.content.map(walk) : [] } as T;
}
