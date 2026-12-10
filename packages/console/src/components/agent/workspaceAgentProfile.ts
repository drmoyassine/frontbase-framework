import type { AgentRevisionState } from './AgentRevisionControls';
import { useQuery } from '@tanstack/react-query';
import { resolvePublishedProfile } from '../../../../frontagent/src/published-profile';
import { useAuthStore } from '@/stores/auth';
import { modelApi, modelRequest } from './workspaceModels';

export const profileApi = modelApi + '/profile';
export const openWorkspaceAgentTest = 'frontbase:open-workspace-agent-test';
export type { FrontbaseWorkspaceDraft as WorkspaceAgentDraft } from '@frontbase/agent/control-plane';
import type { FrontbaseWorkspaceDraft as WorkspaceAgentDraft } from '@frontbase/agent/control-plane';
export type WorkspaceAgentProfile = {
    profile: WorkspaceAgentDraft | null;
    revisions?: AgentRevisionState<WorkspaceAgentDraft>;
    defaultPrompt: string;
    tools: { name: string; label: string; description: string; write: boolean }[];
    skills: { id: string; name: string; description: string }[];
};

export type WorkspaceTurnProfile = { settings: WorkspaceAgentProfile; localOnly: boolean };

function isWorkspaceProfile(input: unknown): input is WorkspaceAgentProfile {
    if (!input || typeof input !== 'object') return false;
    const data = input as Partial<WorkspaceAgentProfile>;
    const profile = data.profile;
    return typeof data.defaultPrompt === 'string' && Array.isArray(data.tools) &&
        Array.isArray(data.skills) && (profile === null ||
            (!!profile && typeof profile.name === 'string' && typeof profile.systemPrompt === 'string' &&
                Array.isArray(profile.tools) && Array.isArray(profile.skills)));
}

export async function readWorkspaceTurnProfile(
    snapshot: () => WorkspaceAgentProfile | undefined,
    store: (value: WorkspaceAgentProfile | undefined) => void,
    allowDeviceFallback: boolean,
    signal: AbortSignal,
): Promise<WorkspaceTurnProfile> {
    const result = await resolvePublishedProfile(profileApi, {
        validate: isWorkspaceProfile, cached: () => allowDeviceFallback ? snapshot() : undefined,
        store, signal,
    });
    if (!result.fromCache) return { settings: result.value, localOnly: false };

    // The fallback is only for on-device inference. Never reuse a saved grant
    // for operations that require current backend authorization.
    const { profile, defaultPrompt } = result.value;
    return {
        settings: { defaultPrompt, profile: profile && {
            ...profile, tools: profile.tools.filter(name => name === 'local_date'), skills: [],
        }, tools: result.value.tools.filter(tool => tool.name === 'local_date'), skills: [] },
        localOnly: true,
    };
}

export function useWorkspaceAgentProfile(enabled: boolean, catalogue = false) {
    const user = useAuthStore(s => s.user);
    const tenant = useAuthStore(s => s.tenant?.id);
    const queryKey = ['workspace-frontagent-profile', tenant ?? user?.tenant_id ?? user?.tenant_slug, user?.id];
    return { queryKey, ...useQuery({
        queryKey: [...queryKey, catalogue], enabled: enabled && !!user?.id, retry: false, staleTime: 20_000,
        queryFn: () => modelRequest<WorkspaceAgentProfile>(profileApi + (catalogue ? '?catalogue=1' : '')),
    }) };
}
