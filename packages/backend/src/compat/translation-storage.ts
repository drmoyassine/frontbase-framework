import type { DbRunner } from '@frontbase/edge-infra';
import {supabasePostgrestClient} from '@frontbase/edge-infra/supabase-http';
import { translationPersistenceFromSupabase, translationAccountingFromSupabase } from '@frontbase/edge-infra/translation';
import { translationStorageConfigurationSchema, translationStorageSettingsSchema,
    localizationScopeSchema, type TranslationStorageConfiguration, type TranslationStorageSettings } from '@frontbase/edge-core/localization';
import type { SyncStore } from './sync-store.js';
import { mergeAccountConfig, type AccountConfigFor } from './providers/merge-account.js';
import { resolveDatasourceConfig } from './credential-resolver.js';
import { checkedExternalUrl, guardedExternalFetch, type CompatFetch } from './external-http.js';

const KEY = 'translation_storage:v1';
/** Project identity lives in host state, independently of the selected translation datasource. */
export class TranslationStorageStore {
    constructor(private runner: DbRunner, private tenant: string) {}
    private async read(): Promise<{ raw: string; settings: TranslationStorageSettings } | null> {
        const rows = await this.runner.query('SELECT value FROM settings WHERE tenant_slug = ? AND key = ?', [this.tenant, KEY]);
        if (!rows.length) return null;
        const raw = String(rows[0]!.value);
        try { return { raw, settings: translationStorageSettingsSchema.parse(JSON.parse(raw)) }; }
        catch { throw Error('translation_storage_unavailable'); }
    }
    async get(): Promise<TranslationStorageSettings> {
        return (await this.read())?.settings ?? { revision: 0, projectId: null, configuration: null };
    }
    async save(configuration: TranslationStorageConfiguration | null, expectedRevision: number, now: string): Promise<TranslationStorageSettings | null> {
        const prior = await this.read();
        if ((prior?.settings.revision ?? 0) !== expectedRevision) return null;
        const next = translationStorageSettingsSchema.parse({ revision: expectedRevision + 1, projectId: prior?.settings.projectId ?? crypto.randomUUID(), configuration });
        const raw = JSON.stringify(next);
        const changed = prior
            ? await this.runner.exec('UPDATE settings SET value = ?, updated_at = ? WHERE tenant_slug = ? AND key = ? AND value = ?', [raw, now, this.tenant, KEY, prior.raw])
            : await this.runner.exec('INSERT INTO settings (tenant_slug, key, value, updated_at) VALUES (?,?,?,?) ON CONFLICT(tenant_slug, key) DO NOTHING', [this.tenant, KEY, raw, now]);
        return changed === 1 ? next : null;
    }
}
export interface TranslationStorageHost {
    syncFor: (tenant: string) => Pick<SyncStore, 'getDatasource'>;
    accountConfigFor: AccountConfigFor;
    externalFetch: CompatFetch;
}
/** Resolve only a tenant-owned existing datasource/account. Secrets never enter settings/API results. */
export async function resolveTranslationStorage(host: TranslationStorageHost, tenant: string, selection: TranslationStorageConfiguration, projectId: string) {
    const { scope, options, destination } = await resolveOwnedTranslationConnection(host, tenant, selection, projectId);
    return { scope, persistence: translationPersistenceFromSupabase(options), destination,
        async titleMatches(collection:string,locale:string,sourceLocale:string,q:string,match:string) {
            const client=supabasePostgrestClient({...options,schema:'translations'});
            const needle=q.toLowerCase();
            const matches:(readonly [string,string])[]=[];
            // Follow only current heads, through the composite scope/locale foreign keys.
            const pattern=q.replace(/[\\%_*]/g, c=>c==='*'?'%':'\\'+c);
            const {data,error,count}=await client.from('heads')
                .select('unit_id,revisions!inner(revision,units!inner(source))',{count:'exact'})
                .eq('tenant_id',scope.tenantId).eq('project_id',scope.projectId).eq('locale',locale)
                .eq('revisions.units.source->unit->>sourceLocale',sourceLocale)
                .contains('revisions.units.source',{unit:{resource:{kind:'record',connectionId:'frontbase:publication',collection,propertyPath:['title']}}})
                .ilike('revisions.revision->>text',(match==='contains'?'%':'')+pattern+(match==='equals'?'':'%'))
                .order('unit_id').limit(1000);
            if(error||!data||data.length!==count)throw Error('translation_search_unavailable');
            for(const row of data as unknown as {revisions:{revision:any;units:{source:any}}}[]){
                const {revision,units:{source}}=row.revisions,resource=source.unit.resource;
                const key=resource.key, text=revision.text.toLowerCase();
                if(resource.propertyPath.length===1&&key.length===1&&key[0].column==='id'&&
                    source.fingerprint===revision.sourceFingerprint&&source.sourceVersion===revision.sourceVersion&&
                    source.contextFingerprint===revision.contextFingerprint&&
                    (match==='equals'?text===needle:match==='startsWith'?text.startsWith(needle):text.includes(needle)))
                    matches.push([String(key[0].value),source.unit.text]);
            }
            return matches;
        }};
}
/** Shared owned-credential/guard resolution for both protocol capabilities. Never serialized to a visitor. */
export async function resolveOwnedTranslationConnection(host: TranslationStorageHost, tenant: string, selection: TranslationStorageConfiguration, projectId: string) {
    const parsed = translationStorageConfigurationSchema.parse(selection);
    const datasource = await host.syncFor(tenant).getDatasource(parsed.datasourceId);
    if (!datasource || datasource.kind !== 'supabase') throw Error('translation_storage_unavailable');
    const accountId = String(datasource.config.provider_account_id ?? '');
    const account = accountId ? await host.accountConfigFor(tenant, accountId) : null;
    if (accountId && !account) throw Error('translation_storage_unavailable');
    const config = await mergeAccountConfig(async () => account, host.externalFetch, tenant, datasource.kind, datasource.config);
    // Do not promote an anonymous/public key into the translation host credential.
    if (!config.serviceKey && !config.service_role_key) throw Error('translation_storage_unavailable');
    const resolved = resolveDatasourceConfig(datasource.kind, config);
    const url = checkedExternalUrl(String(resolved.url ?? ''));
    if (url.search || url.hash) throw Error('translation_storage_unavailable');
    const options: Parameters<typeof translationPersistenceFromSupabase>[0] = {
        url: url.href.replace(/\/$/, ''), serviceKey: String(resolved.serviceKey),
        ...(resolved.jwt ? { jwt: String(resolved.jwt) } : {}),
        ...(parsed.endpoint === 'postgrest' ? { restUrl: url.href.replace(/\/$/, '') } : {}),
        fetchImpl: (input, init) => guardedExternalFetch(host.externalFetch, input, init),
    };
    return { scope: localizationScopeSchema.parse({ tenantId: tenant, projectId }), options,
        destination: { datasourceId: parsed.datasourceId, accountId: accountId || null, endpoint: parsed.endpoint, url: options.url } };
}
/** Server-only non-secret destination identity. Credential rotation is deliberately not an identity change. */
export async function configuredTranslationStorageIdentity(host: TranslationStorageHost, runner: DbRunner, tenant: string) {
    const settings = await new TranslationStorageStore(runner, tenant).get();
    if (!settings.configuration || !settings.projectId) throw Error('translation_storage_unconfigured');
    const { scope, destination } = await resolveOwnedTranslationConnection(host, tenant, settings.configuration, settings.projectId);
    return { scope, destination, configurationRevision: settings.revision };
}
/** Read-only protocol + scoped table-read check. No DDL, mutations or write-privilege claim. */
export async function checkTranslationStorage(host: TranslationStorageHost, tenant: string, selection: TranslationStorageConfiguration, projectId: string = crypto.randomUUID()): Promise<void> {
    const session = await resolveTranslationStorage(host, tenant, selection, projectId);
    await session.persistence.initialize();
    await session.persistence.read(session.scope, '0'.repeat(64));
}
/** Future workers resolve the saved selection afresh, so credential rotations are honored. */
export async function configuredTranslationStorage(host: TranslationStorageHost, runner: DbRunner, tenant: string) {
    const settings = await new TranslationStorageStore(runner, tenant).get();
    if (!settings.configuration || !settings.projectId) throw Error('translation_storage_unconfigured');
    return { ...await resolveTranslationStorage(host, tenant, settings.configuration, settings.projectId), configurationRevision: settings.revision };
}
/** Workers explicitly opt into accounting. Missing additive SQL fails closed; no upgrade or fallback. */
export async function configuredTranslationAccountingStorage(host: TranslationStorageHost, runner: DbRunner, tenant: string) {
    const settings = await new TranslationStorageStore(runner, tenant).get();
    if (!settings.configuration || !settings.projectId) throw Error('translation_storage_unconfigured');
    return { ...await resolveTranslationAccountingStorage(host, tenant, settings.configuration, settings.projectId), configurationRevision: settings.revision };
}
/** Administrative recovery resolves the original owned connection, never routes a new key to a saved URL. */
export async function resolveTranslationAccountingStorage(host: TranslationStorageHost, tenant: string, selection: TranslationStorageConfiguration, projectId: string) {
    const { scope, options, destination } = await resolveOwnedTranslationConnection(host, tenant, selection, projectId);
    const persistence = translationAccountingFromSupabase(options);
    await persistence.initialize();
    return { scope, persistence, destination };
}
