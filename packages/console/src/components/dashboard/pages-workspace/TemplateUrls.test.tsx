import userEvent from '@testing-library/user-event';
import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {vi,describe,it,expect,beforeEach} from 'vitest';
import {TemplateUrls} from './TemplateUrls';
import {emptyTemplatePolicy} from '@frontbase/edge-core/template-policy';
vi.mock('@/components/dashboard/settings/shared/SiteConfigurationForm',()=>({SiteConfigurationForm:({identityRole,onDirtyChange}:any)=><div><span>Source role: {identityRole}</span><button onClick={()=>onDirtyChange(true)}>Change URL field</button></div>}));
vi.mock('@/hooks/data/useRecordFields',()=>({useRecordFields:()=>({fields:[{name:'tuition'},{name:'institutions.title'}]})}));
vi.mock('@/hooks/useVariables',()=>({useVariables:()=>({detailColumns:{program:['program_note']}})}));
vi.mock('@/components/builder/VariableInput',()=>({VariableInput:({value,onChange,ariaLabel,recordColumns}:any)=><input aria-label={ariaLabel} data-record-columns={recordColumns.join(',')} value={value} onChange={e=>onChange(e.target.value)}/>}));
const data={pageId:'program',name:'Program detail',role:'program',revision:'a'.repeat(64),policy:emptyTemplatePolicy(),locale:'en',records:[{identity:'programs:1',id:1,title:'Psychology',path:'/psychology/'}],columns:['id','title']};
const publication={pointer:null,pageIds:[],locales:['en','ar'],availableLocales:['en','ar']};
beforeEach(()=>{vi.stubGlobal('fetch',vi.fn(async(url:string,options?:any)=>new Response(JSON.stringify(options?.method==='POST'?{title:'Resolved title',description:'Resolved description',canonical:'https://public.test/psychology/'}:url==='/api/project/live-layout/'?publication:options?.method==='PUT'?{...data,revision:'b'.repeat(64),policy:JSON.parse(options.body).policy}:data))));});
describe('clean template URLs editor',()=>{
    it('opens record setup before publication and guards unsaved fields on exit',async()=>{
        vi.stubGlobal('fetch',vi.fn(async(url:string)=>new Response(JSON.stringify(url.includes('translation-generation')?{}:{...data,records:[]}))));
        const onClose=vi.fn(),confirm=vi.fn(()=>false);vi.stubGlobal('confirm',confirm);
        render(<TemplateUrls pageId="program" name="Program detail" initialSection="source" onClose={onClose} onSaved={()=>{}} design={()=>{}}/>);
        await screen.findByText('Source role: program');fireEvent.click(screen.getByRole('button',{name:'Change URL field'}));
        fireEvent.click(screen.getByRole('button',{name:'Record source & URLs'}));expect(confirm).toHaveBeenCalled();expect(screen.getByText('Source role: program')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button',{name:'Close',exact:true}));expect(onClose).not.toHaveBeenCalled();
        confirm.mockReturnValue(true);fireEvent.click(screen.getByRole('button',{name:'Close',exact:true}));expect(onClose).toHaveBeenCalledOnce();
        expect(vi.mocked(fetch).mock.calls.every(([,options])=>!options?.method)).toBe(true);
    });
    it('opens focused record sections, saves Arabic overrides separately and preserves defaults',async()=>{
        render(<TemplateUrls pageId="program" name="Program detail" onClose={()=>{}} onSaved={()=>{}} design={()=>{}}/>);
        fireEvent.click(await screen.findByRole('button',{name:/Psychology/}));
        expect(screen.queryByLabelText('SEO title')).not.toBeInTheDocument();
        await screen.findByRole('option',{name:'ar'});
        fireEvent.change(screen.getByLabelText('Editing language'),{target:{value:'ar'}});await userEvent.click(screen.getByRole('tab',{name:'SEO'}));
        expect(await screen.findByLabelText('SEO title')).toHaveAttribute('data-record-columns','id,title,tuition,institutions.title,columns.program_note');
        fireEvent.change(await screen.findByLabelText('SEO title'),{target:{value:'{{ record.title }} · الدراسة'}});
        fireEvent.click(screen.getByRole('button',{name:'Save settings'}));
        await waitFor(()=>expect(vi.mocked(fetch).mock.calls.some(([,options])=>options?.method==='PUT')).toBe(true));
        const payload=JSON.parse(String(vi.mocked(fetch).mock.calls.find(([,options])=>options?.method==='PUT')![1]!.body));
        expect(payload.policy.defaults).toEqual({values:{}});expect(payload.policy.overrides['programs:1'].locales.ar.title).toContain('الدراسة');expect(payload.revision).toBe(data.revision);
    });
    it('saves localized structured data as a template default from Multiple URLs',async()=>{
        render(<TemplateUrls pageId="program" name="Program detail" onClose={()=>{}} onSaved={()=>{}} design={()=>{}}/>);
        await userEvent.click(await screen.findByRole('button',{name:'Template defaults'}));
        await screen.findByRole('option',{name:'ar'});
        fireEvent.change(screen.getByLabelText('Editing language'),{target:{value:'ar'}});
        await userEvent.click(screen.getByText('Structured data',{exact:true}));
        await userEvent.selectOptions(screen.getByLabelText('What does this page describe?'),'EducationalOccupationalProgram');
        const name=screen.getByLabelText('Name',{exact:true});
        expect(name).toHaveAttribute('data-record-columns',expect.stringContaining('columns.program_note'));
        fireEvent.change(name,{target:{value:'{{ record.title }}'}});
        await userEvent.click(screen.getByRole('button',{name:'Save settings'}));
        await waitFor(()=>expect(vi.mocked(fetch).mock.calls.some(([,options])=>options?.method==='PUT')).toBe(true));
        const payload=JSON.parse(String(vi.mocked(fetch).mock.calls.find(([,options])=>options?.method==='PUT')![1]!.body));
        expect(payload.policy.defaults).toEqual({values:{},locales:{ar:{entityType:'EducationalOccupationalProgram',entityName:'{{ record.title }}'}}});
        expect(payload.policy.overrides).toEqual({});
    });
    it('shows revision conflicts without discarding the local draft',async()=>{
        vi.stubGlobal('fetch',vi.fn(async(url:string,options?:any)=>new Response(JSON.stringify(options?.method==='PUT'?{detail:'Template changed. Reload before saving.'}:url.includes('translation-generation')?{}:data),{status:options?.method==='PUT'?409:200})));
        render(<TemplateUrls pageId="program" name="Program detail" onClose={()=>{}} onSaved={()=>{}} design={()=>{}}/>);
        fireEvent.click(await screen.findByRole('button',{name:'Template defaults'}));fireEvent.change(await screen.findByLabelText('SEO title'),{target:{value:'My draft'}});fireEvent.click(screen.getByRole('button',{name:'Save settings'}));
        expect(await screen.findByRole('alert')).toHaveTextContent('Template changed');expect(screen.getByLabelText('SEO title')).toHaveValue('My draft');
    });
    it('resolves an explicit preview without saving the draft',async()=>{
        render(<TemplateUrls pageId="program" name="Program detail" onClose={()=>{}} onSaved={()=>{}} design={()=>{}}/>);
        fireEvent.click(await screen.findByRole('button',{name:/Psychology/}));await userEvent.click(screen.getByRole('tab',{name:'SEO'}));
        fireEvent.click(screen.getByText('Search preview'));fireEvent.click(screen.getByRole('button',{name:'Update preview'}));
        expect(await screen.findByText('Resolved title')).toBeInTheDocument();expect(vi.mocked(fetch).mock.calls.some(([,options])=>options?.method==='PUT')).toBe(false);
    });
    it('adds a live-record exception through the existing draft save',async()=>{
        vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>new Response(JSON.stringify(
            url.includes('/live-layout/records/')?{records:[{id:'31',title:'New program',path:'/college/new-program/'}],nextOffset:null}:
            url.includes('translation-generation')?{}:options?.method==='PUT'?{...data,revision:'b'.repeat(64),policy:JSON.parse(String(options.body)).policy}:{...data,records:[]},
        ))));
        render(<TemplateUrls pageId="program" name="Program detail" liveRecords onClose={()=>{}} onSaved={()=>{}} design={()=>{}}/>);
        await userEvent.click(await screen.findByRole('button',{name:'Exceptions (0)'}));
        await userEvent.click(screen.getByRole('button',{name:'Add exception'}));
        await userEvent.click(await screen.findByRole('button',{name:/New program/}));
        fireEvent.change(screen.getByLabelText('Notice text'),{target:{value:'Applications closed'}});
        await userEvent.click(screen.getByRole('button',{name:'Save settings'}));
        await screen.findByRole('button',{name:'Exceptions (1)'});
        await userEvent.click(screen.getByRole('button',{name:'Exceptions (1)'}));
        expect(await screen.findByRole('button',{name:/New program/})).toBeInTheDocument();
        const writes=vi.mocked(fetch).mock.calls.filter(([,options])=>options?.method==='PUT');
        expect(writes).toHaveLength(1);
        expect(JSON.parse(String(writes[0][1]?.body)).policy.overrides).toEqual({'programs:31':{values:{notice:'Applications closed'}}});
    });

});
