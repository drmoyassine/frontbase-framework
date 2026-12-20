import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { LightningDeploy } from './LightningDeployment';
import { EdgeEnginesSection } from './EdgeEnginesSection';
import { EdgeInspectorDialog } from './EdgeInspectorDialog';

const fixture=vi.hoisted(()=>({provider:'kaggle'}));
vi.mock('@/hooks/useEdgeInfrastructure', async original => ({
    ...await original<typeof import('@/hooks/useEdgeInfrastructure')>(),
    useEdgeEngines: () => ({data: []}),
    useEdgeProviders: () => ({data: [{id:'test-account',provider:fixture.provider,name:'My GPU Account',is_active:true}]}),
}));
vi.mock('@monaco-editor/react', () => ({
    default: ({value,language,options}: {value:string;language:string;options:{readOnly:boolean}}) =>
        <textarea aria-label={language + ' source'} value={value} readOnly={options.readOnly} />,
}));
vi.mock('./DeployEngineWizard', () => ({DeployEngineWizard: () => null}));
vi.mock('./ImportEngineMenu', () => ({ImportEngineMenu: () => null}));
afterEach(() => {cleanup(); fixture.provider="kaggle"; vi.unstubAllGlobals();});
it('allows Local Edge profile editing when the source snapshot is read-only', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ files: {}, profiles: [], sources: [], keys: [], selection: null })));
    const engine = {
        id: 'local-edge', name: 'Self-host Edge', url: 'https://edge.test', is_system: true, provider: 'node',
    } as Parameters<typeof EdgeInspectorDialog>[0]['engine'];
    const snapshot = { sourcePath: '/fixtures/source', deploymentNote: 'Read-only source', endpoints: {}, sections: [], panels: {}, diagnostics: null };
    render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>
        <EdgeInspectorDialog engine={engine} providerId="node" snapshot={snapshot} />
    </QueryClientProvider>);
    fireEvent.click(screen.getByRole('button',{name:'Inspect Self-host Edge'}));
    fireEvent.click(screen.getByRole('button',{name:'AI AGENTS'}));
    fireEvent.click(screen.getByRole('button',{name:'Agent Profiles'}));
    const create = await screen.findByRole('button',{name:'Create agent profile'});
    expect(create).toBeEnabled();
    fireEvent.click(create);
    const save = screen.getByRole('button',{name:'Save draft'});
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText('e.g. Sales Assistant'),{target:{value:'Local assistant'}});
    expect(save).toBeEnabled();
});
it('lists a stopped GPU-only deployment, filters on its filename, and opens its session controls', async () => {
    const fetcher=vi.fn(async (url: string) => {
        if (url.endsWith('/logs')) return Response.json({source:'Notebook runtime', entries:[{time:'12:00',message:'Model loaded'}]});
        if (url.endsWith('/test-account/deployments/example/source')) {
            return Response.json({files:{'notebook.py':'print("ready")'}, description:'Notebook preview'});
        }
        if(!url.endsWith('/api/edge-kaggle/test-account/deployments')) throw Error('Unexpected request');
        return Response.json([{id:'example',base_url:'https://frontbase.test/api/kaggle-inference/acme/example/v1',generation:'first',status:'stopped',file:'Qwen3-1.7B-Q8_0.gguf',
            model:'qwen-lm/qwen-3/gguf/1.7b/1',notebook:'https://www.kaggle.com/code/example/test'}]);
    });
    vi.stubGlobal('fetch',fetcher);
    render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><EdgeEnginesSection /></QueryClientProvider>);
    expect(await screen.findByText('Qwen3-1.7B-Q8_0')).toBeVisible();
    expect(screen.getByText('stopped')).toBeVisible();
    const search=screen.getByLabelText('Search engines and GPU deployments');
    fireEvent.change(search,{target:{value:'missing'}});
    expect(screen.getByText('No engines match your filters.')).toBeVisible();
    fireEvent.change(search,{target:{value:'q8_0'}});
    fireEvent.click(screen.getByRole('button',{name:'Inspect endpoint for Qwen3-1.7B-Q8_0'}));
    expect(screen.getByTitle('Test inference')).toBeDisabled();
    expect(screen.getByText(/curl -X POST/)).toHaveTextContent('https://frontbase.test/api/kaggle-inference/acme/example/v1/chat/completions');
    expect(screen.queryByText('/api/agents/v1/responses')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Close'}));
    fireEvent.click(screen.getByRole('button',{name:'Inspect Qwen3-1.7B-Q8_0'}));
    // Wait for the source request to render before walking the full dialog's accessibility tree.
    await screen.findAllByText('notebook.py');
    expect(screen.getByRole('button',{name:'notebook.py'})).toBeVisible();
    expect(screen.getByRole('textbox',{name:'python source'})).toHaveValue('print("ready")');
    for (const heading of ['FILES','SECRETS','AI AGENTS','SETTINGS']) {
        expect(screen.getByRole('button',{name:new RegExp(heading)})).toBeVisible();
    }
    fireEvent.click(screen.getByRole('button',{name:'AI AGENTS'}));
    fireEvent.click(screen.getByRole('button',{name:'Agent Profiles'}));
    expect(screen.getByRole('heading',{name:'Agent Profiles'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Environment Variables'}));
    expect(screen.getByText(/source preview redacts/)).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'API Keys'}));
    expect(screen.getByRole('button',{name:'Show endpoint and API key'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Manage Domains'}));
    expect(screen.getByRole('heading',{name:'Manage Domains'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Runtime Logs'}));
    expect(screen.getByRole('link',{name:'Open notebook and logs on Kaggle'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:/Routes & Endpoints/}));
    expect(screen.getByText('/chat/completions')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Notebook',exact:true}));
    expect(screen.getByRole('link',{name:'Open notebook and logs on Kaggle'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Close'}));
    fireEvent.click(screen.getByRole('button',{name:'Manage'}));
    expect(await screen.findByRole('button',{name:'Start notebook again'})).toBeVisible();
    expect(fetcher).toHaveBeenCalledTimes(3);
}, 30000);

it.each(['studio','deployment'])('deploys Qwen with Lightning %s and stops the GPU from Edge Compute', async mode => {
    fixture.provider='lightning';
    const base='/api/edge-lightning/test-account/deployments';
    let id='',status='starting';
    const close=vi.fn();
    vi.stubGlobal('fetch',vi.fn(async(url:string, init?:RequestInit)=>{
        if(url.endsWith('/studio-clouds'))return Response.json([{id:'gcp-test',name:'GCP test account'}]);
        if(url.endsWith(base) && init?.method==='POST'){
            const submission=JSON.parse(String(init.body));
            expect(submission.studioCloud).toBe(mode==='studio'?'gcp-test':undefined);
            id=submission.id;
            status='ready';
            return Response.json({id,status:'starting'},{status:202});
        }
        if(id && url.endsWith(base+'/'+id+'/stop') && init?.method==='POST'){
            status='stopped';
            return Response.json({status:'stopping'});
        }
        if(url.endsWith(base))return Response.json(id?[{id,studio:mode==='studio',model:'Qwen/Qwen3-1.7B',status}]:[]);
        throw Error('Unexpected request');
    }));
    render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>
        <LightningDeploy account="test-account" close={close}/><EdgeEnginesSection/>
    </QueryClientProvider>);
    if(mode==='deployment')fireEvent.change(screen.getByLabelText(/Run Qwen on/),{target:{value:'deployment'}});
    else expect(await screen.findByRole('option',{name:'GCP test account'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Deploy Qwen'}));
    expect(await screen.findByText('Qwen/Qwen3-1.7B')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Stop GPU'}));
    expect(await screen.findByText('stopped')).toBeVisible();
    if(mode==='studio')expect(screen.getByRole('button',{name:'Restart GPU'})).toBeVisible();
    expect(close).toHaveBeenCalled();
    expect(screen.queryByRole('button',{name:'Stop GPU'})).toBeNull();
}, 30000);
