import { runWorkspaceHarnessTurn, workspaceCompatibleModel, type WorkspaceHarnessMessage, type WorkspaceHarnessTool } from './workspace-turn.ts';

import type { LoopSettings } from './control-plane/types.ts';

export type DeviceAgentTool = WorkspaceHarnessTool;
export type BrowserAgentMessage = WorkspaceHarnessMessage;

export function runBrowserAgentTurn(options: {
    knowledge?:import('./control-plane/knowledge-discovery.ts').KnowledgeDiscovery;
    memory?: import('./workspace-turn.ts').WorkspaceMemory;
    context?: import('./workspace-turn.ts').WorkspaceBudget;
    nativeBudget?: boolean;
    name: string;
    systemPrompt: string;
    extraction?: import('./control-plane/workspace-extraction.ts').FieldExtraction;
    messages: BrowserAgentMessage[];
    tools: DeviceAgentTool[];
    complete: typeof fetch;
    modelId?: string;
    vision?: boolean;
    loop?: LoopSettings;
    generation?: import('./control-plane/workspace-policy.ts').WorkspaceGeneration;
    signal: AbortSignal;
    onTool?: (name: string) => void;
}): Promise<Response> {
    const { complete, modelId = 'Qwen3.5-0.8B', ...turn } = options;
    return runWorkspaceHarnessTurn({
        ...turn, execution: 'browser', model: workspaceCompatibleModel(modelId, complete),
    });
}
