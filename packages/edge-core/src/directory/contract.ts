/** Validation and source mapping only. Layout authors use the configuration entry point. */
import { z } from 'zod';
import type { DirectoryRole } from './configuration-schema.js';
import { parseDirectorySourceConfiguration } from './source-contract.js';

export * from './configuration-schema.js';
export {immutableDirectoryConfiguration} from './source-contract.js';
export { dateDetailFields, detailTextFields, detailFieldLabels, institutionDetailFields, numericDetailFields, programDetailFields } from './detail-fields.js';
export { editorialBodySchema, isValidatedEditorialBody, parseEditorialBody, projectEditorialBody } from './editorial.js';
export { editorialCoverUrlSchema, editorialEditSchema, editorialReadRequestSchema, editorialSaveRequestSchema, editorialDocumentSchema, editorialApprovalRequestSchema, editorialReviewChecksSchema, type EditorialDocument, type EditorialEdit } from './editorial.js';
export {sourceBindingsSchema,sourceBindings,directorySource,directorySources,directoryViewRole,publicationSource,sourceBindingsMatch,storedSourceConfigurationSchema,encodeSourceConfiguration,readSourceConfiguration,type SourceBindings} from './source-contract.js';

/** Completeness is distinct from validation: incomplete authoring drafts remain saveable. */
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
