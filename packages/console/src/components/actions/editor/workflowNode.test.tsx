import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { ReactFlowProvider, type NodeProps } from 'reactflow';
import { useActionsStore } from '@/stores/actions';
import { workflowNode } from './workflowNode';
import { PropertiesPane } from './PropertiesPane';
import { ActionNode } from '../nodes/ActionNode';

vi.mock('./hooks/useDynamicOptions', () => ({ useDynamicOptions: () => ({ options: [], loading: false }) }));
vi.mock('@/hooks/useEdgeInfrastructure', () => ({ useEdgeEngines: () => ({ data: [] }) }));
afterEach(() => {
    cleanup();
    useActionsStore.setState({ nodes: [], selectedNodeId: null });
});
it.each([
    ['inquiry_crm', 'Record CRM submission', 'database'],
    ['inquiry_confirmation', 'Send confirmation email', 'mail'],
])('opens a compact %s step and identifies the action behind a custom title', (type, label, icon) => {
    const node = workflowNode({ id: 'step', type, name: 'Custom title' }, 1);
    expect(node.data.inputs).toEqual([]);
    expect(node.data.outputs).toEqual([]);
    useActionsStore.setState({ nodes: [node], selectedNodeId: node.id });
    const view = render(<ReactFlowProvider>
        <ActionNode {...({ id: node.id, data: node.data } as NodeProps)} />
        <PropertiesPane />
    </ReactFlowProvider>);
    expect(view.getAllByText(label).length).toBeGreaterThan(0);
    expect(view.container.querySelector('.lucide-' + icon)).toBeTruthy();
    expect(view.getAllByText('Custom title').length).toBeGreaterThan(0);
});
it('preserves nested bindings and prioritizes explicit saved values', () => {
    const inputs = [{ name: 'dataSource', type: 'string', value: 'fixture' }];
    const step = { id: 'crm', type: 'inquiry_crm', data: { inputs } };
    expect(workflowNode(step, 1).data.inputs).toEqual(inputs);
    expect(workflowNode({ ...step, inputs: [] }, 1).data.inputs).toEqual([]);
    expect(workflowNode({id: 'start', type: 'form_submitted_trigger'}, 0).data.inputs).toEqual([]);
});
