import React from 'react';
import {fireEvent,render,screen,waitFor,cleanup} from '@testing-library/react';
import {it,expect,vi,afterEach} from 'vitest';
import {Traffic} from './Traffic';
const policy={visits:false,link:false,days:7,goals:[],rules:[{bot:'ShapBot',name:'ShapBot',prefix:'/',action:'monitor',percent:0,retry:120,expires:null}]};
const report={from:'2026-12-22',through:'2026-12-28',requests:32,views:28,crawlers:16,errors:0,limited:0,
  visits:[],counts:{bot:[['ShapBot',16]],receipts:[['accepted',3]]},state:{policy,history:[],revision:0},
  candidates:[{bot:'ShapBot',page:'/',count:16}],bots:true,enabled:false,funnel:[]};
function mount(tab:string,data=report){
    const fn=vi.fn().mockImplementation(async()=>new Response(JSON.stringify(data)));
    vi.stubGlobal('fetch',fn);render(<Traffic tab={tab}/>);return fn;
}
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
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
