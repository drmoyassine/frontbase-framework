export type Message = { role: 'user' | 'assistant' | 'system'; content: string; thinking?: boolean; images?: { name: string; dataUrl: string }[] };
export type AgentTool = { name: string; description: string; run(args: unknown, signal: AbortSignal): unknown };
export declare const clockTool: AgentTool;
export declare function createFrontagent(options?: {
    model?: 'nano' | 'mini' | 'vision' | 'qwen';
    engine?: 'wllama' | 'zig' | 'zig-fast-256'; context?: 4096 | 8192 | 32768; modelUrl?: string; projectorUrl?: string; tools?: AgentTool[];
}): {
    generate(messages: Message[], signal: AbortSignal, render: (text: string) => void, status?: (text: string) => void): Promise<void>;
    close(): Promise<void> | void;
};
