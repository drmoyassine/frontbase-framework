import { runWorkspaceHarnessTurn, workspaceCompatibleModel, type WorkspaceHarnessMessage, type WorkspaceHarnessTool } from './workspace-turn.ts';

import type { LoopSettings } from './control-plane/types.ts';

export type DeviceAgentTool = WorkspaceHarnessTool;
export type BrowserAgentMessage = WorkspaceHarnessMessage;

export function runBrowserAgentTurn(options: {
    name: string;
    systemPrompt: string;
    messages: BrowserAgentMessage[];
    tools: DeviceAgentTool[];
    complete: typeof fetch;
    vision?: boolean;
    loop?: LoopSettings;
    signal: AbortSignal;
    onTool?: (name: string) => void;
}): Promise<Response> {
    const { complete, ...turn } = options;
    return runWorkspaceHarnessTurn({
        ...turn, execution: 'browser', model: workspaceCompatibleModel('Qwen3.5-0.8B', complete),
    });
}
