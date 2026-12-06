import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LightningDiscovery } from './LightningDiscovery';

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});
it('loads cloud accounts for the selected teamspace and clears the previous choice', async () => {
    const requests: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init: RequestInit) => {
            const { credentials } = JSON.parse(String(init.body));
            requests.push(credentials.project_id || 'teams');
            const ids = credentials.project_id ? [credentials.project_id + '-cloud'] : ['alpha', 'beta'];
            return Response.json({ success: true, resources: ids.map((id) => ({ id, name: id })) });
        }),
    );
    function Form() {
        const [selection, set] = useState(['', '']);
        return (
            <LightningDiscovery
                apiKey="fixture"
                disabled={false}
                project={selection[0]}
                cluster={selection[1]}
                select={(team, cloud) => set([team, cloud])}
            />
        );
    }
    render(<Form />);
    fireEvent.click(screen.getByRole('button', { name: 'Find teamspaces' }));
    const teams = await screen.findByLabelText('Teamspace');
    fireEvent.change(teams, { target: { value: 'alpha' } });
    await screen.findByRole('option', { name: 'alpha-cloud' });
    expect(screen.getByLabelText('Cloud account')).toHaveValue('alpha-cloud');
    fireEvent.change(teams, { target: { value: 'beta' } });
    expect(screen.queryByRole('option', { name: 'alpha-cloud' })).toBeNull();
    await screen.findByRole('option', { name: 'beta-cloud' });
    expect(screen.getByLabelText('Cloud account')).toHaveValue('beta-cloud');
    expect(requests).toEqual(['teams', 'alpha', 'beta']);
});
