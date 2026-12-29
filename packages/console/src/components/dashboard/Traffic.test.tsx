import React from 'react';
import {fireEvent,render,screen,waitFor,cleanup} from '@testing-library/react';
import {it,expect,vi,afterEach} from 'vitest';
import {TooltipProvider} from '@/components/ui/tooltip';
import {Traffic} from './Traffic';
const policy={visits:false,link:false,days:7,goals:[],rules:[{bot:'ShapBot',name:'ShapBot',prefix:'/',action:'monitor',percent:0,retry:120,expires:null}]};
const report={from:'2026-12-22',through:'2026-12-28',requests:32,views:28,crawlers:16,errors:0,limited:0,
  visits:[],counts:{bot:[['ShapBot',16]],receipts:[['accepted',3]]},state:{policy,history:[],revision:0},
  candidates:[{bot:'ShapBot',page:'/',count:16}],bots:true,enabled:false,funnel:[]};
function mount(tab:string,data=report){
    const fn=vi.fn().mockImplementation(async()=>new Response(JSON.stringify(data)));
    vi.stubGlobal('fetch',fn);render(<TooltipProvider><Traffic tab={tab}/></TooltipProvider>);return fn;
}
afterEach(()=>{sessionStorage.clear();cleanup();vi.unstubAllGlobals()});
it('shows requests without a user provider and separates receipt counts from page goals',async()=>{
    mount('analytics');
    await screen.findByText('32');
    fireEvent.click(screen.getByText('Crawlers'));
    expect(screen.getByText('ShapBot')).toBeTruthy();
    fireEvent.click(screen.getByText('Conversions'));
    expect(screen.getByText('accepted')).toBeTruthy();
    fireEvent.click(screen.getByText('Add step'));
    expect(screen.getByDisplayValue('New step')).toBeTruthy();
});
it('previews first match sampling before explicit activation and keeps revision guards',async()=>{
    const fn=mount('access-rule');
    await screen.findByText(/16 matching requests · about 0 affected/);
    fireEvent.change(screen.getByLabelText('Action'),{target:{value:'throttle'}});
    fireEvent.change(screen.getByLabelText(/Throttle %/),{target:{value:'25'}});
    expect(screen.getByText(/16 matching requests · about 4 affected/)).toBeTruthy();
    vi.stubGlobal('confirm',()=>false);
    fireEvent.click(screen.getByText('Save changes'));
    expect(fn).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('Discard'));
    fireEvent.change(screen.getByLabelText('Name'),{target:{value:'Test'}});
    fireEvent.click(screen.getByText('Save changes'));
    await waitFor(()=>expect(fn).toHaveBeenCalledTimes(3));
    expect(JSON.parse(fn.mock.calls[1][1].body)).toEqual({revision:0,policy:{...policy,rules:[{...policy.rules[0],name:'Test'}]}});
});
it('keeps consented analytics disabled without privacy permission',async()=>{
    mount('privacy');
    expect((await screen.findByLabelText(/Offer opt-in/ ) as HTMLInputElement).disabled).toBe(true);
});
it('reports empty state when visit logging is disabled',async()=>{
    mount('visitors');
    await screen.findByText(/Visit logging is off/);
});
it('filters all six analytics views from one snapshot and preserves scope on refresh',async()=>{
    const segment=(label:string)=>({requests:16,views:15,errors:1,limited:0,crawlers:label==='ShapBot'?16:0,clientErrors:0,
        counts:{page:[[label+' page',16]],country:[[label+' country',16]],internal:[[label,16]],channel:[['Internal',16]],bot:[[label,16]]}});
    const sample={...report,segments:{remaining:segment('Unclassified'),bots:segment('ShapBot')}};
    const fn=mount('analytics',sample);
    const press=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
    await screen.findByRole('button',{name:'Exclude bots'});
    press('Exclude bots');
    expect(screen.getByText('Unclassified page')).toBeTruthy();
    press('Audience');expect(screen.getByText('Unclassified country')).toBeTruthy();
    press('Acquisition');expect(screen.getByText('Same-site navigation')).toBeTruthy();
    expect(screen.getByText('Unclassified')).toBeTruthy();
    press('Behavior');expect(screen.getByText('Unclassified page')).toBeTruthy();
    press('Crawlers');expect(screen.queryByText('ShapBot')).toBeNull();
    press('Conversions');expect(screen.queryByText('accepted')).toBeNull();
    press('Bots only');expect(screen.queryByText('Page funnel')).toBeNull();
    press('Overview');expect(screen.getByText('ShapBot page')).toBeTruthy();
    expect(fn).toHaveBeenCalledTimes(1);
    press('Refresh');await screen.findByText('ShapBot page');
    press('All traffic');press('Conversions');expect(screen.getByText('accepted')).toBeTruthy();
});

it('shows metric help on focus and tap without changing the selected report',async()=>{
    mount('analytics');
    const metric=await screen.findByRole('button',{name:'Requests 32'});
    fireEvent.focus(metric);
    expect((await screen.findByRole('tooltip')).textContent).toMatch(/Repeat requests/);
    fireEvent.keyDown(document,{key:'Escape'});
    await waitFor(()=>expect(screen.queryByRole('tooltip')).toBeNull());
    fireEvent.click(screen.getByRole('button',{name:'Daily requests'}));
    expect((await screen.findByRole('tooltip')).textContent).toMatch(/UTC date/);
    expect(screen.getByRole('button',{name:'Overview'}).getAttribute('aria-pressed')).toBe('true');
});
