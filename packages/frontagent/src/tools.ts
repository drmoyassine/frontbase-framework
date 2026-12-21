export type AgentTool = { write?: boolean; name: string; description: string; run: (args: unknown, signal: AbortSignal) => unknown };
export const clockTool: AgentTool = {
    write: false, name: 'local_date', description: 'Read the current date, time and timezone on this device.',
    run: () => ({ time: new Date().toString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
};
