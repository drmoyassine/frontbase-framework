import {afterEach,it,vi,expect} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {SupportCenter} from './Center';
import {availability,PublicSupport,relevant} from './Board';
import {AgentSupport,supportIntent} from './Support';
import {Kits} from './Kits';
const post=vi.hoisted(()=>vi.fn());
vi.mock('@/client/client.gen',()=>({client:{instance:{post}}}));
afterEach(()=>{post.mockReset();cleanup();vi.unstubAllGlobals()});
const success=(data:unknown)=>({status:200,data});
const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const card={id:'123',version:1,title:'Workflow retries',category:'Automations',body:'Safely retry a single step',stage:'Planned',votes:1,article:false,comments:[],releases:[],updated:''};

it('does not send a report or diagnostics until reviewed and explicitly approved',async()=>{
    const intent=supportIntent('Report a bug: Cannot save the form')!;
    const fetch=vi.fn(async(_url:string)=>Response.json([]));
    vi.stubGlobal('fetch',fetch);
    render(<MemoryRouter><AgentSupport intent={intent} close={()=>{}}/></MemoryRouter>);
    click('Add browser details');
    click('Review report');
    expect(screen.getByRole('button',{name:'Send report'})).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
    expect(fetch.mock.calls[0][0]).toBe('/api/public/support/board');
    post.mockResolvedValue(success({id:'12345678abcd'}));
    fireEvent.click(screen.getByRole('checkbox'));click('Send report');
    await screen.findByText(/12345678/);
    expect(post.mock.calls[0][1].input).toMatchObject({category:'Bug',source:'Workspace Agent',consent:true,body:'Cannot save the form'});
});
it('waits for diagnostics before allowing review',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json([])));
    let complete!:(text:string)=>void;
    const pending=new Promise<string>(resolve=>{complete=resolve});
    render(<MemoryRouter><AgentSupport intent={supportIntent('/bug save')!} close={()=>{}}/></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('Attach text file'),{target:{files:[{size:5,name:'ok.txt',text:()=>pending}]}});
    expect(screen.getByRole('button',{name:'Review report'})).toBeDisabled();
    complete('retry');
    await screen.findByDisplayValue('retry');
    click('Review report');
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(post).not.toHaveBeenCalled();
});
it('supports a manual ticket without agent, routing or private fields',async()=>{
    post.mockResolvedValue(success({tickets:[],staff:false}));
    render(<MemoryRouter><SupportCenter/></MemoryRouter>);
    await screen.findByText('No matching tickets.');
    click('New ticket');
    expect(screen.getByLabelText('Subject')).toHaveValue('');
    expect(screen.queryByText('Staff inbox')).toBeNull();
    expect(supportIntent('Show my tickets')?.type).toBe('mine');
    expect(supportIntent('My tickets')?.type).toBe('mine');
    expect(supportIntent('What is in the pipeline?')?.type).toBe('board');
    expect(supportIntent('Build a roadmap for my project')).toBeNull();
    expect(supportIntent('Help me build a landing page')).toBeNull();
});
it('public board is read only, has no staff actions and does not send cookies',async()=>{
    const fetch=vi.fn(async()=>Response.json([card]));vi.stubGlobal('fetch',fetch);
    render(<MemoryRouter><PublicSupport/></MemoryRouter>);
    fireEvent.click(await screen.findByText(card.title));
    expect(screen.queryByText('Manage publication')).toBeNull();
    expect(screen.queryByText('Upvote')).toBeNull();
    expect(fetch).toHaveBeenCalledWith('/api/public/support/board',expect.objectContaining({credentials:'omit'}));
    expect(relevant([card],'workflow failures')).toHaveLength(1);
    expect(relevant([card],'payment')).toHaveLength(0);
});
it('opens public deep links without exposing the private staff surface',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json([])));
    render(<MemoryRouter initialEntries={['/product-updates?view=help']}><PublicSupport/></MemoryRouter>);
    expect(screen.getByRole('link',{name:'Open a private ticket'})).toHaveAttribute('href','/support?view=help');
    click('Changelog');
    expect(await screen.findByText('Release history')).toBeVisible();
    expect(post).not.toHaveBeenCalled();
});
it('keeps password recovery available when ticket email is disabled',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>Response.json({email:false})));
    render(<MemoryRouter><SupportCenter locked/></MemoryRouter>);
    await screen.findByText(/Email verification for tickets is unavailable/);
    expect(screen.queryByText('Send verification code')).toBeNull();
    expect(screen.getByText('Reset your password')).toHaveAttribute('href','/forgot-password');
});
it('distinguishes channels, rollback and version uncertainty',()=>{
    expect(availability('Cloud','v99','verified','Docker','v99')).toMatch(/unknown/);
    expect(availability('npm','0.9.0','verified','npm','0.8.0')).toBe('Upgrade available');
    expect(availability('npm','0.9.0','verified','npm','0.9.0')).toBe('Installed');
    expect(availability('Cloud','v99','withdrawn','Cloud','v99')).toBe('Withdrawn');
});
it('requires explicit template installation and opens the project-specific route',async()=>{
    post.mockResolvedValueOnce(success({installed:[]})).mockResolvedValueOnce(success({installed:['helpdesk']}));
    render(<MemoryRouter><Kits admin query="helpdesk"/></MemoryRouter>);
    fireEvent.click(screen.getByText('Review template'));
    await waitFor(()=>expect(screen.getByRole('button',{name:'Install in this project'})).toBeEnabled());
    click('Install in this project');
    expect(await screen.findByText('Installed · Open')).toHaveAttribute('href','/project-tools/helpdesk');
    expect(post.mock.calls[1][1]).toMatchObject({op:'install',input:'helpdesk'});
});
