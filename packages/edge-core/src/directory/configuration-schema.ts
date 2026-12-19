import { z } from 'zod';
import {editorialCoverUrlSchema} from './editorial.js';
import { detailTextFields, type DetailTextField } from './detail-fields.js';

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
