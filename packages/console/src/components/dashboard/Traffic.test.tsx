import React from 'react';
import userEvent from '@testing-library/user-event';
import {fireEvent,render,screen,waitFor,cleanup} from '@testing-library/react';
import {it,expect,vi,afterEach} from 'vitest';
import {TooltipProvider} from '@/components/ui/tooltip';
import {Traffic} from './Traffic';
import {ReportingHealth} from './TrafficIntelligence';

it('checks each linked report on demand and shows failures separately',async()=>{
  const read=vi.fn(async(url:string)=>url.includes('/search?')?Response.json({detail:'Permission denied'},{status:503}):Response.json({rows:[]}));
  vi.stubGlobal('fetch',read);
  render(<ReportingHealth status={{cloudflareRenewal:true,host:'example.test',property:'42',site:'sc-domain:example.test'}}/>);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Check reporting access'}));
  expect(await screen.findByText('Search Console · Permission denied')).toBeTruthy();
  expect(screen.getAllByText(/Report access verified/)).toHaveLength(2);
  expect(read.mock.calls.map(([url])=>url.split('/read/')[1])).toEqual(['cloudflare','analytics','search'].map(k=>k+'?days=1&verify=1'));
});
const policy={visits:false,link:false,days:7,goals:[],rules:[{bot:'ShapBot',name:'ShapBot',prefix:'/',action:'monitor',percent:0,retry:120,expires:null}]};
const report={from:'2026-12-22',through:'2026-12-28',requests:32,views:28,crawlers:16,errors:0,limited:0,
  visits:[],counts:{bot:[['ShapBot',16]],receipts:[['accepted',3]]},state:{policy,history:[],revision:0},
  candidates:[{bot:'ShapBot',page:'/',count:16}],bots:true,enabled:false,funnel:[]};
function mount(tab:string,data=report){
    const fn=vi.fn().mockImplementation(async()=>new Response(JSON.stringify(data)));
    vi.stubGlobal('fetch',fn);render(<TooltipProvider><Traffic tab={tab}/></TooltipProvider>);return fn;
}
it('shows consented win rates only for complete reports',async()=>{
 const outcomes={sources:[{channel:'Search',linked:4,confirmed:2,won:1}],rows:[['Search · won',1]],partial:false};
 const data={...report,outcomes};
 mount('analytics',data);fireEvent.click(await screen.findByText('Conversions'));
 expect(screen.getByText('25.0%')).toBeTruthy();cleanup();
 outcomes.partial=true;
 mount('analytics',data);fireEvent.click(await screen.findByText('Conversions'));
 expect(screen.queryByText('25.0%')).toBeNull();expect(screen.getByText('Search')).toBeTruthy();
});
it('reviews one published path and clears stale facts on edits',async()=>{
 const fn=mount('analytics');
 fireEvent.click(await screen.findByText('Intelligence'));
 fn.mockResolvedValueOnce(new Response(JSON.stringify({revision:1,automation:{codes:[],budget:0},log:[],queue:[]})));
 const details=screen.getByText('Review policy & audit').parentElement!;
 details.setAttribute('open','');
 const path=await screen.findByLabelText('Published path');
 fireEvent.change(path,{target:{value:'/ar/'}});
 fn.mockResolvedValueOnce(new Response(JSON.stringify({locale:'ar',title:'دليل',description:'كتب',alternates:['en','ar'],issues:[],checkedAt:new Date().toISOString()})));
 fireEvent.click(screen.getByText('Check page'));
 expect(await screen.findByText('دليل')).toBeTruthy();
 expect(JSON.parse(fn.mock.calls.at(-1)![1].body)).toEqual({action:'audit-page',input:{revision:1,path:'/ar/'}});
 fireEvent.change(path,{target:{value:'/'}});
 expect(screen.queryByText('دليل')).toBeNull();
});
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
    await screen.findByRole('button',{name:'Exclude bots'});
    press('Exclude bots');
    expect(screen.getByText('Unclassified page')).toBeTruthy();
    press('Audience');expect(screen.getByText('Unclassified country')).toBeTruthy();
    press('Acquisition');expect(screen.getByText('Same-site navigation')).toBeTruthy();
    expect(screen.getByText('No bot claim')).toBeTruthy();
    press('Behavior');expect(screen.getByText('Unclassified page')).toBeTruthy();
    press('Crawlers');expect(screen.queryByText('ShapBot')).toBeNull();
    press('Conversions');expect(screen.queryByText('accepted')).toBeNull();
    press('Bots only');expect(screen.queryByText('Page funnel')).toBeNull();
    press('Overview');expect(screen.getByText('ShapBot page')).toBeTruthy();
    expect(fn).toHaveBeenCalledTimes(1);
    press('Refresh');await screen.findByText('ShapBot page');
    press('All traffic');press('Conversions');expect(screen.getByText('accepted')).toBeTruthy();
});

const activity:[string,number][]=[['bots',16],['human',8],['automation',4],['unclassified',3],['diagnostics',1]];
const purposes:[string,number][]=[['training',7],['search',5],['retrieval',3],['mixed',1]];
function bucket(requests:number,segment:[string,number][],purpose:[string,number][]=[],agent='Unclassified'){
    return {requests,views:requests,errors:0,clientErrors:0,limited:0,crawlers:purpose.length?requests:0,
      counts:{segment,purpose,bot:[[agent,requests]],page:[['/'+agent+'/',requests]],country:[['US',requests]]},
      findings:[{code:'test',title:agent+' finding',evidence:requests+' requests',action:'Compare pages.'}]};
}
const detailed={...report,counts:{...report.counts,segment:activity,purpose:purposes},
    segments:{bots:bucket(16,[['bots',16]],purposes,'GPTBot'),remaining:bucket(16,activity.slice(1)),
      human:bucket(8,[['human',8]]),automation:bucket(4,[['automation',4]]),
      diagnostics:bucket(1,[['diagnostics',1]]),unclassified:bucket(3,[['unclassified',3]]),
      training:bucket(7,[['bots',7]],[['training',7]],'GPTBot'),search:bucket(5,[['bots',5]],[['search',5]],'Bingbot'),
      retrieval:bucket(3,[['bots',3]],[['retrieval',3]],'ChatGPT-User'),mixed:bucket(1,[['bots',1]],[['mixed',1]],'Other crawler')}};
const press=(name:string)=>fireEvent.click(screen.getByRole('button',{name}));
const choose=(value:string)=>fireEvent.change(screen.getByLabelText('Activity or bot purpose'),{target:{value}});

it('keeps the request denominator and separates estimates from consent and providers',async()=>{
    const fn=mount('analytics',detailed);
    await screen.findByText('Requests by activity');
    press('Exclude bots');
    expect(screen.getByText('Likely human')).toBeTruthy();
    expect(screen.getByText('Suspected automation')).toBeTruthy();
    expect(screen.queryByText('Bot requests by purpose')).toBeNull();
    choose('automation');
    expect(screen.getByText('Suspected automation · 4 of 32 requests (12.5%)')).toBeTruthy();
    choose('diagnostics');
    expect(screen.getByLabelText('Requests 1')).toBeTruthy();
    choose('unclassified');
    expect(screen.getByText(/older requests without activity signals/)).toBeTruthy();
    choose('human');
    expect(screen.getByText('Likely human · 8 of 32 requests (25.0%)')).toBeTruthy();
    press('Audience');
    expect(screen.getByText('US')).toBeTruthy();
    expect(screen.queryByText(/consented browsers in this sample/)).toBeNull();
    press('Conversions');
    expect(screen.queryByText('Page funnel')).toBeNull();
    expect(screen.queryByText('accepted')).toBeNull();
    expect(screen.queryByText('CRM attribution')).toBeNull();
    press('Providers');
    expect(screen.getByText(/Select All traffic for provider reports/)).toBeTruthy();
    expect(fn).toHaveBeenCalledTimes(1);
});

it('breaks down declared bots by estimated purpose and keeps only selected findings',async()=>{
    mount('analytics',detailed);
    await screen.findByText('Bot requests by purpose');
    press('Bots only');
    press('Crawlers');
    for(const name of ['Model training','Search indexing','User-initiated retrieval','Unknown or mixed']){
        expect(screen.getByText(name)).toBeTruthy();
    }
    choose('training');
    expect(screen.getByLabelText('Requests 7')).toBeTruthy();
    expect(screen.getByText('GPTBot')).toBeTruthy();
    choose('mixed');
    expect(screen.getByText(/historical record lacks a purpose/)).toBeTruthy();
    choose('retrieval');
    expect(screen.getByText('ChatGPT-User')).toBeTruthy();
    choose('search');
    expect(screen.getByText('Bingbot')).toBeTruthy();
    expect(screen.queryByText('Model training')).toBeNull();
    press('Intelligence');
    expect(screen.getByText('Bingbot finding')).toBeTruthy();
    expect(screen.queryByText('Review policy & audit')).toBeNull();
    press('Refresh');
    await screen.findByText('Bingbot finding');
    press('Exclude bots');
    expect(screen.queryByText('Bingbot finding')).toBeNull();
    expect((screen.getByLabelText('Activity or bot purpose') as HTMLSelectElement).value).toBe('');
});

it('shows help without changing scope, restores it on remount and falls back on older hosts',async()=>{
    mount('analytics',detailed);
    const menu=await screen.findByLabelText('Activity or bot purpose');
    const user=userEvent.setup();
    await user.hover(screen.getByLabelText('Exclude bots'));
    expect((await screen.findByRole('tooltip')).textContent).toMatch(/Hide declared bots only/);
    await user.keyboard('{Escape}');
    await waitFor(()=>expect(screen.queryByRole('tooltip')).toBeNull());
    fireEvent.focus(menu);
    expect((await screen.findByRole('tooltip')).textContent).toMatch(/access rules unchanged/);
    fireEvent.keyDown(document,{key:'Escape'});
    await waitFor(()=>expect(screen.queryByRole('tooltip')).toBeNull());
    press('Unknown or mixed');
    expect((await screen.findByRole('tooltip')).textContent).toMatch(/no clear single purpose/);
    expect(screen.getByLabelText('All traffic').getAttribute('aria-pressed')).toBe('true');
    choose('search');
    cleanup();
    mount('analytics',detailed);
    await screen.findByText('/Bingbot/');
    cleanup();
    const legacy={...report,segments:{bots:detailed.segments.bots,remaining:detailed.segments.remaining}};
    mount('analytics',legacy);
    await screen.findByText(/saved filter is unavailable/);
    expect(screen.getByLabelText('Requests 32')).toBeTruthy();
    expect(screen.queryByLabelText('Activity or bot purpose')).toBeNull();
});

it('keeps sampled provider estimates separate from native segments',async()=>{
    const fn=mount('analytics',detailed);
    await screen.findByText('Requests by activity');
    fn.mockResolvedValueOnce(Response.json({host:'example.test',worker:'demo'}));
    press('Providers');
    await screen.findByText(/example.test/);
    expect(screen.getByRole('link',{name:'Connect Google'}).getAttribute('href')).toBe('/frontbase-admin/settings?tab=accounts&report=google&source=analytics');
    expect(screen.queryByText('Load report')).toBeNull();
    fireEvent.change(screen.getByLabelText('Report source'),{target:{value:'inspection'}});
    expect(screen.getByRole('link',{name:'Connect Google'}).getAttribute('href')).toContain('report=google&source=search');
    fireEvent.change(screen.getByLabelText('Report source'),{target:{value:'cloudflare'}});
    expect(screen.getByRole('link',{name:'Manage Cloudflare'}).getAttribute('href')).toContain('report=cloudflare');
    fn.mockResolvedValueOnce(Response.json({scope:'Edge traffic',at:'2026-12-28',note:'Sampled edge estimates. Names and purposes describe the same requests. Group limit reached.',
      rows:[['Bingbot · claimed requests',135],['Search · declared bot requests',135]]}));
    press('Load report');
    await screen.findByText(/Sampled edge estimates.*same requests.*Group limit reached/);
    expect(screen.getByText('Bingbot · claimed requests')).toBeTruthy();
    expect(screen.getByText('Search · declared bot requests')).toBeTruthy();
    expect(screen.getByLabelText('Requests 32')).toBeTruthy();
    choose('search');
    expect(screen.queryByText('Edge traffic')).toBeNull();
    expect(screen.getByLabelText('Requests 5')).toBeTruthy();
    expect(fn).toHaveBeenCalledTimes(3);
});

it('keeps disabled detection, empty samples and partial reports explicit',async()=>{
    const empty={...report,requests:0,crawlers:0,views:0,counts:{...report.counts,bot:[]},bots:false,truncated:true,
      segments:{unclassified:bucket(0,[])}};
    mount('analytics',empty);
    await screen.findByText(/New requests remain unclassified/);
    expect(screen.getByText(/Partial report/)).toBeTruthy();
    choose('unclassified');
    expect(screen.getByText('Unclassified · 0 of 0 requests')).toBeTruthy();
    expect(screen.queryByText(/NaN|Infinity/)).toBeNull();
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
