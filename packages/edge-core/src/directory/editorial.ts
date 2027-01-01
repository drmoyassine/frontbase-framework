import { z } from 'zod';
import type { PageComponent } from '../ssr/types.js';

const maxEditorialHref = 2048;
const maxRunText = 60000;
const maxRunsPerBlock = 500;
const maxBlocks = 1000;
const maxBodyLength = 200000;
const maxBodyRuns = 2000;
const kinds = ['paragraph', 'heading', 'list_item', 'quote'] as const;
const validRunText = (text: string) => !text.includes('\0');
function validEditorialLink(value: string): boolean {
    try {
        const decoded = decodeURIComponent(value), url = new URL(value);
        return !/[{}"'<>\\\x00-\x20]/.test(decoded) && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
    } catch { return false; }
}
const safeLink = z.string().max(maxEditorialHref).refine(validEditorialLink);
const run = z.object({ text: z.string().max(maxRunText).refine(validRunText), href: safeLink.optional() }).strict();
const block = z.object({ kind: z.enum(kinds), level: z.number().int().min(1).max(6).optional(), runs: z.array(run).min(1).max(maxRunsPerBlock) }).strict()
    .refine(b => b.kind === 'heading' ? b.level !== undefined : b.level === undefined);
export const editorialBodySchema = z.array(block).min(1).max(maxBlocks)
    .refine(v => JSON.stringify(v).length <= maxBodyLength && v.reduce((n,b) => n + b.runs.length, 0) <= maxBodyRuns);
const plain = (max: number) => z.string().max(max).refine(v => !v.includes('\0'));
/** Permanent public raster URL; signed/private URLs are not durable content. */
const publicMediaUrl = (extension: RegExp) => z.string().max(2048).refine(value => {
    try { const decoded = decodeURIComponent(value), url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
            && !/[{}"'<>\\\x00-\x20]/.test(decoded) && extension.test(url.pathname);
    } catch { return false; }
});
export const editorialCoverUrlSchema = publicMediaUrl(/\.(?:png|jpe?g|webp|gif|avif)$/i);
export const heroVideoUrlSchema = publicMediaUrl(/\.(?:mp4|webm)$/i);
export const editorialEditSchema = z.object({
    title: z.string().trim().min(1).max(500).refine(v => !v.includes('\0')), excerpt: plain(10000), body: editorialBodySchema,
    language: z.string().regex(/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/).nullable(),
    byline: plain(500).nullable(), coverUrl: editorialCoverUrlSchema.nullable(), coverAlt: plain(500), reviewState: z.enum(['draft', 'requested']), reviewNote: plain(4000),
}).strict().refine(v => v.reviewState !== 'requested' || (v.language !== null && v.reviewNote.trim().length > 0));
export const editorialReadRequestSchema = z.object({ expectedConfigurationRevision: z.number().int().positive(), id: z.string().uuid(), contentRole: z.enum(['article','page']).optional() }).strict();
export const editorialSaveRequestSchema = editorialReadRequestSchema.extend({ expectedDocumentRevision: z.number().int().positive().max(2147483646), content: editorialEditSchema }).strict();
export const editorialReviewChecksSchema = z.object({
    facts: z.literal(true), language: z.literal(true), media: z.literal(true),
    formatting: z.literal(true), urls: z.literal(true), ctas: z.literal(true),
}).strict();
export const editorialApprovalRequestSchema = editorialReadRequestSchema.extend({
    expectedDocumentRevision: z.number().int().positive(), checks: editorialReviewChecksSchema,
    note: z.string().trim().min(1).max(4000).refine(v => !v.includes('\0')),
}).strict();
const originalPath = z.string().min(1).max(400).refine(value => {
    try { const decoded=decodeURIComponent(value); return value.startsWith('/') && !decoded.startsWith('//') && !/[\\?#{}\x00-\x20]/.test(decoded) && !decoded.split('/').some(part=>part==='.' || part==='..'); }
    catch { return false; }
});
export const editorialDocumentSchema = z.object({ id: z.string().uuid(), revision: z.number().int().positive(), originalPath,
    contentRole: z.enum(['article','page']).optional(),
    title: z.string().min(1).max(500).refine(v => !v.includes('\0')), excerpt: plain(10000), body: editorialBodySchema, language: z.string().regex(/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/).nullable(), byline: plain(500).nullable(),
    publishedAt: z.string().nullable(), coverUrl: editorialCoverUrlSchema.nullable().default(null), coverAlt: plain(500).default(''), reviewState: z.enum(['draft', 'requested']), reviewNote: plain(4000),
}).strict();
export type EditorialDocument = z.infer<typeof editorialDocumentSchema>;
export type EditorialEdit = z.infer<typeof editorialEditSchema>;
type EditorialBody = z.infer<typeof editorialBodySchema>;
const validatedBodies = new WeakSet<EditorialBody>();
export function isValidatedEditorialBody(value: unknown): value is EditorialBody {
    return Array.isArray(value) && validatedBodies.has(value as EditorialBody);
}
export function parseEditorialBody(value: unknown): EditorialBody {
    if (isValidatedEditorialBody(value)) return value;
    const input: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    const body = parseStoredBody(input) ?? editorialBodySchema.parse(input);
    for (const block of body) {
        for (const run of block.runs) Object.freeze(run);
        Object.freeze(block.runs);
        Object.freeze(block);
    }
    Object.freeze(body);
    validatedBodies.add(body);
    return body;
}
/** Live rows contain JSON or decoded JSONB. Validate that plain shape in
 * one pass and preserve the canonical field order used by the authoring schema.
 * Unusual or invalid input goes through Zod for the existing parsing semantics. */
function parseStoredBody(input: unknown): EditorialBody | undefined {
    if (!Array.isArray(input) || input.length === 0 || input.length > maxBlocks) return;
    const body: EditorialBody = [];
    let totalRuns = 0;
    for (const item of input) {
        if (!item || typeof item !== 'object' || Object.getPrototypeOf(item) !== Object.prototype) return;
        const { kind, level, runs } = item;
        const heading = kind === 'heading';
        if (!Object.hasOwn(item, 'kind') || !Object.hasOwn(item, 'runs') || !kinds.includes(kind) || Object.keys(item).length !== (heading ? 3 : 2)
            || (heading ? !Object.hasOwn(item, 'level') || !Number.isInteger(level) || level < 1 || level > 6 : level !== undefined)
            || !Array.isArray(runs) || runs.length === 0 || runs.length > maxRunsPerBlock) return;
        totalRuns += runs.length;
        if (totalRuns > maxBodyRuns) return;
        const acceptedRuns: EditorialBody[number]['runs'] = [];
        for (const entry of runs) {
            if (!entry || typeof entry !== 'object' || Object.getPrototypeOf(entry) !== Object.prototype) return;
            const { text, href } = entry;
            if (!Object.hasOwn(entry, 'text') || typeof text !== 'string' || text.length > maxRunText || !validRunText(text)) return;
            if (href === undefined) {
                if (Object.keys(entry).length !== 1) return;
                acceptedRuns.push({ text });
            } else {
                if (!Object.hasOwn(entry, 'href') || Object.keys(entry).length !== 2 || typeof href !== 'string' || href.length > maxEditorialHref || !validEditorialLink(href)) return;
                acceptedRuns.push({ text, href });
            }
        }
        body.push(heading ? { kind, level, runs: acceptedRuns } : { kind, runs: acceptedRuns });
    }
    if (JSON.stringify(body).length <= maxBodyLength) return body;
}
const literal = (text: string) => text.replace(/\{(?=[{%])/g, '{\u200b');
/** Conversion data becomes existing safe primitives; no HTML/Liquid execution. */
export function projectEditorialBody(value: unknown, id: string): PageComponent[] {
    return parseEditorialBody(value).map((b,i) => b.kind === 'heading'
        ? { id: `${id}-block-${i}`, type: 'Heading', props: { text: literal(b.runs.map(r => r.text).join('')), level: String(Math.max(2,b.level!)) } }
        : { id: `${id}-block-${i}`, type: 'Container', props: { className: `editorial-${b.kind}` }, styles: { marginBottom: '20px' }, children: b.runs.map((r,j) => ({
            id: `${id}-block-${i}-run-${j}`, type: r.href ? 'Link' : 'Text', props: { text: literal(r.text), ...(r.href ? { href: r.href } : {}) }, styles: { display: 'inline', whiteSpace: 'pre-wrap' },
        })) });
}
