import {
    compileVisitor, isVisitorPolicy, definitionFromFrontbaseVisitor, definitionFromFrontbaseWorkspace, emptyDefinition, legacySettingsFromFrontbase,
    frontbaseVisitorFromDefinition, frontbaseWorkspaceFromDefinition, parseAgentDefinition,
    parseFrontbaseVisitorProfile, parseFrontbaseWorkspaceDraft,
    type AgentDefinition, type FrontbaseVisitorProfile, type FrontbaseWorkspaceDraft,
} from '@frontbase/agent/control-plane';
import type { KeyValueStore } from './store.js';
import { z } from 'zod';

type Snapshot = AgentDefinition | null;
type Revision = { revision: number; publishedAt: string | null; definition: Snapshot; restoredFrom?: number };
export type AgentHistory = { version: number; draft?: Snapshot; revisions: Revision[] };

export function initialHistory(definition: Snapshot, publishedAt: string | null = null): AgentHistory {
    return { version: 0, revisions: [{ revision: 1, definition, publishedAt }] };
}

export function activeDefinition(history: AgentHistory) {
    return history.revisions.at(-1)?.definition ?? null;
}

export function saveAgentDraft(history: AgentHistory, draft: Snapshot): AgentHistory {
    return { ...history, draft, version: history.version + 1 };
}

export function publishAgentRevision(history: AgentHistory, definition: Snapshot, date: string, restoredFrom?: number): AgentHistory {
    return {
        version: history.version + 1,
        ...(restoredFrom !== undefined && history.draft !== undefined && { draft: history.draft }),
        revisions: [...history.revisions, {
            revision: (history.revisions.at(-1)?.revision ?? 0) + 1,
            definition, publishedAt: date, ...(restoredFrom !== undefined && { restoredFrom }),
        }],
    };
}

export function editorState<T>(history: AgentHistory, project: (definition: AgentDefinition) => T) {
    const active = activeDefinition(history);
    return {
        version: history.version,
        activeRevision: history.revisions.at(-1)?.revision ?? null,
        active: active ? project(active) : null,
        hasDraft: history.draft !== undefined,
        draft: history.draft ? project(history.draft) : null,
        revisions: history.revisions.map(({ revision, definition, publishedAt, restoredFrom }) => ({
            revision, name: definition?.metadata.name ?? null, publishedAt, restoredFrom,
            persona: definition?.spec.identity.persona ?? null,
            visitorInstructions: definition?.spec.bindings.find(binding => binding.kind === "frontbase.visitor")?.config.instructions ?? null,
        })).reverse(),
    };
}

export const revisionCommand = z.discriminatedUnion("action", [
    z.object({ action: z.literal("publish"), version: z.number().int().nonnegative() }).strict(),
    z.object({ action: z.literal("rollback"), version: z.number().int().nonnegative(), revision: z.number().int().positive() }).strict(),
]);
export const draftCommand = z.object({ version: z.number().int().nonnegative(), profile: z.unknown() }).strict();

export function revisionSource(history: AgentHistory, command: z.infer<typeof revisionCommand>): Snapshot | undefined {
    return command.action === "publish" ? history.draft : history.revisions.find(row => row.revision === command.revision)?.definition;
}

export function workspaceDefinition(input: unknown, tenant: string) {
    const parsed = parseFrontbaseWorkspaceDraft(input);
    return parsed.ok ? checked(definitionFromFrontbaseWorkspace(parsed.value, { tenant })) : null;
}

export function visitorDefinition(input: unknown, tenant: string) {
    const parsed = parseFrontbaseVisitorProfile(input);
    return parsed.ok ? checked(definitionFromFrontbaseVisitor(parsed.value, { tenant })) : null;
}

function checked(definition: AgentDefinition) {
    const parsed = parseAgentDefinition(definition);
    return parsed.ok ? parsed.value : null;
}

export const workspaceEditorProfile = frontbaseWorkspaceFromDefinition;

export function workspaceProfile(definition: AgentDefinition) {
    const { promptSections: _layout, ...profile } = workspaceEditorProfile(definition);
    return profile;
}

export function visitorProfile(definition: AgentDefinition) {
    return frontbaseVisitorFromDefinition(definition);
}

export async function workspaceHistory(store: KeyValueStore, key: string, tenant: string) {
    const record = await store.readJson<AgentHistory>('agent-definition:' + key);
    if (record) return record;
    const legacy = await store.getJson<FrontbaseWorkspaceDraft | null>(key, null);
    return { value: initialHistory(legacy ? workspaceDefinition(legacy, tenant) : null), raw: null };
}

export const visitorDefinitionsKey = 'agent-definitions:visitors-v1';
type VisitorDefinitions = Record<string, AgentHistory>;
export async function visitorHistories(store: KeyValueStore, tenant: string) {
    const saved = await store.readJson<VisitorDefinitions>(visitorDefinitionsKey);
    if (saved) return saved;
    const profiles = await store.getJson<FrontbaseVisitorProfile[]>('agent_profiles', []);
    const entries: [string, AgentHistory][] = [];
    for (const profile of profiles) {
        if (!profile || typeof profile.id !== 'string' || !profile.id) continue;
        // Older profile APIs accepted unvalidated fields. Keep the original row
        // in legacy storage and recover the editable basics if its shape is invalid.
        const definition = visitorDefinition(profile, tenant) ?? visitorDefinition({
            id: profile.id,
            name: typeof profile.name === "string" && profile.name.trim() ? profile.name : "Visitor Agent",
            slug: typeof profile.slug === "string" ? profile.slug : undefined,
            system_prompt: typeof profile.system_prompt === "string" ? profile.system_prompt : undefined,
            visitor_instructions: typeof profile.visitor_instructions === "string" ? profile.visitor_instructions.slice(0, 2000) : "",
            visitor_runtime: profile.visitor_runtime === "docker" ? "docker" : "browser",
            visitor_clock: profile.visitor_clock === true,
        }, tenant);
        if (!definition) continue;
        entries.push([profile.id, initialHistory(definition, profile.created_at ?? null)]);
    }
    return { value: Object.fromEntries(entries) as VisitorDefinitions, raw: null };
}

export async function publishedVisitorProfiles(store: KeyValueStore, tenant: string) {
    const { value } = await visitorHistories(store, tenant);
    return Object.values(value).flatMap(history => {
        const definition = activeDefinition(history);
        return definition ? [visitorProfile(definition)] : [];
    });
}

export async function publicVisitorProfile(store: KeyValueStore, id: string, tenant: string) {
    const { value } = await visitorHistories(store, tenant);
    const history = Object.hasOwn(value, id) ? value[id] : undefined;
    const definition = history && activeDefinition(history);
    if (!definition) return null;
    const { bundle } = compileVisitor(definition, id);
    const policy = visitorProfile(definition).visitor_policy;
    if (policy !== undefined && !isVisitorPolicy(policy)) return null;
    return { name: bundle.name, instructions: bundle.instructions, runtime: bundle.runtime, clock: bundle.clock,
        ...(policy && { policy }),
        ...(bundle.views && { views: true as const }),
        ...(bundle.browserModel && { browserModel: bundle.browserModel }) };
}

export const legacyAgentSettingsKey = 'agent-definition:legacy-settings-v1';

export async function legacyAgentSettings<T>(store: KeyValueStore, fallback: T): Promise<T> {
    const migrated = await store.getJson<{ legacy: T } | null>(legacyAgentSettingsKey, null);
    return migrated ? migrated.legacy : store.getJson('agent_settings', fallback);
}

export function migrateLegacyAgentSettings(legacy: unknown, tenant: string) {
    const { generation, unsupported } = legacySettingsFromFrontbase(legacy);
    const definition = emptyDefinition({ slug: 'legacy-settings', name: 'Legacy Agent Settings', consumer: 'frontbase', tenant });
    definition.spec.model.generation = generation;
    return { legacy, definition: checked(definition), unsupported };
}
