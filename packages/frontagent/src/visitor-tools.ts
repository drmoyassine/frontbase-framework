import { miniLMAssets } from '@frontbase/agent/browser-models';
import { parseRead } from '../../console/src/components/agent/system1Requests';
import { selectLfmTools } from '../../console/src/components/agent/system1Policy';
import { loadVisitorMiniLMAsset } from '../../console/src/components/agent/miniLMAssets';
import { clockTool, type AgentTool } from './tools';

type Status = (message: string) => void;

export async function prepareVisitorRouter(signal: AbortSignal, status: Status) {
    for (const key of ['tokenizer', 'encoder'] as const) {
        status('Checking MiniLM ' + key + '…');
        await loadVisitorMiniLMAsset(key, signal, true, (phase, loaded) => {
            if (phase === 'download') status('Downloading MiniLM ' + key + ' ' + Math.floor(100 * loaded / miniLMAssets[key].bytes) + '%');
        });
    }
}

export async function selectVisitorTools(query: string, granted: AgentTool[], signal: AbortSignal, status: Status) {
    signal.throwIfAborted();
    if (!granted.length || !query.trim()) return [];
    // A direct clock request can only offer our built-in implementation. Never
    // run a tool here or substitute a caller's function with the same name.
    if (granted.includes(clockTool) && parseRead(query)?.name === 'local_date') return [clockTool];
    status('Finding relevant tools on this device…');
    const catalog = granted.map(({ name, description }) => ({ name, description }));
    const advice = await import('../../console/src/components/agent/miniLM')
        .then(({ adviseWorkspaceTurn }) => adviseWorkspaceTurn(query, catalog, signal, 'visitor', status))
        .catch(() => undefined);
    signal.throwIfAborted();
    if (!advice) {
        status('MiniLM unavailable. Answering without tools.');
        return [];
    }
    return selectLfmTools(advice, granted);
}
