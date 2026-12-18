import { miniLMAssets } from '@frontbase/agent/browser-models';
import { parseRead } from '../../console/src/components/agent/system1Requests';
import { selectLfmTools } from '../../console/src/components/agent/system1Policy';
import { loadVisitorMiniLMAsset } from '../../console/src/components/agent/miniLMAssets';
import { clockTool, type AgentTool } from './tools';

type Status = (message: string) => void;

export async function prepareVisitorRouter(signal: AbortSignal, status: Status, localProfileId?: string) {
    for (const key of ['tokenizer', 'encoder'] as const) {
        status('Checking MiniLM ' + key + '…');
        await loadVisitorMiniLMAsset(key, signal, true, (phase, loaded) => {
            if (phase === 'download') status('Downloading MiniLM ' + key + ' ' + Math.floor(100 * loaded / miniLMAssets[key].bytes) + '%');
        }, localProfileId);
    }
}

// A tool name by itself (or in a note) never authorizes execution. Match
// only the complete current question against the shared read grammar.
export function exactVisitorClock(query:string, granted:AgentTool[]) {
    const names=granted.filter(tool=>tool.name===clockTool.name);
    return names.length===1 && names[0]===clockTool &&
        parseRead(query.replace(/^use local_date to /i,''))?.name==='local_date';
}

export async function selectVisitorTools(query: string, granted: AgentTool[], signal: AbortSignal, status: Status, localProfileId?: string) {
    signal.throwIfAborted();
    if (!granted.length || !query.trim()) return [];
    // A direct clock request can only offer our built-in implementation. Never
    // run a tool here or substitute a caller's function with the same name.
    if (exactVisitorClock(query,granted)) return [clockTool];
    status('Finding relevant tools on this device…');
    const catalog = granted.map(({ name, description }) => ({ name, description }));
    const advice = await import('../../console/src/components/agent/miniLM')
        .then(({ adviseWorkspaceTurn }) => adviseWorkspaceTurn(query, catalog, signal, 'visitor', status, undefined, localProfileId))
        .catch(() => undefined);
    signal.throwIfAborted();
    if (!advice) {
        status('MiniLM unavailable. Answering without tools.');
        return [];
    }
    return selectLfmTools(advice, granted);
}
