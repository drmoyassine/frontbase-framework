import {lazy, Suspense, useLayoutEffect, useRef, useState} from 'react';
import {useLocation} from 'react-router-dom';
import {ChartColumn, CircleStop, PanelsTopLeft, MonitorCheck, Plug, Table2} from 'lucide-react';
import {WORKSPACE_SCREENS} from '@frontbase/agent/control-plane';
import {useAuthStore} from '@/stores/auth';
import {useActiveProject} from '@/stores/useActiveProject';
import {screenIdentity} from './ScreenCheckControl';
import {availableScreenElement, pageTools, registerScreenCheck, sectionName, type ScreenSession} from './screenCheck';

const View = lazy(()=>import('./WorkspaceView'));

// Screen diagnostics never enter the transcript, tool registry or model context.
function BrowserChecks({section}: {section:string}) {
    const active = useRef<ScreenSession | undefined>(undefined);
    const root = useRef<HTMLDivElement>(null);
    const [status,setStatus] = useState<'off'|'starting'|'on'>('off');
    const [error,setError] = useState('');
    const [report,setReport] = useState('');
    useLayoutEffect(()=>()=>active.current?.abort(),[]);

    async function inspect() {
        setError('');
        setReport('');
        try {
            const check=registerScreenCheck(undefined,section,sectionName);
            try {
                const result=JSON.parse(await check.read({}));
                const rows=['Viewport|Result','Width|'+result.width+' px','Height|'+result.height+' px',
                    'Horizontal overflow|'+(result.horizontalOverflow?'Detected':'None')].join(';');
                setReport('root = Table("Browser window",'+JSON.stringify(rows)+')');
            } finally {check.abort();}
        } catch {setError('Screen check unavailable. Return to this screen and try again.');}
    }

    async function share() {
        if(active.current)return;
        setError('');
        const owner=screenIdentity();
        const panel=root.current;
        try {
            const api=pageTools();
            if (!owner || !panel || !api) throw Error();
            const valid=()=>screenIdentity()===owner && availableScreenElement(panel);
            const check=registerScreenCheck(api,section,sectionName,{
                valid,registrationFailed:()=>setError('Sharing failed. You can still check this window locally.')
            });
            active.current=check;
            const verify=()=>{if(!valid())check.abort();};
            const offAuth=useAuthStore.subscribe(verify);
            const offProject=useActiveProject.subscribe(verify);
            check.signal.addEventListener('abort',()=>{
                offAuth(); offProject();
                active.current=undefined;
                setStatus('off');
            },{once:true});
            setStatus('starting');
            await check.ready;
            if(!check.signal.aborted)setStatus('on');
        } catch {setError('WebMCP could not start. Close other checks and try again.');}
    }
    return <div ref={root} className="space-y-2">
        <div className="flex flex-wrap gap-2">
            <button type="button" className="copilot-chip" onClick={()=>void inspect()}>
                <MonitorCheck aria-hidden="true"/>Check window
            </button>
            <details className="group min-w-0 grow basis-32">
                <summary className="copilot-chip w-fit cursor-pointer list-none">
                    <Plug aria-hidden="true"/>WebMCP{status==='on'?' · On':''}
                </summary>
                <div className="mt-2 space-y-2 text-xs leading-relaxed">
                    {!pageTools() ? <p>WebMCP is unavailable in this browser. Check window works locally.</p>
                    : !screenIdentity() ? <p>Only workspace administrators can share browser checks.</p>
                    : <><p>For two minutes, allow browser agents to read the section name, window size and horizontal overflow. Page text stays private.</p>
                    {status==='off' && <button className="copilot-chip" type="button" onClick={e=>{if(e.isTrusted)void share();}}>Share with WebMCP</button>}</>}
                </div>
            </details>
        </div>
        {status!=='off' && <div className="flex flex-wrap items-center justify-between gap-1 rounded-md border p-2 text-xs">
            <span role="status">{status==='on'?'WebMCP sharing active':'Starting WebMCP…'}</span>
            <button type="button" className="copilot-chip" onClick={()=>active.current?.abort()}><CircleStop/>Stop sharing</button>
        </div>}
        {error && <p role="alert" className="text-xs">{error}</p>}
        {report && <Suspense fallback={<span role="status">Checking window…</span>}>
            <View raw={report} finished canSave={false}/>
            <button type="button" className="text-xs underline" onClick={()=>setReport('')}>Dismiss check</button>
        </Suspense>}
    </div>;
}

export function CopilotTools({views, cards, busy, insert, offline}:{
    views:boolean; cards:boolean; busy:boolean; insert:(prompt:string)=>void; offline?:boolean;
}) {
    const route=useLocation();
    const section=sectionName();
    const supported=section==='ai-agents'||WORKSPACE_SCREENS.some(s=>s===section);
    if (!views && (!supported || offline)) return null;
    return <section aria-label="Copilot tools" className="space-y-2">
        {views && <div className="flex flex-wrap gap-2">
            <button className="copilot-chip" type="button" disabled={busy}
                onClick={()=>insert('Table: Milestone|Status; Draft|Done; Review|In progress; Launch|Planned')}>
                <Table2 aria-hidden="true"/>Table
            </button>
            <button className="copilot-chip" type="button" disabled={busy}
                onClick={()=>insert('Bar chart: Mon|12; Tue|24; Wed|18')}>
                <ChartColumn aria-hidden="true"/>Chart
            </button>
            {cards && <button className="copilot-chip" type="button" disabled={busy}
                onClick={()=>insert('Card: Write a short welcome for a robotics club.')}>
                <PanelsTopLeft aria-hidden="true"/>Draft card
            </button>}
        </div>}
        {supported && !offline && <BrowserChecks key={route.key} section={section}/>}
    </section>;
}
