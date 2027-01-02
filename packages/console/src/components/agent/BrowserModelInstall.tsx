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
export function BrowserModelInstall({ profile, semantic, onStatus }: { profile: BrowserModel; semantic: boolean; onStatus?: (status: string) => void }) {
    const [attempt,setAttempt] = useState(0);
    const [online,setOnline] = useState(() => navigator.onLine !== false);
    const paused = useRef(false);
    const manual = useRef(false);
    const [state,setState] = useState<'checking'|'available'|'downloading'|'ready'|'error'>('checking');
    useEffect(() => {
        onStatus?.(state === 'ready' ? 'Ready on this device' : state === 'available' ? 'Download needed'
            : state === 'checking' ? 'Checking files…' : state === 'downloading' ? 'Downloading…' : 'Download failed');
    }, [state, onStatus]);
    const [detail,setDetail] = useState('');
    const [remaining,setRemaining] = useState(0);
    const [decoderReady,setDecoderReady] = useState(false);
    const controller = useRef<AbortController | null>(null);
    useEffect(() => {
        if (!online) {
            const reconnect = () => setOnline(true);
            window.addEventListener('online', reconnect);
            return () => window.removeEventListener('online', reconnect);
        }
    }, [online]);
    useEffect(() => {
        const operation = new AbortController();
        controller.current = operation;
        setState('checking');
        setDetail('');
        const retry = manual.current;
        manual.current = false;
        async function check() {
            const {ModelManager} = await import('../../../wllama/index.mjs');
            operation.signal.throwIfAborted();
            const manager = new ModelManager({allowOffline:true, ...await (await import('./modelStorage')).modelStorage()});
            const url = import.meta.env.VITE_DEPLOYMENT_MODE==='cloud'?profile.upstreamUrl:new URL(profile.path,location.origin).href;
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
            const extra = missing.reduce((size, asset) => size + asset.bytes, 0);
            setRemaining((cached ? 0 : profile.bytes) + extra);
            if (cached && !missing.length) { consumeSetupIntent(profile); setState('ready'); return; }
            if (navigator.onLine === false) {
                setOnline(false);
                setState('available');
                return;
            }
            const requested = consumeSetupIntent(profile);
            const repair = cached && semantic && !paused.current;
            if (!requested && !retry && !repair) { setState('available'); return; }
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
                const label = asset === miniLMAssets.tokenizer ? 'MiniLM tokenizer' : 'MiniLM encoder';
                setDetail('Checking ' + label + '…');
                try {
                    await loadMiniLMAsset(asset, operation.signal, true, (phase, loaded) => {
                        if (operation.signal.aborted) return;
                        if (phase === 'download') {
                            const mib = (bytes: number) => (bytes / 1048576).toFixed(1);
                            setDetail('Downloading ' + label + ' · ' + Math.floor(100 * loaded / asset.bytes)
                                + '% (' + mib(loaded) + ' / ' + mib(asset.bytes) + ' MiB)');
                        } else setDetail((phase === 'verify' ? 'Verifying ' : 'Saving ') + label + '…');
                    });
                } catch (error) {
                    throw new Error(label + ' — ' + (error instanceof Error ? error.message : 'Download failed.'));
                }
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
    },[attempt, profile, semantic, online]);
    return <div className="max-w-xl space-y-2 text-sm">
        <p className="text-muted-foreground">{description[profile.id]} {profile.projectorBytes &&
            <>The first image downloads an additional {Math.round(profile.projectorBytes / 1048576)} MiB.</>}</p>
        <div className="flex flex-wrap items-center gap-2">
            <p role="status">{state==='checking' ? 'Checking browser storage…' : state==='ready' ?
                (semantic ? 'Model and MiniLM ready in this browser.' : 'Model ready in this browser.') :
                state==='downloading' || state==='error' ? detail : !online ? 'Reconnect to download missing files.' :
                Math.ceil(remaining / 1048576)+' MiB · Downloads on first use'}</p>
            {online && (state==='available' || state==='error') && <Button type="button" variant="outline" size="sm" onClick={()=>{
                manual.current = true;
                paused.current = false;
                setAttempt(n=>n+1);
            }}>{decoderReady && semantic ? (state==='error' ? 'Retry MiniLM' : 'Download MiniLM') : 'Download model'}</Button>}
            {state==='downloading' && <Button type="button" variant="outline" size="sm" onClick={()=>{
                paused.current = true;
                controller.current?.abort();
                setState('available');
            }}>Cancel download</Button>}
        </div>
    </div>;
}
