import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import type {WorkspaceContext} from '@frontbase/agent/control-plane';
import type {WorkspaceAgentProfile} from './workspaceAgentProfile';
import {WorkspaceCapabilities} from './WorkspaceCapabilities';
import {ScreenCheck,ScreenProvider,ScreenTestControls} from './ScreenCheckControl';
import {useAuthStore,type User} from '@/stores/auth';
import {useActiveProject} from '@/stores/useActiveProject';

// jsdom 28.1.0 has no dialog methods and never toggles <details> from a summary click.
HTMLDialogElement.prototype.showModal=function(this:HTMLDialogElement){this.setAttribute('open','');};
HTMLDialogElement.prototype.close=function(this:HTMLDialogElement){this.removeAttribute('open');};

type Registered={name:string;execute:(args:Record<string,unknown>,options:{signal:AbortSignal})=>Promise<unknown>};
const admin:User={id:'admin',email:'admin@example.org',role:'owner',created_at:'',updated_at:''};
// jsdom forces isTrusted=false on every event passed to dispatchEvent, as browsers do for
// script-created events, and installs isTrusted as a non-configurable own accessor over the
// event impl's data property. A trusted click therefore goes through the impl's own dispatch,
// the path jsdom uses for toggle; every other click stays untrusted.
let trusted=false;
const impl=(object:object)=>object[Object.getOwnPropertySymbols(object).find(symbol=>symbol.description==='impl') as symbol];
function click(target:Element){
    const event=new MouseEvent('click',{bubbles:true,cancelable:true});
    if(!trusted){fireEvent(target,event);return;}
    Object.assign(impl(event),{isTrusted:true});
    act(()=>{(impl(target) as { _dispatch:(event:object)=>boolean })._dispatch(impl(event));});
}
function trustedClick(name:string){
    trusted=true;
    try{click(screen.getByRole('button',{name}));}finally{trusted=false;}
}
function mount(production:boolean){
    useAuthStore.setState({user:admin,tenant:null,token:null,isImpersonating:false});
    location.pathname='/ai-agents';
    const registerTool=vi.fn<(tool:Registered,options:{signal:AbortSignal})=>void>();
    vi.stubGlobal('toolManager',{registerTool});
    const box=document.body.getBoundingClientRect();
    vi.spyOn(HTMLElement.prototype,'getClientRects')
        .mockReturnValue(Object.assign([box],{item:(index:number)=>index===0?box:null}));
    const toolsRef={current:null as HTMLDetailsElement|null};
    if(production){
        const registry={profile:{name:'Profile',systemPrompt:'',tools:[],skills:[]},defaultPrompt:'',tools:[],skills:[]} as unknown as WorkspaceAgentProfile;
        const context:WorkspaceContext={screen:true};
        render(<ScreenProvider><ScreenTestControls/>
            <WorkspaceCapabilities visible registry={registry} context={context} onContext={()=>{}}
                tools={[]} skills={[]} published={[]} onTools={()=>{}} onSkills={()=>{}} toolsRef={toolsRef} openLoop={()=>{}}/>
        </ScreenProvider>);
    }else{
        render(<ScreenProvider><ScreenTestControls/>
            <details open><summary>Live context</summary><ScreenCheck toolsRef={toolsRef}/></details>
            <details ref={toolsRef}><summary>Tools</summary><div>Private record text</div></details>
        </ScreenProvider>);
    }
    Object.assign(toolsRef.current!.firstElementChild!,{scrollIntoView:vi.fn()});
    return {registerTool,toolsRef};
}
async function share(){
    const live=screen.getByText(/Live context/).closest('details');
    if(live)act(()=>{live.open=true;live.dispatchEvent(new Event('toggle'));});
    await screen.findByRole('button',{name:'Share with WebMCP'});
    trustedClick('Share with WebMCP');
    await screen.findByText('Shared with browser agents and Test.');
}
afterEach(()=>{
    cleanup();
    useAuthStore.setState({user:null,tenant:null,token:null,isImpersonating:false});
    useActiveProject.setState({activeProjectId:null});
    location.pathname='/';
    vi.restoreAllMocks();vi.unstubAllGlobals();
});

it('production editor registers exactly the approved actions',async()=>{
    const {registerTool}=mount(true);
    await share();
    expect(registerTool.mock.calls.map(c=>c[0].name)).toEqual(['frontbase_screen_check','frontbase_show_tools']);
    expect(screen.queryByRole('button',{name:'Request Skills panel'})).toBeNull();
    expect(screen.getByRole('button',{name:'Request Tools panel'})).toBeInTheDocument();
    expect(screen.getByText(/Opening Tools needs your approval each time/)).toBeInTheDocument();
    expect(screen.queryByText(/Skills section/)).toBeNull();
});

it('an untrusted click on Open once does not approve',async()=>{
    const {registerTool,toolsRef}=mount(false);
    await share();
    const tools=registerTool.mock.calls.map(c=>c[0]).find(t=>t.name==='frontbase_show_tools')!;
    const target=toolsRef.current!;
    const dialog=screen.getByLabelText('Review browser action') as HTMLDialogElement;
    const pending=tools.execute({},{signal:new AbortController().signal});
    await waitFor(()=>expect(dialog.open).toBe(true));
    expect(screen.getByRole('heading',{name:'Open the Tools section?'})).toBeInTheDocument();
    expect(target.open).toBe(false);
    click(screen.getByRole('button',{name:'Open once'}));
    await expect(pending).rejects.toThrow('Screen request unavailable.');
    expect(dialog.open).toBe(false);
    expect(target.open).toBe(false);
    // A refusal is a denial, not a revocation: the session stays available for a human decision.
    expect(screen.getByRole('button',{name:'Stop browser checks'})).toBeInTheDocument();
});

it('a trusted click on Open once opens only the Tools section and records the outcome',async()=>{
    const {toolsRef}=mount(false);
    await share();
    const target=toolsRef.current!;
    const dialog=screen.getByLabelText('Review browser action') as HTMLDialogElement;
    click(screen.getByRole('button',{name:'Request Tools panel'}));
    await screen.findByRole('heading',{name:'Open the Tools section?'});
    expect(dialog.open).toBe(true);
    expect(target.open).toBe(false);
    trustedClick('Open once');
    await screen.findByText('Tools opened and verified.');
    expect(dialog.open).toBe(false);
    expect(target.open).toBe(true);
    const trace=screen.getByText(/^Browser trace \(\d+\)$/).closest('details')!;
    expect([...trace.querySelectorAll('li')].map(li=>li.textContent))
        .toEqual(['frontbase_show_tools · ok · Tools opened and verified']);
    expect(trace.textContent).not.toContain('Private record text');
});

it('ends the session when the active project changes',async()=>{
    const {registerTool}=mount(true);
    await share();
    const signal=registerTool.mock.calls[0]![1].signal;
    expect(signal.aborted).toBe(false);
    // A token refresh keeps the same identity and the same session.
    await act(async()=>{useAuthStore.setState({token:'refreshed'});});
    expect(signal.aborted).toBe(false);
    expect(screen.getByRole('button',{name:'Stop browser checks'})).toBeInTheDocument();
    await act(async()=>{useActiveProject.setState({activeProjectId:'other'});});
    await waitFor(()=>expect(signal.aborted).toBe(true));
    expect(screen.queryByRole('button',{name:'Stop browser checks'})).toBeNull();
    expect(screen.getByRole('button',{name:'Enable in Test'})).toBeInTheDocument();
    expect(screen.queryByText('Shared with browser agents and Test.')).toBeNull();
});

it('ends the session when the user id changes',async()=>{
    const {registerTool}=mount(true);
    await share();
    const signal=registerTool.mock.calls[0]![1].signal;
    await act(async()=>{useAuthStore.setState({user:{...admin,id:'someone-else'}});});
    await waitFor(()=>expect(signal.aborted).toBe(true));
    expect(screen.queryByRole('button',{name:'Stop browser checks'})).toBeNull();
    expect(screen.getByRole('button',{name:'Enable in Test'})).toBeInTheDocument();
});
