import React from 'react';
import {render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import {afterEach,it,expect,vi} from 'vitest';
import {TooltipProvider} from '@/components/ui/tooltip';
import {MemberWorkspace} from './MemberWorkspace';

const id='cc09166a-25b2-4bb5-8778-f43e3193af79';
const base='b'.repeat(64), candidate='c'.repeat(64);
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status});
function mount(grants:string) {
    let published=false;
    const api=vi.fn(async (url:string,init:RequestInit={})=>{
        switch(url) {
            case '/api/team/access':return response({grants});
            case '/api/team/pages':return response(init.method==='POST' ? {id} : {pages:[{id,name:'News',slug:'news'}],revision:6});
            case '/api/visitors/summary':return response({from:'2026-01-01',through:'2026-01-07',requests:149,views:145,crawlers:12,errors:0,truncated:true});
            case '/api/project/live-layout/':return response({pointer:{hash:published?candidate:base,generation:published?7:6},pageIds:[id],locales:['en','ar'],availableLocales:['en','ar']});
            case '/api/project/live-layout/prepare/':return response({hash:candidate});
            case '/api/project/live-layout/publish/':published=true;return response({success:true});
            default:throw Error('Unexpected request');
        }
    });
    vi.stubGlobal('fetch',api);
    const logout=vi.fn(async()=>{});
    render(<TooltipProvider><MemberWorkspace email="teammate@example.test" onLogout={logout}/></TooltipProvider>);
    return {api,logout,paths:()=>api.mock.calls.map(call=>call[0])};
}
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

it('reads page names for viewers without loading administrator resources',async()=>{
    const {api,paths,logout}=mount('r');
    await screen.findByText('News');
    expect(paths()).toEqual(['/api/team/access','/api/team/pages']);
    expect(api.mock.calls[0][1]).toMatchObject({credentials:'include',cache:'no-store'});
    expect(screen.queryByText('Edit')).toBeNull();
    expect(screen.queryByText('Review')).toBeNull();
    expect(screen.queryByText('New draft')).toBeNull();
    fireEvent.click(screen.getByText('Sign out'));
    expect(logout).toHaveBeenCalledOnce();
});

it('shows aggregate analytics without requesting pages or visitor histories',async()=>{
    const {paths}=mount('a');
    await screen.findByText('149');
    expect(screen.getByText(/Partial results/)).toBeTruthy();
    expect(paths()).toEqual(['/api/team/access','/api/visitors/summary']);
    expect(screen.queryByText('Pages')).toBeNull();
});

it('uses the private draft endpoint and scoped builder for contributors',async()=>{
    const {api}=mount('rw');
    await screen.findByText('News');
    expect(screen.getByText('Edit').getAttribute('href')).toBe('/builder/edit/'+id);
    expect(screen.queryByText('Review')).toBeNull();
    fireEvent.click(screen.getByText('New draft'));
    fireEvent.change(screen.getByLabelText('Page name'),{target:{value:'Test page'}});
    fireEvent.change(screen.getByLabelText('URL slug'),{target:{value:'test-page'}});
    const create=screen.getByText('Create private draft');
    expect(create.closest('form')?.checkValidity()).toBe(true);
    fireEvent.click(create);
    await screen.findByText(/Private draft created/);
    expect(api.mock.calls[2][0]).toBe('/api/team/pages');
    expect(api.mock.calls[2][1]).toMatchObject({method:'POST',body:JSON.stringify({name:'Test page',slug:'test-page'})});
});

it('prepares a scoped review and requires confirmation before publishing the exact hash',async()=>{
    const {api,paths}=mount('rwpa');
    await screen.findByText('149');
    fireEvent.click(screen.getByText('Review'));
    const iframe=await screen.findByTitle('Saved layout preview');
    expect(iframe.getAttribute('sandbox')).toBe('');
    expect(iframe.getAttribute('src')).toContain(candidate);
    const payload=(path:string)=>JSON.parse(String(api.mock.calls.find(c=>c[0]===path)?.[1]?.body));
    expect(payload('/api/project/live-layout/prepare/')).toEqual({pageIds:[id],locales:['en','ar'],expectedConfigurationRevision:6,baseHash:base});
    const publish=screen.getByRole('button',{name:'Publish layout'});
    expect(publish.hasAttribute('disabled')).toBe(true);
    expect(paths()).not.toContain('/api/project/live-layout/publish/');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(publish);
    await screen.findByText('Layout published.');
    expect(payload('/api/project/live-layout/publish/')).toEqual({hash:candidate,expected:{hash:base,generation:6}});
});

it('fails closed on unsupported grants and discards stale rows when access ends',async()=>{
    const {api}=mount('r');
    await screen.findByText('News');
    api.mockResolvedValueOnce(response({grants:'admin'}));
    fireEvent.click(screen.getByText('Refresh'));
    await waitFor(()=>expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.queryByText('News')).toBeNull();
    expect(api).toHaveBeenCalledTimes(3);
});
