import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { BrowserModel } from '@frontbase/agent/browser-models';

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
export function BrowserModelInstall({ profile }: { profile: BrowserModel }) {
    const [attempt,setAttempt] = useState(0);
    const [state,setState] = useState<'checking'|'available'|'downloading'|'ready'|'error'>('checking');
    const [detail,setDetail] = useState('');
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
            const requested = consumeSetupIntent(profile);
            if (cached) { setState('ready'); return; }
            if (!requested && !attempt) { setState('available'); return; }
            setState('downloading'); setDetail('');
            const model = await manager.getModelOrDownload({url},{
                connections:1,
                signal:operation.signal,
                progressCallback:({loaded,total}) => {
                    if (total && !operation.signal.aborted) setDetail(Math.floor(100*loaded/total)+'%');
                },
            });
            operation.signal.throwIfAborted();
            if (model.size !== profile.bytes) throw new Error('The download was incomplete.');
            setState('ready');
        }
        void check().catch(error => {
            if (operation.signal.aborted) return;
            setState('error'); setDetail(error instanceof Error ? error.message : 'Download failed.');
        });
        return () => operation.abort();
    },[attempt, profile]);
    return <div className="max-w-xl space-y-2 text-sm">
        <p className="text-muted-foreground">{description[profile.id]} {profile.projectorBytes &&
            <>The first image downloads an additional {Math.round(profile.projectorBytes / 1048576)} MiB.</>}</p>
        <div className="flex flex-wrap items-center gap-2">
            <p role="status">{state==='checking' ? 'Checking browser storage…' : state==='ready' ? 'Model ready in this browser.' :
                state==='downloading' ? 'Downloading model '+detail : state==='error' ? detail : Math.round(profile.bytes / 1048576)+' MiB · Downloads on first use'}</p>
            {(state==='available' || state==='error') && <Button type="button" variant="outline" size="sm" onClick={()=>setAttempt(n=>n+1)}>Download model</Button>}
            {state==='downloading' && <Button type="button" variant="outline" size="sm" onClick={()=>{controller.current?.abort();setState('available');}}>Cancel download</Button>}
        </div>
    </div>;
}
