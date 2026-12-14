import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { miniLMAssets, type BrowserModel } from '@frontbase/agent/browser-models';
import { loadMiniLMAsset, readMiniLMCache } from './miniLMAssets';

const setupIntent = 'frontbase:prepare-model-after-setup';
const legacyIntent = 'frontbase:prepare-qwen-after-setup';
const description = {
    nano: 'Smallest download for quick text tasks.',
    mini: 'A larger text model for chat and tools.',
    vision: 'Use text, screenshots and images.',
    qwen: 'Use text, optional reasoning and images with wllama.',
};
function consumeSetupIntent(profile: BrowserModel) {
    try {
        const requested = sessionStorage.getItem(setupIntent) === profile.id;
        const legacy = profile.id === 'qwen' && sessionStorage.getItem(legacyIntent) === 'yes';
        if (requested) sessionStorage.removeItem(setupIntent);
        if (legacy) sessionStorage.removeItem(legacyIntent);
        return requested || legacy;
    } catch { return false; }
}
export function BrowserModelInstall({ profile, semantic }: { profile: BrowserModel; semantic: boolean }) {
    const [attempt,setAttempt] = useState(0);
    const [state,setState] = useState<'checking'|'available'|'downloading'|'ready'|'error'>('checking');
    const [detail,setDetail] = useState('');
    const [remaining,setRemaining] = useState(0);
    const [decoderReady,setDecoderReady] = useState(false);
    const controller = useRef<AbortController | null>(null);
    useEffect(() => {
        const operation = new AbortController();
        controller.current = operation;
        async function check() {
            const {ModelManager} = await import('../../../wllama/index.mjs');
            operation.signal.throwIfAborted();
            const manager = new ModelManager({allowOffline:true});
            const url = new URL(profile.path,location.origin).href;
            const projector = profile.projectorPath && new URL(profile.projectorPath,location.origin).href;
            // wllama can report a combined decoder and projector size after an image turn.
            const cached = (await manager.getModels()).some(model => model.url === url && (
                (!model.mmprojUrl && model.size === profile.bytes) ||
                (projector && model.mmprojUrl === projector && model.size === profile.bytes + profile.projectorBytes!)
            ));
            operation.signal.throwIfAborted();
            setDecoderReady(cached);
            const missing = [];
            if (semantic) {
                for (const asset of [miniLMAssets.tokenizer, miniLMAssets.encoder]) {
                    if (!await readMiniLMCache(asset, operation.signal)) missing.push(asset);
                }
            }
            operation.signal.throwIfAborted();
            const requested = consumeSetupIntent(profile);
            const extra = missing.reduce((size, asset) => size + asset.bytes, 0);
            setRemaining((cached ? 0 : profile.bytes) + extra);
            if (cached && !missing.length) { setState('ready'); return; }
            if (!requested && !attempt) { setState('available'); return; }
            setState('downloading');
            if (!cached) {
                setDetail('Downloading model…');
                const model = await manager.getModelOrDownload({url},{
                    connections:1,
                    signal:operation.signal,
                    progressCallback:({loaded,total}) => {
                        if (total && !operation.signal.aborted) setDetail('Downloading model ' + Math.floor(100*loaded/total)+'%');
                    },
                });
                operation.signal.throwIfAborted();
                if (model.size !== profile.bytes) throw new Error('The download was incomplete.');
                setDecoderReady(true);
                setRemaining(extra);
            }
            // Reuse the inference cache without loading either inference runtime.
            for (const asset of missing) {
                setDetail('Preparing MiniLM…');
                await loadMiniLMAsset(asset, operation.signal, true);
                operation.signal.throwIfAborted();
                setRemaining(size => size - asset.bytes);
            }
            setState('ready');
        }
        void check().catch(error => {
            if (operation.signal.aborted) return;
            setState('error'); setDetail(error instanceof Error ? error.message : 'Download failed.');
        });
        return () => operation.abort();
    },[attempt, profile, semantic]);
    return <div className="max-w-xl space-y-2 text-sm">
        <p className="text-muted-foreground">{description[profile.id]} {profile.projectorBytes &&
            <>The first image downloads an additional {Math.round(profile.projectorBytes / 1048576)} MiB.</>}</p>
        <div className="flex flex-wrap items-center gap-2">
            <p role="status">{state==='checking' ? 'Checking browser storage…' : state==='ready' ?
                (semantic ? 'Model and MiniLM ready in this browser.' : 'Model ready in this browser.') :
                state==='downloading' || state==='error' ? detail : Math.ceil(remaining / 1048576)+' MiB · Downloads on first use'}</p>
            {(state==='available' || state==='error') && <Button type="button" variant="outline" size="sm" onClick={()=>setAttempt(n=>n+1)}>{decoderReady && semantic ? 'Download MiniLM' : 'Download model'}</Button>}
            {state==='downloading' && <Button type="button" variant="outline" size="sm" onClick={()=>{controller.current?.abort();setState('available');}}>Cancel download</Button>}
        </div>
    </div>;
}
