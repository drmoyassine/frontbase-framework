import React, { useState } from 'react';
import { it, expect, afterEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { createInquiryForm } from '@frontbase/edge-core';
import { OfflineDraftSettings } from './OfflineDraftSettings';

const id = '4ff7efce-0476-45b6-9a88-31e0cd737770';
vi.mock('@/hooks/useEdgeInfrastructure',()=>({useEdgeEngines:()=>({data:[{id:'local',is_system:true,is_active:true}]})}));
vi.mock('@/components/agent/workspaceModels',()=>({modelRequest:async (url:string)=>{
    expect(url).toBe('/api/edge-engines/local/agent-profiles');
    return {profiles:[{id,name:'Visitor'}]};
}}));
afterEach(cleanup);
it('requires explicit fields and clears the selection on opt-out',async()=>{
    const change=vi.fn();
    function Panel(){
        const [form,setForm] = useState(createInquiryForm);
        return <OfflineDraftSettings form={form} change={next=>{change(next);setForm(next);}}/>;
    }
    render(<QueryClientProvider client={new QueryClient()}><Panel/></QueryClientProvider>);
    fireEvent.click(screen.getByText('Save for later'));
    await screen.findByText('Visitor');
    const profile = screen.getByLabelText('Visitor profile');
    fireEvent.change(profile,{target:{value:id}});
    expect(change).not.toHaveBeenCalled();
    expect(screen.queryByText('Phone number')).toBeNull();
    expect(screen.queryByText('I agree to be contacted about this inquiry.')).toBeNull();
    fireEvent.click(screen.getByLabelText('How can we help?'));
    expect(change.mock.lastCall![0].offlineDraft).toEqual({profileId:id,fields:['message']});
    fireEvent.change(screen.getByLabelText(/Delivery/),{target:{value:'inbox'}});
    expect(change.mock.lastCall![0].offlineDraft).toEqual({profileId:id,fields:['message'],inboxOnly:true});
    fireEvent.change(profile,{target:{value:''}});
    expect(change.mock.lastCall![0].offlineDraft).toBeUndefined();
    expect(screen.queryByLabelText('How can we help?')).toBeNull();
});
