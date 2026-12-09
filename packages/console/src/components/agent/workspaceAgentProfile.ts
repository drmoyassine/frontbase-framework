import type { AgentRevisionState } from './AgentRevisionControls';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/auth';
import { modelApi, modelRequest } from './workspaceModels';

export const profileApi = modelApi + '/profile';
export const openWorkspaceAgentTest = 'frontbase:open-workspace-agent-test';
export type WorkspaceAgentDraft = { name: string; systemPrompt: string; tools: string[]; skills: string[] };
export type WorkspaceAgentProfile = {
    profile: WorkspaceAgentDraft | null;
    revisions?: AgentRevisionState<WorkspaceAgentDraft>;
    defaultPrompt: string;
    tools: { name: string; label: string; description: string; write: boolean }[];
    skills: { id: string; name: string; description: string }[];
};

export function useWorkspaceAgentProfile(enabled: boolean, catalogue = false) {
    const user = useAuthStore(s => s.user);
    const tenant = useAuthStore(s => s.tenant?.id);
    const queryKey = ['workspace-frontagent-profile', tenant ?? user?.tenant_id ?? user?.tenant_slug, user?.id];
    return { queryKey, ...useQuery({
        queryKey: [...queryKey, catalogue], enabled: enabled && !!user?.id, retry: false, staleTime: 20_000,
        queryFn: () => modelRequest<WorkspaceAgentProfile>(profileApi + (catalogue ? '?catalogue=1' : '')),
    }) };
}
