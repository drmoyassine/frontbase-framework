import {parseDirectorySourceConfiguration} from './source-contract.js';
export {immutableDirectoryConfiguration} from './source-contract.js';
import { z } from 'zod';
import {editorialCoverUrlSchema} from './editorial.js';
import { detailTextFields, type DetailTextField } from './detail-fields.js';
export { dateDetailFields, detailTextFields, detailFieldLabels, institutionDetailFields, numericDetailFields, programDetailFields } from './detail-fields.js';
export {liveViewBindingSchema,liveViewBindings} from './live-list.js';
export { projectRelativeSiteLinks } from './navigation.js';
export { templateSettingsSchema, landingRootSchema, defaultTemplateSettings, readLandingSettings, projectTemplatePresentation, landingQueryParams, templateContrastIssues, templatePalette, templateColorHsl, bookingPaletteSchema, type BookingPalette, type TemplateSettings } from './template-settings.js';
export { createEducationLanding } from './landing.js';
import { siteBindingsSchema, validateSiteBinding } from './bindings.js';
export { siteBindingsSchema } from './bindings.js';
export { directoryQueryBindingSchema, directoryRecordBindingSchema, directoryLayoutQueries, compileDirectoryProjection, compilePublishedDirectoryProjection, restorePublishedDirectoryProjection, directoryListCollections, projectDirectoryRecords, type DirectoryQueryBinding, type PublishedDirectoryProjectionPlan } from './bindings.js';
export { editorialBodySchema, isValidatedEditorialBody, parseEditorialBody, projectEditorialBody } from './editorial.js';
export { directoryBrowsingSchema, directoryBrowsingStateSchema, projectDirectoryBrowsing, type DirectoryBrowsingState } from './browsing.js';

/** Data-only authoring contract. No credentials, SQL, executable templates or host adapters. */
const identifier = z.string().max(63).regex(/^(?:[A-Za-z_][A-Za-z0-9_]*)?$/);
const label = z.string().max(200).refine(v => !/[\x00-\x1f]/.test(v));
const localPath = z.string().max(400).refine(value => {
    if (!value) return true; // incomplete drafts can be saved
    try {
        const decoded = decodeURIComponent(value);
        return value.startsWith('/') && !value.startsWith('//') && !/[\\?#{}\s]/.test(value)
            && !decoded.startsWith('//') && !/[\\?#{}\x00-\x20]/.test(decoded) && !decoded.split('/').some(p => p === '.' || p === '..');
    } catch { return false; }
}, 'Use a local path without traversal or query parameters');
const origin = z.string().max(240).refine(value => {
    if (!value) return true;
    try {
        const u = new URL(value);
        return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash && u.pathname === '/';
    } catch { return false; }
}, 'Use an HTTPS site origin');

export const directoryRoles = ['institution', 'program', 'city', 'article', 'pathway'] as const;
export type DirectoryRole = typeof directoryRoles[number];
export const directoryFieldNames = ['id', 'title', 'originalPath', 'summary', 'body', 'cover', 'logo', 'gallery', 'cityId', 'institutionId'] as const;
export const directoryEditorialFields = ['contentRole', 'sourceOrigin', 'byline', 'publishedAt', 'coverAlt'] as const;
const fields = z.object(Object.fromEntries(directoryFieldNames.map(k => [k, identifier])) as Record<typeof directoryFieldNames[number], typeof identifier>)
    .extend({ coverAlt: identifier.default(''), contentRole: identifier.default(''), sourceOrigin: identifier.default(''), byline: identifier.default(''), publishedAt: identifier.default(''), website: identifier.optional() })
    .extend(Object.fromEntries(detailTextFields.map(key => [key, identifier.optional()])) as Record<DetailTextField, z.ZodOptional<typeof identifier>>).strict();
const assetReplacementUrl = z.string().max(2048).refine(value => {
    try { const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password; } catch { return false; }
});
const collection = z.object({
    table: identifier,
    fields,
    scope: z.object({ field: identifier, value: z.union([z.string().max(160), z.number().finite()]) }).strict(),
}).strict();

export const institutionSlugRouteSchema = z.object({
    field: identifier.min(1),
    pattern: z.string().max(160).regex(/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*\{slug\}\/$/, 'Use /{slug}/ or a path such as /institutions/{slug}/'),
}).strict();

export const programSlugRouteSchema = z.object({
    field: identifier.min(1),
    pattern: z.string().max(160).regex(/^\{institutionPath\}(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*\{slug\}\/$/, 'Use {institutionPath}{slug}/ or {institutionPath}programs/{slug}/'),
}).strict();

export const directoryConfigurationSchema = z.object({
    version: z.literal(1), template: z.literal('education-directory'),
    discovery:z.object({
        guideEnabled:z.boolean(),
        description:z.string().trim().max(500),
        socialImage:editorialCoverUrlSchema.optional(),
        crawlerRules:z.array(z.object({agent:z.string().regex(/^(?:\*|[a-zA-Z_-]{1,80})$/),action:z.enum(['Allow','Disallow']),
            path:z.string().min(1).max(300).regex(/^\/[^\s#\x00-\x1f]*$/)}).strict()).max(32).optional(),
        links:z.array(z.object({section:z.string().trim().min(1).max(80),label:z.string().trim().min(1).max(150),
            path:localPath.refine(value=>value.length>0 && !/^\/(?:[a-z]{2,3}\/)?(?:api|admin|frontbase-admin|frontbase-setup|static|health|preview|llms?\.txt|robots\.txt|sitemap[^/]*\.xml)(?:\/|$)/i.test(value))}).strict()).max(12),
    }).strict().optional(),
    site: z.object({ name: label, destination: label.optional(), origin, locale: z.string().max(35).regex(/^(?:[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*)?$/) }).strict(),
    datasourceId: z.string().max(128).regex(/^[A-Za-z0-9_-]*$/),
    collections: z.object({ institution: collection, program: collection, city: collection, article: collection, pathway: collection }).strict(),
    detailViews: z.object({
        institution: z.string().min(1).max(128).optional(),
        program: z.string().min(1).max(128).optional(),
        article: z.string().min(1).max(128).optional(),
    }).strict().optional(),
    directoryViewProjection: z.object({
        logoReplacements:z.array(z.object({from:assetReplacementUrl,to:assetReplacementUrl}).strict()).max(20).default([]),
    }).strict().optional(),
    browsing: z.object({ defaultCollection: z.enum(directoryRoles), pageSize: z.union([z.literal(12), z.literal(24), z.literal(48)]),
        search: z.boolean(), cityFilter: z.boolean(), degreeFilter: z.boolean(), intakeFilter: z.boolean(), sort: z.enum(['name', 'latest']) }).strict(),
    routes: z.object({ directory: localPath, blog: localPath, preserveOriginalPaths: z.literal(true), institutionSlug: institutionSlugRouteSchema.optional(), programSlug: programSlugRouteSchema.optional() }).strict(),
    contacts: z.object({ email: z.union([z.literal(''), z.string().max(254).regex(/^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/)]),
        whatsapp: z.string().max(40).regex(/^(?:https:\/\/wa\.me\/[0-9]+)?$/) }).strict(),
}).strict();

export type DirectoryConfiguration = z.infer<typeof directoryConfigurationSchema>;

/** Shared authoring only. No page/runtime activation or secrets in this record. */
export const siteConfigurationDraftSchema = z.object({
    schemaVersion: z.literal(1),
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    configuration: directoryConfigurationSchema,
}).strict();
export const siteConfigurationSaveSchema = z.object({
    schemaVersion: z.literal(1),
    expectedRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER - 1),
    configuration: directoryConfigurationSchema,
}).strict();
export type SiteConfigurationDraft = z.infer<typeof siteConfigurationDraftSchema>;

export const sitePageRoles = ['directory', 'institution', 'program', 'city', 'article-index', 'article', 'editorial'] as const;
export const sitePageReferenceSchema = z.object({ version: z.literal(1), role: z.enum(sitePageRoles) }).strict();
export type SitePageReference = z.infer<typeof sitePageReferenceSchema>;
export function hasSitePageReference(layout: unknown): boolean {
    try { const value = typeof layout === 'string' ? JSON.parse(layout) : layout;
        return value?.root?.siteConfiguration !== undefined || value?.root?.directoryLanding!==undefined;
    } catch { return false; }
}

/** Compare validated copies without relying on object-key insertion order. */
export function directoryCopiesMatch(a: unknown, b: unknown): boolean {
    const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
    const left = directoryConfigurationSchema.safeParse(a), right = directoryConfigurationSchema.safeParse(b);
    return left.success && right.success && canonical(left.data) === canonical(right.data);
}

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

export function emptyDirectoryConfiguration(): DirectoryConfiguration {
    const empty = () => ({ table: '', fields: Object.fromEntries([...directoryFieldNames, ...directoryEditorialFields].map(f => [f, ''])) as DirectoryConfiguration['collections']['institution']['fields'], scope: { field: '', value: '' } });
    return { version: 1, template: 'education-directory', site: { name: '', origin: '', locale: 'en' }, datasourceId: '',
        collections: { institution: empty(), program: empty(), city: empty(), article: empty(), pathway: empty() },
        browsing: { defaultCollection: 'institution', pageSize: 12, search: true, cityFilter: true, degreeFilter: true, intakeFilter: true, sort: 'name' },
        routes: { directory: '/explore/', blog: '/blog/', preserveOriginalPaths: true }, contacts: { email: '', whatsapp: '' } };
}

export function directoryConfigurationIssues(value: unknown): string[] {
    const parsed = directoryConfigurationSchema.safeParse(value);
    return parsed.success ? [] : parsed.error.issues.map(i => i.path.join('.') || 'configuration');
}

/** Completeness is distinct from validation: incomplete authoring drafts remain saveable. */
export {createVersionedExploreDraft,migrateExploreRepeater,standardPublicationQueries,publicationListSourceSchema} from './standard-repeater.js';
export {materializeElementSettings} from './template-settings.js';
export function directoryConfigurationReadiness(value: unknown): string[] {
    try {
        return directoryConfigurationGaps(parseDirectorySourceConfiguration(value));
    } catch (error) {
        if (!(error instanceof z.ZodError)) throw error;
        return error.issues.map(issue => issue.path.join('.') || 'configuration');
    }
}

/** The query compiler receives complete configuration and source mappings from one strict parse. */
export function requireDirectorySourceConfiguration(value: unknown) {
    const resolved = parseDirectorySourceConfiguration(value);
    if (directoryConfigurationGaps(resolved).length) throw Error('directory_configuration_incomplete');
    return resolved;
}

function directoryConfigurationGaps({configuration: c, sources}: ReturnType<typeof parseDirectorySourceConfiguration>): string[] {
    const missing: string[] = [];
    for (const key of ['name', 'origin'] as const) if (!c.site[key]) missing.push(`site.${key}`);
    if (!c.datasourceId) missing.push('datasourceId');
    if (!c.routes.directory) missing.push('routes.directory');
    for (const role of ['institution', 'program', 'city'] as const) {
        const r = sources[role];
        for (const key of ['id', 'title'] as const) if (!r.fieldMapping[key]) missing.push(`collections.${role}.fields.${key}`);
        if (role !== 'city' && !r.fieldMapping.originalPath) missing.push(`collections.${role}.fields.originalPath`);
        if (!r.tableName) missing.push(`collections.${role}.table`);
        if (!r.filter.column || r.filter.value === '') missing.push(`collections.${role}.scope`);
    }
    if (!sources.program.fieldMapping.institutionId) missing.push('collections.program.fields.institutionId');
    if (!sources.institution.fieldMapping.cityId) missing.push('collections.institution.fields.cityId');
    for (const role of ['article', 'pathway'] as const) if (sources[role].tableName) {
        const r = sources[role];
        if (!r.fieldMapping.id || !r.fieldMapping.title || !r.fieldMapping.originalPath || !r.filter.column || r.filter.value === '') missing.push(`collections.${role}`);
    }
    const article = sources.article;
    if (article.tableName && (!article.fieldMapping.contentRole || !article.fieldMapping.sourceOrigin || !article.fieldMapping.body)) missing.push('collections.article.editorial');
    return missing;
}
/** Actionable authoring diagnostics over the existing publication admission checks.
 * Keep compatibility keys stable: persisted captures and scope checks are unchanged. */
export interface DirectoryConfigurationDiagnostic {
    key: string;
    area: 'general' | 'data' | 'routes';
    message: string;
    collection?: DirectoryRole;
}
export function directoryConfigurationDiagnostics(value: unknown): DirectoryConfigurationDiagnostic[] {
    const roles: Record<string,string> = {institution:'Institutions',program:'Programs',city:'Cities',article:'Articles',pathway:'Pathways'};
    const labels: Record<string,string> = {id:'record ID',title:'title',originalPath:'original URL',institutionId:'institution relationship',cityId:'city relationship'};
    return directoryConfigurationReadiness(value).map(key => {
        if(key==='site.name')return {key,area:'general',message:'Site identity: enter the public site name.'};
        if(key==='site.origin')return {key,area:'general',message:'Site identity: enter the canonical site URL.'};
        if(key==='datasourceId')return {key,area:'data',message:'Shared template data: select a datasource.'};
        if(key.startsWith('routes.'))return {key,area:'routes',message:'Index URLs: configure the '+(key.endsWith('blog')?'blog':'directory')+' path.'};
        const [,role,part,field] = key.split('.');
        if(key.startsWith('collections.') && role && roles[role]) {
            const problem = part==='table'?'select the source table.' : part==='scope'?'select the publication filter field and value.'
                : part==='fields'?'select the '+(labels[field??'']??field)+' field.'
                : part==='editorial'?'select the content type, source site and body fields.'
                : 'complete the record identity, title, original URL and publication filter.';
            return {key,area:'data',collection:role as DirectoryRole,message:roles[role]+': '+problem};
        }
        return {key,area:'data',message:'Correct the saved setting: '+key+'.'};
    });
}
export { editorialCoverUrlSchema, editorialEditSchema, editorialReadRequestSchema, editorialSaveRequestSchema, editorialDocumentSchema, editorialApprovalRequestSchema, editorialReviewChecksSchema, type EditorialDocument, type EditorialEdit } from './editorial.js';

export {templateRecordFields,bindingWithTemplateFields} from './live-list.js';

export {sourceBindingsSchema,sourceBindings,directorySource,directorySources,directoryViewRole,publicationSource,sourceBindingsMatch,storedSourceConfigurationSchema,encodeSourceConfiguration,readSourceConfiguration,type SourceBindings} from './source-contract.js';
