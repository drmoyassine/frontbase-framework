import { compileVisitor, parseAgentDefinition, visitorBindings, WORKSPACE_PROMPT_MAX } from '@frontbase/agent/control-plane';
import { z } from 'zod';
import { checkedExternalUrl, guardedExternalFetch, type CompatFetch } from './external-http.js';
import type { KeyValueStore } from './store.js';
import { publicAuthKey } from './providers/supabase.js';

const configuration = z.object({
    url: z.string().max(2048),
    supabaseAnonKey: z.string().max(2048).regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/).optional(),
    localTenant: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
    consumer: z.string().min(1).max(100),
    remoteTenant: z.string().min(1).max(100).nullable(),
    slug: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,99}$/),
    workspaceSubject: z.string().min(1).max(150).optional(),
    visitor: z.object({ profileId: z.string().uuid(), bindingKey: z.string().min(1).max(150) }).strict().optional(),
}).strict().refine(config => !!(config.workspaceSubject || config.visitor));

const projections = z.object({ workspace: z.string().nullable(), visitor: z.string().nullable() }).strict();
type Projections = z.infer<typeof projections>;
type Cipher = { encrypt(value: string): Promise<string>; decrypt(value: string): Promise<string>; isEncrypted(value: string): boolean };

export type AgentControlPlaneConfig = { source?: string; key?: string };
export type RemoteAgentPersonas = {
    workspace(tenant: string, subject: string, store: KeyValueStore): Promise<string | null>;
    visitor(tenant: string, id: string, store: KeyValueStore): Promise<string | null>;
};

async function readDefinition(response: Response): Promise<unknown> {
    if (!response.headers.get('content-type')?.includes('application/json') || !response.body) {
        await response.body?.cancel();
        throw Error('invalid_definition');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let json = '';
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 128 * 1024) throw Error('definition_too_large');
            json += decoder.decode(value, { stream: true });
        }
        return JSON.parse(json + decoder.decode())?.definition;
    } finally {
        await reader.cancel().catch(() => {});
    }
}

/** Import only the persona and one explicitly published public binding into the selected local profiles. */
export function createRemoteAgentPersonas(
    settings: AgentControlPlaneConfig | undefined, fetch: CompatFetch, cipher: Cipher, now: () => string,
): RemoteAgentPersonas | undefined {
    if (!settings?.source && !settings?.key) return;
    if (!settings.source || !/^[\x21-\x7e]{16,200}$/.test(settings.key ?? '')) throw Error('agent_control_plane_configuration_invalid');
    let config: z.infer<typeof configuration>;
    let url: URL;
    try {
        config = configuration.parse(JSON.parse(settings.source));
        if (config.supabaseAnonKey && !publicAuthKey(config.supabaseAnonKey)) throw Error();
        url = checkedExternalUrl(config.url);
        if (url.search || url.hash || !url.pathname.endsWith('/control/v1/agents/' + config.slug)) throw Error();
    } catch {
        throw Error('agent_control_plane_configuration_invalid');
    }
    const apiKey = settings.key!;
    const headers = new Headers({ Accept: 'application/json', 'x-api-key': apiKey });
    if (config.supabaseAnonKey) headers.set('Authorization', 'Bearer ' + config.supabaseAnonKey);
    const identity = JSON.stringify([url.href, config.localTenant, config.consumer, config.remoteTenant, config.slug, config.workspaceSubject, config.visitor, apiKey]);
    const cacheKey = crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity)).then(bytes =>
        'agent-control-plane:last-good:v1:' + Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join(''));
    let pending: Promise<Projections | null> | undefined;

    async function decode(value: string | null | undefined): Promise<Projections | null> {
        if (!value || !cipher.isEncrypted(value)) return null;
        try {
            const parsed = projections.safeParse(JSON.parse(await cipher.decrypt(value)));
            return parsed.success ? parsed.data : null;
        } catch {
            return null;
        }
    }

    async function refresh(store: KeyValueStore): Promise<Projections | null> {
        const key = await cacheKey;
        const previous = await store.readJson<string | null>(key);
        const lastGood = async () => decode(await store.getJson<string | null>(key, null));
        const forget = async () => {
            // A new marker rejects an earlier successful read that is still in flight.
            await store.setJson(key, 'revoked:' + crypto.randomUUID(), now());
            return null;
        };
        let response: Response;
        try {
            response = await guardedExternalFetch(fetch, url, {
                headers,
                signal: AbortSignal.timeout(4000),
            });
        } catch (error) {
            return error instanceof Error && error.message === 'provider_redirect_rejected' ? forget() : lastGood();
        }
        if (!response.ok) {
            await response.body?.cancel().catch(() => {});
            return response.status === 429 || response.status >= 500 ? lastGood() : forget();
        }
        let definitionInput: unknown;
        try {
            definitionInput = await readDefinition(response);
        } catch (error) {
            // A body can fail after the remote server sent its headers.
            if (error instanceof TypeError || (error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name))) return lastGood();
            return forget();
        }
        const parsed = parseAgentDefinition(definitionInput);
        if (!parsed.ok) return forget();
        const def = parsed.value;
        const { metadata } = def;
        if (!metadata.isActive || metadata.revision === null || metadata.slug !== config.slug
            || metadata.consumer !== config.consumer || metadata.tenant !== config.remoteTenant) return forget();
        const visitorKey = config.visitor?.bindingKey;
        const next = {
            workspace: config.workspaceSubject ? (def.spec.identity.persona.trim().slice(0, WORKSPACE_PROMPT_MAX) || null) : null,
            visitor: visitorKey && visitorBindings(def, visitorKey).some(binding => binding.enabled)
                ? compileVisitor(def, visitorKey).bundle.instructions
                : null,
        };
        const prior = await decode(previous?.value);
        if (prior && prior.workspace === next.workspace && prior.visitor === next.visitor) return next;
        const encrypted = await cipher.encrypt(JSON.stringify(next));
        if (!cipher.isEncrypted(encrypted)) return next;
        return await store.compareJson(key, previous?.raw ?? null, encrypted, now())
            ? next : decode(await store.getJson<string | null>(key, null));
    }

    function read(store: KeyValueStore) {
        pending ??= refresh(store).catch(() => null).finally(() => { pending = undefined; });
        return pending;
    }

    return {
        async workspace(tenant, subject, store) {
            if (tenant !== config.localTenant || subject !== config.workspaceSubject) return null;
            return (await read(store))?.workspace ?? null;
        },
        async visitor(tenant, id, store) {
            if (tenant !== config.localTenant || id !== config.visitor?.profileId) return null;
            return (await read(store))?.visitor ?? null;
        },
    };
}
