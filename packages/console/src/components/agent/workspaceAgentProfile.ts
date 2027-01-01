import { isCloud } from '@/lib/edition';
import { projectChoice } from '@/lib/cloudProject';
import type { AgentRevisionState } from './AgentRevisionControls';
import { offlineBuilderActive } from '@/lib/offline-builder/mode';
import { hasWorkspaceOffline,openWorkspaceOffline } from '../../../../frontagent/src/offline/client';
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
    devicePages?: boolean;
    /** User, authentication session and current published revision. */
    routingTag?:string;
    viewScope?:string; // Online comparison only. No read authority.
    /** Per-turn flag. Never persisted with offline profiles. */
    allowLinkedMemory?:boolean;
    verifiedPageReads?:boolean;
    draftAccount?:{tenant:string;user:string};
    discovery?:boolean;
    /** In-memory only. Called after an approved built-in page edit succeeded. */
    onPageUpdated?: (id:string)=>void;
    /** Validated role and screen labels, computed for this turn only. */
    liveSuffix?: string;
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
    if(isCloud())allowDeviceFallback=false;
    const db: Awaited<ReturnType<typeof openWorkspaceOffline>> = allowDeviceFallback && hasWorkspaceOffline()?await openWorkspaceOffline().catch(()=>null):null;
    const stored=await db?.getLocal<WorkspaceAgentProfile>('workspace-profile');
    const result = offlineBuilderActive() && stored ? {value:stored,fromCache:true} : await resolvePublishedProfile(profileApi, {
        // Do not replace an offline profile with a reply from a different
        // signed-in workspace when cookies change during a refresh.
        validate: (value):value is WorkspaceAgentProfile=>isWorkspaceProfile(value) &&
            (!db || !value.viewScope || value.viewScope===db.scope), cached: () => allowDeviceFallback ? snapshot() ?? stored : undefined,
        store:value=>{
            store(value);
            if(db&&!value)void db.removeLocal('workspace-profile').catch(()=>{});
        }, signal,
    });
    if (!result.fromCache) {
        const {profile,defaultPrompt,tools,skills}=result.value;
        if(db)await db.putLocal('workspace-profile',{profile,defaultPrompt,tools,skills}).catch(()=>{});
        return { settings: result.value, localOnly: false };
    }

    // The fallback is only for on-device inference. Never reuse a saved grant
    // for operations that require current backend authorization.
    const { profile, defaultPrompt } = result.value;
    const onDevice=(name:string)=>name==='local_date'||(!!db && name==='pages_list');
    return {
        settings: { defaultPrompt, ...(db ? {devicePages:true}:{}), profile: profile && {
            ...profile, tools: profile.tools.filter(onDevice), skills: [],
        }, tools: result.value.tools.filter(tool => onDevice(tool.name) && tool.write===false), skills: [] },
        localOnly: true,
    };
}

export function useWorkspaceAgentProfile(enabled: boolean, catalogue = false) {
    const user = useAuthStore(s => s.user);
    const tenant = useAuthStore(s => s.tenant?.id);
    const queryKey = ['workspace-frontagent-profile', tenant ?? user?.tenant_id ?? user?.tenant_slug, user?.id,...(isCloud()?[projectChoice(),user?.role]:[])];
    return { queryKey, ...useQuery({
        queryKey: [...queryKey, catalogue], enabled: enabled && !!user?.id, retry: false, staleTime: 20_000,
        networkMode: catalogue ? 'online' : 'always',
        queryFn: async ({signal}) => {
            if (!isCloud() && !catalogue && offlineBuilderActive()) {
                const turn = await readWorkspaceTurnProfile(() => undefined, () => {}, true, signal);
                return turn.settings;
            }
            return modelRequest<WorkspaceAgentProfile>(profileApi + (catalogue ? '?catalogue=1' : ''), {signal});
        },
    }) };
}
