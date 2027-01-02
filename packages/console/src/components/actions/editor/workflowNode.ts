import type { WorkflowNode as SavedNode } from '@/stores/actions/useActionsQuery';
import type { WorkflowNode } from '@/stores/actions/useActionsStore';
import { getNodeSchema } from '@/lib/workflow/nodeSchemas';

// The executor accepts compact preset nodes and older canvas-shaped inputs.
// Populate editor collections without inserting schema defaults into a saved graph.
type StoredNode = Pick<SavedNode, 'id' | 'type'> & Partial<SavedNode> & {
    data?: Partial<WorkflowNode['data']>;
};
export function workflowNode(node: StoredNode, index: number): WorkflowNode {
    const inputs = node.inputs ?? node.data?.inputs;
    const outputs = node.outputs ?? node.data?.outputs;
    return {
        id: node.id,
        type: node.type === 'manual_trigger' ? 'trigger' : node.type,
        position: node.position ?? { x: 64 + index * 280, y: 100 },
        data: {
            label: node.name || node.data?.label || getNodeSchema(node.type)?.label || node.type,
            type: node.type,
            inputs: Array.isArray(inputs) ? inputs : [],
            outputs: Array.isArray(outputs) ? outputs : [],
        },
    };
}
