import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AgentsDashboard } from './AgentsDashboard';

const state = vi.hoisted(() => ({ role: 'admin', cloud: false, request: vi.fn() }));
vi.mock('@/stores/auth', () => ({ useAuthStore: (select: Function) => select({ user: { id: 'owner', role: state.role } }) }));
vi.mock('@/lib/edition', () => ({ isCloud: () => state.cloud }));
vi.mock('@/components/agent/workspaceModels', () => ({ modelRequest: state.request, useModelCatalog: () => ({ sources: [] }) }));
vi.mock('@/components/agent/FrontAgentSettings', () => ({
    FrontAgentSettings: ({ studio }: { studio: string }) => 'Workspace studio ' + studio,
}));
vi.mock('./settings/shared/EdgeAPIKeysForm', () => ({
    EdgeAPIKeysForm: ({ purpose }: { purpose: string }) => 'Key scope ' + purpose,
}));
vi.mock('@/components/agent/workspaceAgentProfile', () => ({ useWorkspaceAgentProfile: () => ({}) }));
vi.mock('@/modules/admin/components/McpServersManager', () => ({ McpServersManager: () => 'MCP' }));
vi.mock('@/modules/admin/components/SkillsManager', () => ({ SkillsManager: () => 'Skills' }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); state.request.mockReset(); });
function dashboard(role: string, cloud: boolean, path = '/ai-agents') {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    Object.assign(state, { role, cloud });
    return render(<MemoryRouter initialEntries={[path]}><QueryClientProvider client={new QueryClient()}>
        <AgentsDashboard />
    </QueryClientProvider></MemoryRouter>);
}

const endpoint = '/api/edge-engines/local-edge/agent-profiles';
it('shows the two defaults and opens the workspace and key settings', async () => {
    state.request.mockResolvedValue({ profiles: [] });
    dashboard('owner', false);
    expect(await screen.findByText('Front Agent')).toBeTruthy();
    expect(state.request).toHaveBeenCalledTimes(1);
    expect(state.request).toHaveBeenCalledWith(endpoint + '?editor=1', expect.objectContaining({ signal: expect.anything() }));
    fireEvent.click(screen.getByText('Workspace Agent'));
    expect(screen.getByText('Workspace studio Prompt')).toBeTruthy();
    fireEvent.click(screen.getByText('All agents'));
    fireEvent.click(screen.getByText('API keys'));
    expect(screen.getByText('Key scope frontagent')).toBeTruthy();
});
it('opens the model settings directly from the chat gear', () => {
    dashboard('admin', false, '/ai-agents?panel=settings');
    expect(screen.getByText('Workspace studio Settings')).toBeTruthy();
});
it.each([['viewer', false], ['owner', true]] as const)('rejects visitor deep links for %s (cloud %s)', (role, cloud) => {
    dashboard(role, cloud, '/ai-agents?view=visitors&profile=front');
    expect(screen.queryByText('Create agent')).toBeNull();
    expect(screen.getByText('Workspace Agent')).toBeTruthy();
    expect(state.request).not.toHaveBeenCalled();
});
it('opens a blank editor without attaching a global integration or creating a profile', async () => {
    state.request.mockResolvedValue({ profiles: [] });
    dashboard('owner', false);
    fireEvent.click(screen.getByText('Create agent'));
    expect(await screen.findByRole('button', { name: 'Save draft' })).toBeDisabled();
    expect(screen.getByLabelText('Profile Name')).toHaveValue('');
    fireEvent.click(screen.getByText('Capabilities'));
    expect(screen.getByText('Save a draft to connect tools and skills.')).toBeTruthy();
    expect(state.request.mock.calls.every(([, opt]) => !opt?.method)).toBe(true);
});
// Covers all seven tabs, the first-save remount and reopening the published card.
it('saves the starter as a private draft, publishes explicitly and reopens without duplicate cards', {timeout:15_000}, async () => {
    let profiles: any[] = [];
    const writes: string[] = [];
    state.request.mockImplementation(async (url, options) => {
        if (!options?.method) return { profiles, embedTenant: 'tenant' };
        writes.push(url);
        const body = JSON.parse(options.body);
        const draft = url.endsWith('?draft=1');
        const profile = draft ? { ...body, id: 'p1' } : profiles[0].revisionState.draft;
        const revisionState = { version: draft ? 1 : 2, hasDraft: draft, activeRevision: draft ? null : 1,
            active: draft ? null : profile, draft: draft ? profile : null, revisions: [] };
        profiles = [{ ...profile, revisionState }];
        return { profile, revisionState };
    });
    dashboard('admin', false);
    fireEvent.click(await screen.findByText('Front Agent'));
    const tabs = within(screen.getByRole('group',{name:'Editor tabs'}));
    expect(tabs.getAllByRole('button').map(el=>el.textContent)).toEqual(['Prompt','Capabilities','Knowledge','Memory','Loop','Channels','Settings']);
    fireEvent.click(tabs.getByText('Settings'));
    expect(screen.getByLabelText('URL Slug')).toHaveValue('front-agent');
    fireEvent.click(tabs.getByText('Prompt'));
    expect(screen.getByText('Publish draft')).toBeDisabled();
    expect(writes).toEqual([]);
    fireEvent.click(screen.getByRole('button',{name:'Manage capabilities'}));
    fireEvent.click(screen.getByRole('button',{name:'Tools'}));
    fireEvent.click(screen.getByLabelText('Integer calculator'));
    fireEvent.click(screen.getByRole('button',{name:/Public answer lookup/}));
    expect(tabs.getByText('Knowledge')).toHaveAttribute('aria-pressed','true');
    fireEvent.click(screen.getByText('Add answer'));
    expect(screen.getByText('Save draft')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('answer name 1'),{target:{value:'Hours'}});
    fireEvent.change(screen.getByLabelText('answer content 1'),{target:{value:'Weekdays'}});
    fireEvent.click(tabs.getByText('Memory'));
    expect(screen.getByLabelText('answer content 1')).not.toBeVisible();
    fireEvent.change(screen.getByLabelText('Previous exchanges'),{target:{value:'2'}});
    fireEvent.click(tabs.getByText('Capabilities'));
    fireEvent.click(screen.getByRole('button',{name:'Skills'}));
    fireEvent.click(screen.getByText('Add skill'));
    fireEvent.change(screen.getByLabelText('skill name 1'),{target:{value:'Explain'}});
    fireEvent.change(screen.getByLabelText('skill content 1'),{target:{value:'Include one example.'}});
    fireEvent.click(tabs.getByText('Loop'));
    fireEvent.change(screen.getByLabelText(/Profile window limit/),{target:{value:'4096'}});
    fireEvent.change(screen.getByLabelText(/Allocation mode/),{target:{value:'custom'}});
    fireEvent.click(screen.getByText('Prompt'));
    fireEvent.click(screen.getByText('Test'));
    expect(await screen.findByLabelText('Visitor test message')).toBeTruthy();
    fireEvent.click(screen.getByText('Test'));
    fireEvent.change(screen.getByLabelText('Section title'), { target: { value: 'Voice' } });
    fireEvent.click(screen.getByText('Save draft'));
    await waitFor(() => expect(screen.getByText('Publish draft')).toBeEnabled());
    expect(writes).toEqual([endpoint + '?draft=1']);
    expect(profiles[0].visitor_prompt_sections[0].title).toBe('Voice');
    expect(profiles[0].permissions).toEqual({});
    expect(profiles[0].visitor_policy).toMatchObject({context:{historyTurns:2,budget:4096,allocation:{mode:'custom'}},loop:{writePolicy:'deny',handoff:'off'},calculator:true,
        skills:[{name:'Explain',description:'Include one example.'}],answers:[{name:'Hours',description:'Weekdays'}]});
    // The first save replaces the starter with a persisted profile and remounts the editor.
    fireEvent.click(screen.getByRole('button',{name:'Channels'}));
    expect(screen.getByText('Visitor embed')).toBeVisible();
    expect(screen.queryByLabelText('Visitor agent embed')).toBeNull();
    fireEvent.click(screen.getByText('Publish draft'));
    expect(((await screen.findByLabelText('Visitor agent embed')) as HTMLTextAreaElement).value).toContain('profile=p1');
    expect(screen.getByRole('link',{name:'Open published visitor chat'}).getAttribute('href')).toContain('profile=p1');
    expect(writes[1]).toBe(endpoint + '/p1/revisions');
    fireEvent.click(screen.getByText('All agents'));
    expect(screen.getAllByText('Front Agent')).toHaveLength(1);
    fireEvent.click(screen.getByText('Front Agent'));
    expect(screen.getByLabelText('Section title')).toHaveValue('Voice');
});
it('preserves legacy instructions, prevents oversized saves and separates private prompts', async () => {
    const active = { id: 'existing', slug: 'help', name: 'Help', system_prompt: 'private',
        visitor_instructions: 'Public answer', permissions: {} };
    state.request.mockResolvedValue({ profiles: [{ ...active, revisionState: {
        version: 2, active, activeRevision: 1, draft: null, hasDraft: false, revisions: [],
    } }] });
    dashboard('admin', false);
    fireEvent.click(await screen.findByText('Help'));
    fireEvent.click(screen.getByText('Edit source'));
    const source = screen.getByLabelText('System prompt source');
    expect(source).toHaveValue('Public answer');
    fireEvent.change(source, { target: { value: 'x'.repeat(2001) } });
    expect(screen.getByText('Save draft')).toBeDisabled();
    fireEvent.click(screen.getByText('Settings'));
    expect(screen.getByLabelText('Edge system prompt')).toHaveValue('private');
    fireEvent.click(screen.getByText('Channels'));
    expect((screen.getByLabelText('Visitor agent embed') as HTMLTextAreaElement).value).not.toContain('private');
});
