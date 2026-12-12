import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { deviceModelPath } from './deviceSharedBroker';

const setupIntent = 'frontbase:prepare-qwen-after-setup';
export function BrowserModelInstall() {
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
            const url = new URL(deviceModelPath,location.origin).href;
            const cached = (await manager.getModels()).some(model => model.url === url && model.size === 532517120);
            operation.signal.throwIfAborted();
            const requested = sessionStorage.getItem(setupIntent) === 'yes';
            if (requested) sessionStorage.removeItem(setupIntent);
            if (cached) { setState('ready'); return; }
            if (!requested && !attempt) { setState('available'); return; }
            setState('downloading'); setDetail('');
            const model = await manager.getModelOrDownload({url},{
                signal:operation.signal,
                progressCallback:({loaded,total}) => {
                    if (total && !operation.signal.aborted) setDetail(Math.floor(100*loaded/total)+'%');
                },
            });
            operation.signal.throwIfAborted();
            if (model.size !== 532517120) throw new Error('The download was incomplete.');
            setState('ready');
        }
        void check().catch(error => {
            if (operation.signal.aborted) return;
            setState('error'); setDetail(error instanceof Error ? error.message : 'Download failed.');
        });
        return () => operation.abort();
    },[attempt]);
    return <div className="space-y-2 text-sm">
        <p role="status">{state==='checking' ? 'Checking browser storage…' : state==='ready' ? 'Qwen is installed in this browser.' :
            state==='downloading' ? 'Downloading Qwen '+detail : state==='error' ? detail : 'Download Qwen once (508 MiB) to prepare this browser for local chat.'}</p>
        {(state==='available' || state==='error') && <Button variant="outline" onClick={()=>setAttempt(n=>n+1)}>Download model</Button>}
        {state==='downloading' && <Button variant="outline" onClick={()=>{controller.current?.abort();setState('available');}}>Cancel download</Button>}
    </div>;
}
