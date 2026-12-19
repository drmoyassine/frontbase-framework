import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AgentsDashboard } from './AgentsDashboard';

const state = vi.hoisted(() => ({ role: 'admin', cloud: false, request: vi.fn() }));
vi.mock('@/stores/auth', () => ({ useAuthStore: (select: Function) => select({ user: { id: 'owner', role: state.role } }) }));
vi.mock('@/lib/edition', () => ({ isCloud: () => state.cloud }));
vi.mock('@/components/agent/workspaceModels', () => ({ modelRequest: state.request }));
vi.mock('@/components/agent/FrontAgentSettings', () => ({
    FrontAgentSettings: ({ studio }: { studio: string }) => 'Workspace studio ' + studio,
}));
vi.mock('./settings/shared/EdgeAPIKeysForm', () => ({
    EdgeAPIKeysForm: ({ purpose }: { purpose: string }) => 'Key scope ' + purpose,
}));
vi.mock('./settings/shared/inspector/AgentProfilesPanel', () => ({
    AgentProfilesPanel: ({ engineId }: { engineId: string }) => 'Profiles ' + engineId,
}));

afterEach(() => { cleanup(); state.request.mockReset(); });
function dashboard(role: string, cloud: boolean, path = '/ai-agents') {
    Object.assign(state, { role, cloud });
    return render(<MemoryRouter initialEntries={[path]}><QueryClientProvider client={new QueryClient()}>
        <AgentsDashboard />
    </QueryClientProvider></MemoryRouter>);
}
it('reuses the Local Edge profile editor and keeps unrelated keys out', async () => {
    state.request.mockResolvedValue({});
    dashboard('owner', false);
    expect(screen.getByText('Workspace studio Prompt')).toBeTruthy();
    expect(state.request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Visitor agents'));
    expect(await screen.findByText('Profiles local-edge')).toBeTruthy();
    expect(state.request).toHaveBeenCalledWith('/api/edge-engines/local-edge/inspect/settings', expect.anything());
    fireEvent.click(screen.getByText('API keys'));
    expect(screen.getByText('Key scope frontagent')).toBeTruthy();
});
it('opens the model settings directly from the chat gear', () => {
    dashboard('admin', false, '/ai-agents?panel=settings');
    expect(screen.getByText('Workspace studio Settings')).toBeTruthy();
});
it.each([['viewer', false], ['owner', true]] as const)('rejects visitor deep links for %s (cloud %s)', (role, cloud) => {
    dashboard(role, cloud, '/ai-agents?view=visitors');
    expect(screen.queryByText('Visitor agents')).toBeNull();
    expect(screen.getByText('Workspace studio Prompt')).toBeTruthy();
    expect(state.request).not.toHaveBeenCalled();
});
