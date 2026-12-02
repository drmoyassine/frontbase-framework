import React, { useState } from 'react';
import { it, expect, afterEach, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as testingRender, screen, fireEvent, cleanup } from '@testing-library/react';
import { createApplicationForm, createConsultationForm, createInquiryForm, createPublicFormDraft } from '@frontbase/edge-core';
const ids = vi.hoisted(()=>({workflow:'004703a5-43b7-47fe-8390-2fc85c33ed02', version:'cec63a00-c0f6-40c5-a512-112234567890'}));
vi.mock('@/stores/actions',()=>({
    useWorkflowDrafts:()=>({data:{drafts:[{id:ids.workflow,name:'CRM follow-up',is_active:true,is_published:true},{id:'draft',name:'Draft workflow',is_active:true,is_published:false}]}}),
    useWorkflowVersions:()=>({data:{data:[{id:ids.version,versionNumber:2,label:'Follow-up'}]}}),
}));
import {FormSubmitActions} from './FormSubmitActions';
import { PublicFormDraftProperties } from './PublicFormDraftProperties';
import { FormPropertiesPanel } from './FormPropertiesPanel';
import { useBuilderStore } from '@/stores/builder';
const render = (element: React.ReactElement) => testingRender(<QueryClientProvider client={new QueryClient()}>{element}</QueryClientProvider>);
afterEach(cleanup);
it('edits the on-screen confirmation in Options and retains the workflow pin',()=>{
    const workflow={id:ids.workflow,versionId:ids.version};
    const inquiry=createInquiryForm();
    const form={...inquiry,submission:{...inquiry.submission!,workflow}};
    const update=vi.fn();
    const panel=(activeTab:string)=><FormPropertiesPanel activeTab={activeTab} componentId="fixture"
        type="Form" props={{publicFormDraft:form}} updateComponentProp={update}/>;
    const view=render(panel('options'));
    fireEvent.change(screen.getByLabelText('On-screen confirmation'),{target:{value:'Your inquiry has been received.'}});
    expect(update).toHaveBeenCalledWith('publicFormDraft',expect.objectContaining({
        submission:expect.objectContaining({receiptMessage:'Your inquiry has been received.',workflow}),
    }));
    view.rerender(<QueryClientProvider client={new QueryClient()}>{panel('actions')}</QueryClientProvider>);
    expect(screen.queryByLabelText('On-screen confirmation')).toBeNull();
    expect(screen.getByText(/Run workflow · CRM follow-up/)).toBeTruthy();
});
it('opens either native preset from a normal Form and restores its draft when switching back',()=>{
    const update=vi.spyOn(useBuilderStore.getState(),'updateComponent').mockImplementation(()=>{});
    try{
        const Panel=(props:Record<string,unknown>)=><QueryClientProvider client={new QueryClient()}>
            <FormPropertiesPanel activeTab="general" componentId="fixture" type="Form" props={props} updateComponentProp={()=>{}}/>
        </QueryClientProvider>;
        const first=testingRender(<Panel/>);
        fireEvent.change(screen.getByLabelText('Form Mode'),{target:{value:'custom'}});
        first.rerender(<Panel publicFormDraft={update.mock.lastCall?.[1].publicFormDraft}/>);
        fireEvent.change(screen.getByLabelText('Form preset'),{target:{value:'application'}});
        const application=update.mock.lastCall?.[1].publicFormDraft;
        expect(application.submission.kind).toBe('application');
        application.title='Saved custom application';
        first.rerender(<Panel publicFormDraft={application}/>);
        fireEvent.change(screen.getByLabelText('Form preset'),{target:{value:'appointment'}});
        const change=update.mock.lastCall?.[1];
        expect(change.publicFormDraft.submission.kind).toBe('appointment');
        expect(change.savedApplicationForm.title).toBe('Saved custom application');
        first.rerender(<Panel publicFormDraft={change.publicFormDraft} savedApplicationForm={change.savedApplicationForm}/>);
        fireEvent.change(screen.getByLabelText('Form preset'),{target:{value:'application'}});
        expect(update.mock.lastCall?.[1].publicFormDraft.title).toBe('Saved custom application');
    }finally{update.mockRestore();}
});
it('authors appointment hours and duration in the existing field dialog',()=>{
    const form=createConsultationForm(),change=vi.fn();
    render(<PublicFormDraftProperties value={form} onChange={change}/>);
    fireEvent.click(screen.getByRole('button',{name:/^Appointment \*/}));
    fireEvent.change(screen.getByLabelText('Schedule time zone'),{target:{value:'Asia/Kuwait'}});
    fireEvent.change(screen.getByLabelText('Duration (minutes)'),{target:{value:'45'}});
    fireEvent.click(screen.getAllByRole('button',{name:'Add hours',hidden:true})[0]!);
    fireEvent.click(screen.getByRole('button',{name:'Save field'}));
    expect(change.mock.lastCall[0].fields[0].appointment).toMatchObject({
        timeZone:'Asia/Kuwait',duration:45,weekly:[[{start:'09:00',end:'12:00'}],[],[],[],[],[],[]],
    });
});
it('keeps native application upload settings and the ordered vocabulary editable',()=>{
    const form=createApplicationForm(),change=vi.fn();
    render(<PublicFormDraftProperties value={form} onChange={change}/>);
    fireEvent.click(screen.getByRole('button',{name:/^Upload documents/}));
    fireEvent.change(screen.getByLabelText('Maximum files'),{target:{value:'3'}});
    fireEvent.click(screen.getByLabelText('.png'));
    fireEvent.click(screen.getByRole('button',{name:'Save field'}));
    const upload=change.mock.lastCall[0].fields[1].upload;
    expect(upload.maxFiles).toBe(3);
    expect(upload.extensions).toEqual(['pdf','jpg','jpeg']);
    expect(upload.details[0].choices[0].label).toBe('International Passport');
    expect(upload.details[0].choices.at(-1).label).toBe('Other');
});
it('maps stable inquiry keys and pins only an explicitly selected workflow version',()=>{
    const changed=vi.fn();
    function Editor(){const [value,set]=useState(createInquiryForm());const edit=(next:typeof value)=>{changed(next);set(next);};return <><PublicFormDraftProperties value={value} onChange={edit}/><FormSubmitActions value={value} onChange={edit}/></>;}
    render(<Editor/>);
    expect(screen.getByDisplayValue('Submit inquiry')).toBeInTheDocument();
    expect(screen.queryByText('Draft workflow')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Add Action'}));
    fireEvent.change(screen.getByLabelText('Workflow',{exact:true}),{target:{value:ids.workflow}});
    fireEvent.change(screen.getByLabelText('Workflow version'),{target:{value:ids.version}});
    fireEvent.click(screen.getByRole('button',{name:'Save action'}));
    fireEvent.click(screen.getByRole('button',{name:/^Email \*/}));
    fireEvent.change(screen.getByLabelText('Label',{exact:true}),{target:{value:'Your email address'}});
    fireEvent.click(screen.getByRole('button',{name:'Save field'}));
    expect(changed.mock.lastCall[0].fields[2]).toMatchObject({name:'email',label:'Your email address'});
    expect(changed.mock.lastCall[0].submission.workflow).toEqual({id:ids.workflow,versionId:ids.version});
    fireEvent.click(screen.getByRole('button',{name:'Edit action'}));
    fireEvent.click(screen.getByRole('button',{name:'Remove action'}));
    expect(changed.mock.lastCall[0].submission.workflow).toBeUndefined();
});
it('allows editing empty intermediate labels, adding consent and removing fields without code', () => {
    const changed = vi.fn();
    function Editor() { const [value,setValue]=useState(createPublicFormDraft()); return <PublicFormDraftProperties value={value} onChange={next=>{setValue(next);changed(next);}}/>; }
    render(<Editor/>);
    fireEvent.change(screen.getByLabelText('Form title'), { target:{value:''} });
    expect(screen.getByLabelText('Form title')).toHaveValue('');
    expect(screen.getByRole('status')).toHaveTextContent('Complete all labels');
    fireEvent.change(screen.getByLabelText('Form title'), { target:{value:'Start your application'} });
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Add field'}));
    fireEvent.change(screen.getByLabelText('Label',{exact:true}), {target:{value:'Please contact me about my application'}});
    fireEvent.change(screen.getByLabelText('Field type'), {target:{value:'consent'}});
    fireEvent.click(screen.getByLabelText('Required'));
    fireEvent.click(screen.getByRole('button',{name:'Save field'}));
    expect(changed.mock.lastCall[0].fields[5]).toMatchObject({name:'field_1',type:'consent',required:true});
    fireEvent.click(screen.getByRole('button',{name:/^Please contact me/}));
    fireEvent.click(screen.getByRole('button',{name:'Remove field'}));
    expect(changed.mock.lastCall[0].fields).toHaveLength(5);
});
it('preserves malformed configuration until an explicit replacement', () => {
    const update=vi.fn(); render(<PublicFormDraftProperties value={{bad:'retain'}} onChange={update}/>);
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Replace with draft defaults'}));
    expect(update).toHaveBeenCalledWith(createPublicFormDraft());
});

it('edits width and validation and reorders by stable workflow keys',()=>{
    const initial=createInquiryForm(), changed=vi.fn();
    function Editor(){const [form,set]=useState(initial);return <PublicFormDraftProperties value={form} onChange={next=>{set(next);changed(next);}}/>;}
    render(<Editor/>);
    fireEvent.click(screen.getByRole('button',{name:/^First name/}));
    fireEvent.change(screen.getByLabelText('Width'),{target:{value:'half'}});
    fireEvent.change(screen.getByLabelText('Minimum length'),{target:{value:'2'}});
    fireEvent.click(screen.getByRole('button',{name:'Save field'}));
    fireEvent.keyDown(screen.getByRole('button',{name:'Move First name with up or down arrow'}),{key:'ArrowDown'});
    expect(changed.mock.lastCall[0].fields.slice(0,2).map(f=>f.name)).toEqual(['last_name','first_name']);
    expect(changed.mock.lastCall[0].fields[1]).toMatchObject({width:'half',minLength:2});
});
it('canceling a workflow edit leaves the saved pin intact',()=>{
    const form=createInquiryForm(),change=vi.fn();
    form.submission!.workflow={id:ids.workflow,versionId:ids.version};
    render(<FormSubmitActions value={form} onChange={change}/>);
    fireEvent.click(screen.getByRole('button',{name:'Edit action'}));
    fireEvent.change(screen.getByLabelText('Workflow',{exact:true}),{target:{value:''}});
    fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByText(/Run workflow · CRM follow-up · v2/)).toBeInTheDocument();
});
import { FieldSettingsPopover } from './FieldSettingsPopover';

it('opens the same field dialog for a database column and saves only on confirmation',()=>{
    const change=vi.fn();
    render(<FieldSettingsPopover fieldName="last_name" settings={{type:'text',validation:{min:2},custom:'preserve'}} defaultRequired onSave={change}><span>Last name</span></FieldSettingsPopover>);
    fireEvent.click(screen.getByRole('button',{name:'Last name'}));
    expect(screen.getByRole('dialog',{name:'Field details'})).toBeInTheDocument();
    expect(screen.getByLabelText('Required')).toBeChecked();
    fireEvent.change(screen.getByRole('textbox',{name:'Label',exact:true}),{target:{value:'Family name'}});
    fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
    expect(change).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Last name'}));
    fireEvent.change(screen.getByLabelText('Width'),{target:{value:'half'}});
    fireEvent.click(screen.getByRole('button',{name:'Save field'}));
    expect(change).toHaveBeenCalledWith(expect.objectContaining({label:'last_name',width:'half',custom:'preserve',validation:{min:2,required:true}}));
});
