import {createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode,type RefObject} from 'react';
import {Button} from '@/components/ui/button';
import {useAuthStore} from '@/stores/auth';
import {useActiveProject} from '@/stores/useActiveProject';
import {availableScreenElement,pageTools,registerScreenCheck,sectionName,type ScreenSession} from './screenCheck';

type Session={session?:ScreenSession;set:(value?:ScreenSession)=>void};
const ScreenContext=createContext<Session|null>(null);

export function ScreenProvider({children}:{children:ReactNode}){
    const [session,set]=useState<ScreenSession>();
    return <ScreenContext.Provider value={{session,set}}>{children}</ScreenContext.Provider>;
}

function identity(){
    const {user,tenant,isImpersonating}=useAuthStore.getState();
    if(!user?.id || isImpersonating ||
        !['master','master_admin','owner','tenant_admin','admin'].includes(user.role))return;
    return JSON.stringify([user.id,user.role,tenant?.id,user.tenant_id,user.tenant_slug,useActiveProject.getState().activeProjectId]);
}

function confirmReveal(dialog:HTMLDialogElement, signal:AbortSignal){
    if(signal.aborted||dialog.open||!dialog.isConnected)return Promise.resolve(false);
    return new Promise<boolean>(resolve=>{
        const listeners=new AbortController();
        function finish(yes=false){
            listeners.abort();
            signal.removeEventListener('abort',cancel);
            if(dialog.open)dialog.close();
            resolve(yes);
        }
        const cancel=()=>finish(false);
        signal.addEventListener('abort',cancel,{once:true});
        dialog.addEventListener('cancel',cancel,{signal:listeners.signal});
        dialog.addEventListener('click',event=>{
            if(event.target instanceof HTMLButtonElement)
                finish(event.isTrusted && event.target.value==='reveal');
        },{signal:listeners.signal});
        try{dialog.showModal();}catch{cancel();}
    });
}

export function ScreenCheck({toolsRef,skillsRef}:{toolsRef:RefObject<HTMLDetailsElement|null>;skillsRef?:RefObject<HTMLDetailsElement|null>}){
    const owner=useContext(ScreenContext);
    const [error,setError]=useState('');
    const [external,setExternal]=useState(false);
    const [registering,wait]=useState(false);
    const [pendingLabel,setPendingLabel]=useState('Tools');
    const panel=useRef<HTMLDivElement>(null);
    const dialog=useRef<HTMLDialogElement>(null);
    const active=useRef<ScreenSession|undefined>(undefined);
    useLayoutEffect(()=>()=>active.current?.abort(),[]);
    if(!owner)return null;
    const {session,set}=owner;
    function begin(web:boolean){
        if(active.current)return;
        setError('');
        try{
            const id=identity();
            const api=web?pageTools():undefined;
            const root=panel.current;
            if(!root || !id || (web && !api))throw Error();
            const valid=()=>id===identity() && root.isConnected && !!root.closest('details')?.open &&
                availableScreenElement(root);
            const approve=(signal:AbortSignal,action:{id:string;label:string})=>{
                setPendingLabel(action.label);
                return dialog.current?confirmReveal(dialog.current,signal):Promise.resolve(false);
            };
            const actions=[
                {
                    id:'tools',toolName:'frontbase_show_tools',label:'Tools',resultKey:'toolsOpen',
                    description:'Ask the user before opening the Tools section in this editor. No settings change.',
                    target:()=>toolsRef.current,approve,
                },
                ...(skillsRef?[{
                    id:'skills',toolName:'frontbase_show_skills',label:'Skills',resultKey:'skillsOpen',
                    description:'Ask the user before opening the Skills section in this editor. No settings change.',
                    target:()=>skillsRef.current,approve,
                }]:[]),
            ];
            const next=registerScreenCheck(api,sectionName(),sectionName,{
                valid,
                actions,
                registrationFailed:()=>setError('The browser rejected sharing. Try the local check.'),
            });
            const verify=()=>{if(!valid())next.abort();};
            const offAuth=useAuthStore.subscribe(verify);
            const offProject=useActiveProject.subscribe(verify);
            next.signal.addEventListener('abort',()=>{
                offAuth();offProject();
                active.current=undefined;
                wait(false);
                set(undefined);
            },{once:true});
            active.current=next;
            setExternal(web);
            wait(true);
            void next.ready.then(()=>{
                if(next.signal.aborted)return;
                wait(false);
                set(next);
            });
        }catch{setError('Browser checks are unavailable on this screen.');}
    }
    return <div ref={panel} className="space-y-2 rounded-md border p-3 text-xs">
        <p className="font-medium">Browser checks</p>
        <p>For two minutes, share only this section name, window size and horizontal overflow. Opening an editor section needs your approval each time. Leaving this panel ends access.</p>
        <div className="flex flex-wrap gap-2">
            {session || registering?<Button size="sm" type="button" variant="outline" onClick={()=>active.current?.abort()}>Stop browser checks</Button>:<>
                <Button size="sm" type="button" variant="outline" onClick={e=>e.isTrusted && begin(false)}>Enable in Test</Button>
                {pageTools() && <Button type="button" size="sm" variant="outline" onClick={e=>e.isTrusted && begin(true)}>Share with WebMCP</Button>}
            </>}
        </div>
        {session && <p role="status">{external?'Shared with browser agents and Test.':'Available only in Test.'}</p>}
        {error && <p role="alert">{error}</p>}
        <dialog ref={dialog} aria-label="Review browser action" className="max-w-sm space-y-3 rounded-lg border bg-background p-5 text-foreground shadow-xl backdrop:bg-black/50">
            <h4 className="font-semibold">Open the {pendingLabel} section?</h4>
            <p>This request will expand {pendingLabel} in this editor. Tool access and saved settings will stay unchanged.</p>
            <div className="flex justify-end gap-2">
                <Button type="button" variant="outline">Decline</Button>
                <Button type="button" value="reveal">Open once</Button>
            </div>
        </dialog>
    </div>;
}

// Use the same capabilities as WebMCP without adding diagnostics to model
// input, assistant messages, synchronized history or provider requests.
export function ScreenTestControls(){
    const owner=useContext(ScreenContext);
    return owner?.session?<Checks session={owner.session}/>:null;
}
function Checks({session}:{session:ScreenSession}){
    const [result,show]=useState('');
    const [busy,setBusy]=useState(false);
    const [traceCount,setTraceCount]=useState(0);
    const request=useRef<AbortController|undefined>(undefined);
    useLayoutEffect(()=>()=>request.current?.abort(),[session]);
    async function runAction(label?:string,exec?:ScreenSession['read']){
        const current=new AbortController();
        request.current=current;
        setBusy(true);
        show('');
        try{
            const opts={signal:current.signal};
            if(exec && label){
                await exec({},opts);
                show(label+' opened and verified.');
            }else{
                const {screen,width,height,horizontalOverflow}=JSON.parse(await session.read({},opts));
                show(screen+' · '+width+' × '+height+' · '+(horizontalOverflow?'Horizontal overflow':'Fits window'));
            }
        }catch{show(label?label+' could not be opened or verified.':'Screen unavailable.');}
        finally{setBusy(false);setTraceCount(session.trace().length);}
    }
    const entries=traceCount?session.trace().slice(-5):[];
    return <div className="space-y-1 text-xs">
        <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>void runAction()}>Check screen</Button>
            {session.actions.map(action=>
                <Button key={action.id} type="button" size="sm" variant="outline" disabled={busy}
                    onClick={()=>void runAction(action.label,action.execute)}>
                    Request {action.label} panel
                </Button>)}
        </div>
        <output>{result}</output>
        {entries.length>0 && <details className="text-muted-foreground">
            <summary className="cursor-pointer">Browser trace ({session.trace().length})</summary>
            <ol className="space-y-0.5 pl-4">{entries.map((entry,i)=><li key={entry.at+'-'+i}>{entry.tool} · {entry.outcome} · {entry.detail}</li>)}</ol>
        </details>}
    </div>;
}
