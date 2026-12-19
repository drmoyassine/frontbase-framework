import {z} from 'zod';
import type {DbRunner} from '@frontbase/edge-infra';
import {stableStringify} from '@frontbase/compiler/manifest';
import {directoryConfigurationSchema,immutableDirectoryConfiguration,liveViewBindings,projectSharedDirectoryPreview,projectTemplatePresentation,compilePublishedDirectoryProjection,type PublishedDirectoryProjectionPlan} from '@frontbase/edge-core/directory/configuration';
import {publicationTemplateSchema,publicationPathSchema} from '@frontbase/edge-core/directory/publication';
import {compilePublishedRenderPlan,type PageLayoutData,type PublishedRenderPlan,type PublicFormDraft} from '@frontbase/edge-core';
import {detailBindingColumnsSchema,validateDetailBindings,type DetailBindingColumns} from '@frontbase/edge-core';
import {compileDisplaySurfacePlan,type DisplaySurfacePlan} from '@frontbase/edge-core/localization';
import {publicationHash,publicationBytesHash} from './publication-hash.js';
import {compileTranslationIds,translationIdentityInputs,translationIdentityPlanSchema,type TranslationIdentityPlan} from './live-translation-identities.js';
import {TranslationStorageStore} from './translation-storage.js';
import {compilePublishedRoutes} from './published-route-bindings.js';

const hash=z.string().regex(/^[a-f0-9]{64}$/);
const locale=z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/);
const staticPage=publicationTemplateSchema.omit({role:true}).extend({originalPath:publicationPathSchema}).strict();
/** Layout and access configuration only. No record values, membership index or pinned translations. */
export const liveLayoutPublicationSchema=z.object({
    schemaVersion:z.literal(3),runtimeVersion:z.literal('live-layout-v1'),siteBindingsCompiled:z.literal(true).optional(),
    displayPlans:z.record(z.custom<DisplaySurfacePlan>()).optional(),
    configuration:directoryConfigurationSchema,
    institutionBindingColumns:detailBindingColumnsSchema.optional(),
    programBindingColumns:detailBindingColumnsSchema.optional(),
    templates:z.array(publicationTemplateSchema).max(7),
    staticPages:z.array(staticPage).max(1000),
    locales:z.array(locale).min(1).max(40),
    redirects:z.array(z.object({from:publicationPathSchema,to:publicationPathSchema}).strict()).max(5000).default([]),
}).strict().superRefine((value,ctx)=>{
    const fail=(message:string)=>ctx.addIssue({code:z.ZodIssueCode.custom,message});
    if(!value.templates.length&&!value.staticPages.length)fail('layout_publication_empty');
    if(new Set(value.templates.map(page=>page.role)).size!==value.templates.length)fail('duplicate_template_role');
    const paths=value.staticPages.map(page=>decodeURIComponent(page.originalPath).replace(/\/$/,'')||'/');
    if(new Set(paths).size!==paths.length)fail('route_collision');
    if(new Set(value.locales).size!==value.locales.length||!value.locales.includes(value.configuration.site.locale))fail('invalid_locales');
    const aliases=new Set<string>();
    for(const redirect of value.redirects){
        if(aliases.has(redirect.from)||paths.includes(redirect.from.replace(/\/$/,'')||'/')||redirect.from===redirect.to)fail('redirect_collision');
        aliases.add(redirect.from);
    }
    if(value.redirects.some(redirect=>aliases.has(redirect.to)))fail('redirect_chain');
    // The existing layout schema rejects hydrated rows/translation copies and validates bindings.
    // Keep this contract independent of the old record-capture validator and its catalog.
    for(const page of [...value.templates,...value.staticPages]){
        try{liveViewBindings(page.layout as unknown as PageLayoutData);}catch{fail('invalid_live_binding');}
        if(value.displayPlans&&stableStringify(value.displayPlans[page.pageId])!==stableStringify(compileDisplaySurfacePlan(page.layout as unknown as PageLayoutData)))fail('invalid_display_plan');
    }
    if(value.displayPlans&&Object.keys(value.displayPlans).length!==new Set([...value.templates,...value.staticPages].map(page=>page.pageId)).size)fail('invalid_display_plan');
});
export type LiveLayoutPublication=z.infer<typeof liveLayoutPublicationSchema>;
type Template = LiveLayoutPublication['templates'][number];
type StaticPage = LiveLayoutPublication['staticPages'][number];
type LayoutReference<T> = Omit<T, 'layout'> & { artifact: string };
type LayoutArtifact = { version: 1; layout: PageLayoutData; displayPlan: DisplaySurfacePlan; translationIds?:TranslationIdentityPlan; directoryPlan?:PublishedDirectoryProjectionPlan; renderPlan?:PublishedRenderPlan };
const renderInstructions = z.object({
    version:z.literal(1),
    nodes:z.array(z.tuple([z.string(),z.object({type:z.string(),classification:z.enum(['static','interactive','data','layout','landing','unknown']),styleInput:z.string(),responsiveCss:z.string(),visibilityCss:z.string()}).strict()])).max(20000),
    lists:z.array(z.tuple([z.string(),z.object({input:z.string(),columns:z.array(z.string()).optional()}).strict()])).max(20000),
    forms:z.array(z.tuple([z.string(),z.object({input:z.string(),form:z.custom<PublicFormDraft>(value=>!!value&&typeof value==='object'&&Array.isArray((value as PublicFormDraft).fields)),en:z.record(z.string()),ar:z.record(z.string())}).strict()])).max(20000).optional(),
    liquid:z.array(z.tuple([z.string(),z.object({engine:z.string(),tokens:z.array(z.tuple([z.number().int(),z.number().int().nonnegative(),z.number().int().nonnegative(),z.number().int().nonnegative(),z.number().int().nonnegative()]))}).strict()])).max(20000).optional(),
}).strict();
const routeInstructions=z.object({
    version:z.literal(1),staticPaths:z.array(z.tuple([publicationPathSchema,z.number().int().min(0).max(999)])).max(1000),
    templateRoles:z.array(z.tuple([z.string(),z.number().int().min(0).max(6)])).max(7),
    detailQueries:z.array(z.tuple([z.enum(['institution','program','article','editorial']),z.enum(['directory.institution.detail','directory.program.detail','directory.article.detail','directory.page.detail'])])).max(4),
    redirects:z.array(z.tuple([publicationPathSchema,publicationPathSchema])).max(5000),
}).strict();
const manifestSchema = z.object({
    format: z.literal('live-layout-index-v1'),
    routeBindings:routeInstructions.optional(),
    schemaVersion: z.literal(3), runtimeVersion: z.literal('live-layout-v1'), siteBindingsCompiled: z.literal(true),
    configuration: z.unknown().transform(immutableDirectoryConfiguration),
    institutionBindingColumns:detailBindingColumnsSchema.optional(),
    programBindingColumns:detailBindingColumnsSchema.optional(),
    templates: z.array(publicationTemplateSchema.omit({layout:true}).extend({artifact:hash})).max(7),
    staticPages: z.array(staticPage.omit({layout:true}).extend({artifact:hash})).max(1000),
    locales: z.array(locale).min(1).max(40),
    redirects: z.array(z.object({from:publicationPathSchema,to:publicationPathSchema}).strict()).max(5000),
}).strict();
export type LiveLayoutIndex = LiveLayoutPublication | z.infer<typeof manifestSchema>;
const artifactEnvelope = z.object({
    version: z.literal(1),
    layout: z.custom<PageLayoutData>(value => !!value && typeof value === 'object' && Array.isArray((value as PageLayoutData).content)),
    displayPlan: z.custom<DisplaySurfacePlan>(value => {
        const plan = value as DisplaySurfacePlan | null;
        return !!plan && plan.version === 1 && Array.isArray(plan.nodes) && Array.isArray(plan.programs) && Array.isArray(plan.interpolations);
    }),
    renderPlan:renderInstructions.optional(),
    translationIds:translationIdentityPlanSchema.optional(),
    directoryPlan:z.custom<PublishedDirectoryProjectionPlan>(value=>!!value&&typeof value==='object'&&(value as PublishedDirectoryProjectionPlan).version===1).optional(),
}).strict();
export type LoadLiveLayout = (reference: {pageId: string} & ({layout: unknown} | {artifact: string})) => Promise<LayoutArtifact>;
export type LiveLayoutPointer={hash:string;generation:number};
/** This hot boundary has only two JSON fields. Keep the exact strict schema
 * contract without initializing the general schema interpreter on every fresh
 * isolate. Authoring and persisted-pointer readers use the same decoder. */
function liveLayoutPointer(value:unknown):LiveLayoutPointer{
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('layout_pointer_invalid');
    const pointer=value as Record<string,unknown>,keys=Object.keys(pointer);
    if(keys.length!==2||!Object.hasOwn(pointer,'hash')||!Object.hasOwn(pointer,'generation')
        ||typeof pointer.hash!=='string'||!/^[a-f0-9]{64}$/.test(pointer.hash)
        ||!Number.isSafeInteger(pointer.generation)||Number(pointer.generation)<=0)throw Error('layout_pointer_invalid');
    return {hash:pointer.hash,generation:pointer.generation as number};
}
export const LIVE_LAYOUT_ACTIVE='live_layout:active:v1';
const versionKey=(value:string)=>'live_layout:version:v1:'+hash.parse(value);
const manifestKey = (id: string) => 'live_layout:index:v1:' + hash.parse(id);
const artifactKey = (id: string) => 'live_layout:artifact:v1:' + hash.parse(id);
// Writer-only receipts. Bump this namespace when compiler semantics or schemas
// change. Old readers see exactly the same index, artifacts and pointer.
const compilerRevision = 'live_layout:inputs:v1:';
const receiptKey = (id:string) => compilerRevision + hash.parse(id);
type ReuseCandidate = {artifact:string; proof:string};
const manifests = new WeakMap<DbRunner, Map<string, z.infer<typeof manifestSchema>>>();
const artifacts = new WeakMap<DbRunner, Map<string, LayoutArtifact>>();
function remember<T>(cache: WeakMap<DbRunner, Map<string, T>>, db: DbRunner, key: string, value: T, max: number): T {
    const entries = cache.get(db) ?? new Map<string, T>();
    if (entries.size >= max) entries.delete(entries.keys().next().value!);
    entries.set(key, freezeLayout(value));
    cache.set(db, entries);
    return value;
}
const bytesHash = (raw: string) => publicationBytesHash(new TextEncoder().encode(raw));
// Bind the ordered input hashes to the verified index, which includes every
// output digest. A changed page needs just one input hash, regardless of output.
const receiptChecksum = (id:string,proofs:unknown[]) => bytesHash(compilerRevision + id + JSON.stringify(proofs));
async function decodeVerified(raw: string, digest: string, max: number): Promise<unknown> {
    if (raw.length > max || await bytesHash(raw) !== digest) throw Error('layout_integrity_failed');
    return JSON.parse(raw);
}

// Only immutable authored structure is cached. Active pointers and record/translation
// values are always read afresh. Scope includes the runner and tenant, never just a hash.
const layouts=new WeakMap<DbRunner,Map<string,LiveLayoutPublication>>();
function freezeLayout<T>(value:T):T{
    if(value&&typeof value==='object'&&!Object.isFrozen(value)){
        for(const child of Object.values(value))freezeLayout(child);
        Object.freeze(value);
    }
    return value;
}

/** Tenant-scoped layout history; every request observes the current pointer. Never caches records. */
export class LiveLayoutPublicationStore{
    constructor(private db:DbRunner,private owner:string){if(!owner)throw Error('layout_owner_required');}
    private async raw(key:string){
        const rows=await this.db.query('SELECT value FROM settings WHERE tenant_slug = ? AND key = ?',[this.owner,key]);
        return rows.length?String(rows[0]!.value):null;
    }
    private async legacy(id:string):Promise<LiveLayoutPublication|null>{
        hash.parse(id);const cacheKey=JSON.stringify([this.owner,id]),cached=layouts.get(this.db)?.get(cacheKey);
        if(cached)return cached;
        const raw=await this.raw(versionKey(id));if(raw===null)return null;
        const parsed=liveLayoutPublicationSchema.parse(JSON.parse(raw));
        if(await publicationHash(parsed)!==id)throw Error('layout_integrity_failed');
        const cache=layouts.get(this.db)??new Map<string,LiveLayoutPublication>();
        if(cache.size>=8)cache.delete(cache.keys().next().value!);
        cache.set(cacheKey,freezeLayout(parsed));layouts.set(this.db,cache);
        return parsed;
    }
    async open(id: string): Promise<{layout: LiveLayoutIndex; loadLayout: LoadLiveLayout} | null> {
        const key = JSON.stringify([this.owner, id]);
        let manifest = manifests.get(this.db)?.get(key);
        if (!manifest) {
            const raw = await this.raw(manifestKey(id));
            if (raw !== null) {
                manifest = remember(manifests, this.db, key, manifestSchema.parse(await decodeVerified(raw, id, 8_000_000)), 8);
            }
        }
        if (!manifest) {
            const layout = await this.legacy(id);
            if (!layout) return null;
            return {layout, loadLayout: async page => {
                if (!('layout' in page)) throw Error('unknown_layout_page');
                return {version: 1, layout: page.layout as PageLayoutData, displayPlan: liveDisplayPlan(layout, page.pageId)};
            }};
        }
        return {layout: manifest, loadLayout: async page => {
            if (!('artifact' in page)) throw Error('unknown_layout_page');
            const key = JSON.stringify([this.owner, page.artifact]);
            const cached = artifacts.get(this.db)?.get(key);
            if (cached) return cached;
            const raw = await this.raw(artifactKey(page.artifact));
            if (raw === null) throw Error('published_layout_artifact_unavailable');
            // Full authored layout/plan validation takes place before this digest enters the index.
            const artifact = artifactEnvelope.parse(await decodeVerified(raw, page.artifact, 4_000_000));
            return remember(artifacts, this.db, key, artifact, 32);
        }};
    }
    async get(id: string): Promise<LiveLayoutPublication | null> {
        const release = await this.open(id);
        if (!release) return null;
        const layout = release.layout;
        if (!('format' in layout)) return layout;
        const displayPlans: Record<string, DisplaySurfacePlan> = {};
        const expand = async <T extends Template | StaticPage>(entry: T | LayoutReference<T>) => {
            if ('layout' in entry) return entry;
            const {artifact: _digest, ...page} = entry;
            const {layout, displayPlan} = await release.loadLayout(entry);
            displayPlans[entry.pageId] = displayPlan;
            return {...page, layout} as unknown as T;
        };
        const {format: _format, routeBindings:_routes, ...metadata} = layout;
        // Admin callers may inspect the complete release. Bound concurrent store reads.
        const templates: Template[] = [];
        const staticPages: StaticPage[] = [];
        for (const page of layout.templates) templates.push(await expand<Template>(page));
        for (const page of layout.staticPages) staticPages.push(await expand<StaticPage>(page));
        return freezeLayout({...metadata, templates, staticPages, displayPlans});
    }
    private async save(key: string, raw: string, now: string) {
        await this.db.exec('INSERT INTO settings(tenant_slug,key,value,updated_at) VALUES(?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[this.owner,key,raw,now]);
        if (await this.raw(key) !== raw) throw Error('layout_write_failed');
    }
    // Only the tenant's active release may supply candidates. A receipt alone
    // cannot select a digest. Old releases and missing hints use the full path.
    private async candidates() {
        const candidates = new Map<string, ReuseCandidate>();
        // The full writer can still repair an unavailable or older publication.
        // Partial requests have already checked the active base in the route.
        let manifest: z.infer<typeof manifestSchema>;
        let proofs: unknown;
        try {
            const raw = await this.raw(LIVE_LAYOUT_ACTIVE);
            if (raw === null) return candidates;
            const {hash:id} = liveLayoutPointer(JSON.parse(raw));
            const rows = await this.db.query('SELECT key,value FROM settings WHERE tenant_slug = ? AND key IN (?,?)',
                [this.owner,receiptKey(id),manifestKey(id)]);
            const receipt = rows.find(row=>row.key===receiptKey(id))?.value;
            const index = rows.find(row=>row.key===manifestKey(id))?.value;
            if (typeof receipt !== 'string' || receipt.length > 70_000 || typeof index !== 'string') return candidates;
            const hint = JSON.parse(receipt);
            proofs = hint?.proofs;
            if (!Array.isArray(proofs) || hint.checksum !== await receiptChecksum(id,proofs)) return candidates;
            manifest = manifestSchema.parse(await decodeVerified(index,id,8_000_000));
        } catch {
            // No trusted reference can be used. Every new blob must pass save().
            return candidates;
        }
        const refs = [...manifest.templates,...manifest.staticPages];
        if (proofs.length !== refs.length) return candidates;
        refs.forEach(({pageId,artifact},i)=>{
            const proof = proofs[i];
            if (typeof proof === 'string' && proof.length === 64) candidates.set(pageId,{artifact,proof});
        });
        return candidates;
    }

    /** Route input is untrusted. Select columns only from the current view scope.
     * Parse the assembled pages once here, then validate the projected result below. */
    async prepareSelection(input:unknown,columns:DetailBindingColumns|undefined,now:string) {
        const layout=liveLayoutPublicationSchema.parse(input);
        if (layout.institutionBindingColumns || layout.programBindingColumns)
            throw Error('unexpected_binding_columns');
        const institution=new Set<string>(),program=new Set<string>();
        for(const page of [...layout.templates,...layout.staticPages])if(JSON.stringify(page.layout).includes('record.columns.')){
            const used=validateDetailBindings(page.layout as unknown as PageLayoutData,columns);
            for(const name of used.institution)institution.add(name);
            for(const name of used.program)program.add(name);
        }
        if(institution.size)layout.institutionBindingColumns=detailBindingColumnsSchema.parse([...institution].sort());
        if(program.size)layout.programBindingColumns=detailBindingColumnsSchema.parse([...program].sort());
        return this.prepareValidated(layout,now);
    }

    async prepare(input:LiveLayoutPublication,now:string){
        const parsed=liveLayoutPublicationSchema.parse(input);
        for(const page of [...parsed.templates,...parsed.staticPages]){
            if(JSON.stringify(page.layout).includes('record.columns.'))
                validateDetailBindings(page.layout as unknown as PageLayoutData,{institution:parsed.institutionBindingColumns,program:parsed.programBindingColumns});
        }
        return this.prepareValidated(parsed,now);
    }

    private async prepareValidated(parsed:LiveLayoutPublication,now:string) {
        const compile=<T extends {layout:unknown}>(page:T):T=>({...page,layout:projectSharedDirectoryPreview(page.layout as PageLayoutData,parsed.configuration)});
        const templates=parsed.templates.map(compile),staticPages=parsed.staticPages.map(compile);
        const displayPlans=Object.fromEntries([...templates,...staticPages].map(page=>[page.pageId,compileDisplaySurfacePlan(page.layout as unknown as PageLayoutData)]));
        const validated = liveLayoutPublicationSchema.parse({...parsed,siteBindingsCompiled:true,templates,staticPages,displayPlans});
        const projectId=validated.locales.some(code=>code!==validated.configuration.site.locale)
            ?await new TranslationStorageStore(this.db,this.owner).get().then(settings=>settings.projectId,error=>{
                // Invalid translation settings should not prevent publishing the source layout.
                if(error instanceof Error&&error.message==='translation_storage_unavailable')return null;
                throw error;
            }):null;
        const previous = await this.candidates();
        const proofs: (string|null)[] = [];
        const scope = await publicationHash({
            owner:this.owner,projectId,locales:validated.locales,configuration:validated.configuration,
            institution:validated.institutionBindingColumns,program:validated.programBindingColumns,
            schema:validated.schemaVersion,runtime:validated.runtimeVersion,
        });
        const indexPage = async <T extends Template | StaticPage>(page: T) => {
            const {layout, ...metadata} = page;
            const displayPlan=displayPlans[page.pageId]!;
            const canonical = stableStringify(layout);
            let presentation:PageLayoutData|undefined;
            let inputs:ReturnType<typeof translationIdentityInputs>;
            if (projectId) {
                try {
                    presentation = projectTemplatePresentation(layout as unknown as PageLayoutData,validated.configuration);
                    inputs = translationIdentityInputs(presentation,displayPlan,page.pageId);
                } catch(error) {
                    if (!(error instanceof z.ZodError)) throw error;
                }
            }

            // The canonical layout alone loses discovery order. Include the checked
            // display plan and ordered translation resources. Both JSON segments
            // are compact, with literal newlines escaped by the serializer.
            const proof = await bytesHash(scope + canonical + '\n' + JSON.stringify([metadata,displayPlan,inputs]));
            const candidate = previous.get(page.pageId);
            if (candidate && candidate.proof === proof) {
                // Bypass the serving cache. A missing blob can be regenerated.
                // Corrupt bytes must never enter a new release.
                const stored = await this.raw(artifactKey(candidate.artifact));
                if (stored !== null) {
                    const prior = await decodeVerified(stored,candidate.artifact,4_000_000) as LayoutArtifact;
                    const ids = prior.translationIds;
                    if (prior.version === 1 && prior.renderPlan?.version === 1 && prior.directoryPlan?.version === 1
                        && JSON.stringify(prior.layout) === canonical
                        && (!projectId || (ids?.pageId === page.pageId && ids.scope.tenantId === this.owner && ids.scope.projectId === projectId))) {
                        proofs.push(candidate.proof);
                        return {...metadata,artifact:candidate.artifact};
                    }
                }
            }
            const directoryPlan=compilePublishedDirectoryProjection(layout as unknown as PageLayoutData);
            // Compile from the canonical bytes the loader will restore. CSS declaration order is significant.
            const renderPlan=compilePublishedRenderPlan(JSON.parse(canonical) as PageLayoutData);
            let translationIds:TranslationIdentityPlan|undefined;
            if(projectId && presentation && inputs){
                try{
                    translationIds=await compileTranslationIds(presentation,displayPlan,{tenantId:this.owner,projectId},page.pageId,inputs);
                }catch(error){
                    if(!(error instanceof z.ZodError))throw error;
                }
            }
            let raw = stableStringify({version: 1, layout, displayPlan, translationIds, directoryPlan, renderPlan});
            // Preserve the existing size allowance for layout/binding content.
            const complete = raw.length <= 4_000_000 && (!projectId || !!translationIds);
            if (raw.length > 4_000_000) raw = stableStringify({version: 1, layout, displayPlan, translationIds});
            if (translationIds && raw.length > 4_000_000) raw = stableStringify({version: 1, layout, displayPlan});
            if (raw.length > 4_000_000) throw Error('layout_artifact_size');
            const artifact = await bytesHash(raw);
            await this.save(artifactKey(artifact), raw, now);
            proofs.push(complete ? proof : null);
            return {...metadata, artifact};
        };
        const {displayPlans: _plans, ...metadata} = validated;
        const templateRefs = [], staticRefs = [];
        for (const page of validated.templates) templateRefs.push(await indexPage(page));
        for (const page of validated.staticPages) staticRefs.push(await indexPage(page));
        const pages={templates:templateRefs,staticPages:staticRefs};
        const manifest = manifestSchema.parse({...metadata,format:'live-layout-index-v1',...pages,
            routeBindings:compilePublishedRoutes({...pages,redirects:metadata.redirects})});
        const raw = stableStringify(manifest);
        if (raw.length > 8_000_000) throw Error('layout_manifest_size');
        const id = await bytesHash(raw);
        await this.save(manifestKey(id), raw, now);
        // Receipts are disposable hints. Never replace immutable publication data
        // or make activation depend on a successful hint write.
        try {
            await this.db.exec('INSERT INTO settings(tenant_slug,key,value,updated_at) VALUES(?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',
                [this.owner,receiptKey(id),JSON.stringify({proofs,checksum:await receiptChecksum(id,proofs)}),now]);
        } catch { /* A later prepare will compile from validated inputs. */ }
        return id;
    }
    async activeForServing() {
        const raw = await this.raw(LIVE_LAYOUT_ACTIVE);
        if (raw === null) return null;
        const pointer = liveLayoutPointer(JSON.parse(raw));
        const release = await this.open(pointer.hash);
        if (!release) throw Error('published_layout_unavailable');
        return {pointer, ...release};
    }
    /** Reuse the published page artifacts for a route-only configuration change. */
    async prepareRecordRoutes(baseHash:string,configuration:LiveLayoutIndex['configuration'],now:string){
        const base=await this.open(baseHash);
        if(!base)throw Error('layout_route_base_unavailable');
        if(!('format' in base.layout))return this.prepare({...base.layout,configuration},now);
        const raw=stableStringify(manifestSchema.parse({...base.layout,configuration,routeBindings:compilePublishedRoutes(base.layout)}));
        const id=await bytesHash(raw);
        await this.save(manifestKey(id),raw,now);
        return id;
    }
    async active(){
        const raw=await this.raw(LIVE_LAYOUT_ACTIVE);if(raw===null)return null;
        const pointer=liveLayoutPointer(JSON.parse(raw)),layout=await this.get(pointer.hash);
        if(!layout)throw Error('published_layout_unavailable');
        return {pointer,layout};
    }
    async publish(id:string,expected:LiveLayoutPointer|null,now:string){
        if(!await this.get(id))throw Error('published_layout_unavailable');
        const raw=await this.raw(LIVE_LAYOUT_ACTIVE),current=raw===null?null:liveLayoutPointer(JSON.parse(raw));
        if(stableStringify(current)!==stableStringify(expected))return null;
        const next=liveLayoutPointer({hash:id,generation:(current?.generation??0)+1});
        const changed=raw===null
            ?await this.db.exec('INSERT INTO settings(tenant_slug,key,value,updated_at) VALUES(?,?,?,?) ON CONFLICT(tenant_slug,key) DO NOTHING',[this.owner,LIVE_LAYOUT_ACTIVE,JSON.stringify(next),now])
            :await this.db.exec('UPDATE settings SET value = ?, updated_at = ? WHERE tenant_slug = ? AND key = ? AND value = ?',[JSON.stringify(next),now,this.owner,LIVE_LAYOUT_ACTIVE,raw]);
        if(changed!==0&&changed!==1)throw Error('layout_write_result_invalid');
        return changed===1?next:null;
    }
}

// Legacy immutable publications derive instructions once; stored hashes remain valid.
const derivedPlans=new WeakMap<LiveLayoutPublication,Map<string,DisplaySurfacePlan>>();
export function liveDisplayPlan(publication:LiveLayoutPublication,pageId:string):DisplaySurfacePlan{
    if(publication.displayPlans?.[pageId])return publication.displayPlans[pageId]!;
    let cache=derivedPlans.get(publication);
    if(!cache){cache=new Map();derivedPlans.set(publication,cache);}
    let plan=cache.get(pageId);
    if(!plan){
        const page=[...publication.templates,...publication.staticPages].find(page=>page.pageId===pageId);
        if(!page)throw Error('unknown_layout_page');
        plan=compileDisplaySurfacePlan(page.layout as unknown as PageLayoutData);cache.set(pageId,plan);
    }
    return plan;
}
