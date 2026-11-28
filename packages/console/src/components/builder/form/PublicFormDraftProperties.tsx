import React, { useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';
import { createPublicFormDraft, publicFormDraftSchema, listCounts, type PublicFormDraft } from '@frontbase/edge-core';
import { Button } from '@/components/ui/button';
import { VariableInput } from '@/components/builder/VariableInput';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useBuilderStore } from '@/stores/builder';
import { attachFieldOrdering, moveFormField } from './fieldOrdering';

type Field = PublicFormDraft['fields'][number];
const types = {text:'Text',email:'Email',tel:'Phone',textarea:'Long text',consent:'Consent checkbox',choice:'Single or multi select',number:'Number',date:'Date',hidden:'Hidden',checkbox:'Checkbox',switch:'Switch'};
function FieldDetails({form,initial,isNew,close,save}:{form:PublicFormDraft;initial:Field;isNew:boolean;close():void;save(fields:Field[]):void}) {
    const [field,set] = useState(initial);
    const index = form.fields.findIndex(item => item.name === field.name);
    const layout = useBuilderStore(state=>state.pages?.find(p=>p.id===state.currentPageId)?.layoutData);
    const lists=listCounts(layout?.content??[]);
    const kind = field.choices || field.listId ? 'choice' : field.type;
    const patch = (changes: Partial<Field>) => set(current=>({...current,...changes}));
    const changed = isNew ? [...form.fields,field] : form.fields.map(item=>item.name===field.name?field:item);
    const valid = publicFormDraftSchema.safeParse({...form,fields:changed});
    const limit = field.type==='textarea' ? 2000 : 254;
    return <Dialog open onOpenChange={open=>{if(!open)close();}}><DialogContent aria-describedby={undefined} className="max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{isNew?'Add field':'Field details'}</DialogTitle></DialogHeader>
        <label>Field key<Input disabled={!isNew} value={field.name} maxLength={48} onChange={e=>patch({name:e.target.value})}/></label>
        <label>Label<VariableInput ariaLabel="Label" value={field.label} onChange={label=>patch({label})}/></label>
        <details><summary>Help text, placeholder and default</summary>
            {(['hint','placeholder','defaultValue'] as const).map((key,i)=><label key={key}>{['Help text','Placeholder','Default value'][i]}<VariableInput value={field[key]??''} onChange={value=>patch({[key]:value||undefined})}/></label>)}
        </details>
        <label>Field type<select className="block w-full" value={kind} onChange={e=>{
            const next=e.target.value as keyof typeof types;
            patch({type:next==='choice'?'text':next,choices:next==='choice'?['Option 1']:undefined,listId:undefined,other:undefined,multiple:undefined,presentation:undefined,minValue:undefined,maxValue:undefined,minLength:undefined,maxLength:undefined});
        }}>{Object.entries(types).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        {kind==='choice' && <>
            <label>Selection<select className="block w-full" value={field.presentation==='radio'?'radio':field.multiple?'multiple':'single'} onChange={e=>patch({multiple:e.target.value==='multiple'||undefined,presentation:e.target.value==='radio'?'radio':undefined})}><option value="single">Single select</option><option value="multiple">Multi select</option><option value="radio">Radio group</option></select></label>
            <label>Choices from<select className="block w-full" value={field.listId??''} onChange={e=>patch(e.target.value?{listId:e.target.value,choices:undefined}:{listId:undefined,choices:['Option 1']})}><option value="">Manual choices</option>{lists.map(list=><option key={list.id} value={list.id}>{list.label}</option>)}{field.listId && !lists.some(list=>list.id===field.listId) && <option value={field.listId}>Unavailable list</option>}</select></label>
            <label><input type="checkbox" checked={!!field.other} onChange={e=>patch({other:e.target.checked?{label:'Other',prompt:'Please specify'}:undefined})}/> Allow Other</label>
            {field.other && <><label>Other option label<Input value={field.other.label} onChange={e=>patch({other:{...field.other!,label:e.target.value}})}/></label><label>Other response prompt<Input value={field.other.prompt} onChange={e=>patch({other:{...field.other!,prompt:e.target.value}})}/></label></>}
        </>}
        {field.choices && <label>Choices (one per line)<textarea className="block w-full" value={field.choices.join('\n')} onChange={e=>patch({choices:e.target.value.split('\n')})}/></label>}
        <label>Width<select className="block w-full" value={field.width??'full'} onChange={e=>patch({width:e.target.value as Field['width']})}><option value="full">Full width</option><option value="half">Half width</option></select></label>
        {!isNew && <div className="flex gap-2" aria-label="Field order">
            {([-1,1] as const).map(step=><Button key={step} variant="outline" disabled={!valid.success || !form.fields[index+step]} onClick={()=>{
                const destination=form.fields[index+step];
                if(destination)save(moveFormField({...form,fields:changed},field.name,destination.name).fields);
            }}>{step===-1?'Move earlier':'Move later'}</Button>)}
        </div>}
        <fieldset className="space-y-2"><legend>Validation</legend>
            <label className="flex items-center gap-2"><input type="checkbox" checked={field.required} onChange={e=>patch({required:e.target.checked})}/>Required</label>
            {field.type==='number' && <div className="grid grid-cols-2 gap-2">{(['minValue','maxValue'] as const).map(k=><label key={k}>{k==='minValue'?'Minimum value':'Maximum value'}<Input type="number" value={field[k]??''} onChange={e=>patch({[k]:e.target.value===''?undefined:Number(e.target.value)})}/></label>)}</div>}
            {field.type==='email' && <p className="text-sm">Requires a valid email address.</p>}
            {['text','email','tel','textarea'].includes(field.type) && kind!=='choice' && <div className="grid grid-cols-2 gap-2">{(['minLength','maxLength'] as const).map(key=><label key={key}>{key==='minLength'?'Minimum length':'Maximum length'}<Input type="number" min={1} max={limit} placeholder={key==='minLength'?'Optional':String(limit)} value={field[key]??''} onChange={e=>patch({[key]:e.target.value===''?undefined:Number(e.target.value)})}/></label>)}</div>}
        </fieldset>
        {!valid.success && <p role="status">{valid.error.issues[0]?.message}</p>}
        <div className="flex flex-wrap gap-2">
            {!isNew && <Button variant="outline" disabled={form.fields.length===1} onClick={()=>save(form.fields.filter(item=>item.name!==field.name))}>Remove field</Button>}
            <Button variant="outline" onClick={close}>Cancel</Button>
            <Button disabled={!valid.success || (!isNew && index<0)} onClick={()=>save(changed)}>Save field</Button>
        </div>
    </DialogContent></Dialog>;
}

export function PublicFormDraftProperties({value,formId,onChange}:{value:unknown;formId?:string;onChange(value:PublicFormDraft):void}) {
    const parsed = publicFormDraftSchema.safeParse(value);
    const [form,setForm] = useState<PublicFormDraft|null>(()=>parsed.success?parsed.data:null);
    const [selected,select] = useState<Field|null>(null);
    const [adding,setAdding] = useState(false);
    const focused = useBuilderStore(s=>s.focusedField);
    const list = useRef<HTMLDivElement>(null);
    useEffect(()=>{const next=publicFormDraftSchema.safeParse(value);if(next.success)setForm(next.data);},[value]);
    function change(next:PublicFormDraft){setForm(next);onChange(next);}
    useEffect(()=>{
        if (!form || !focused || focused.componentId!==formId) return;
        const item=form.fields.find(f=>f.name===focused.fieldName);
        if(item){setAdding(false);select(item);}
        useBuilderStore.getState().setFocusedField(null);
    },[focused,form,formId]);
    useEffect(()=>{
        if(!list.current || !form)return;
        return attachFieldOrdering(list.current,(from,to)=>{const next=moveFormField(form,from,to);if(next!==form)change(next);});
    },[form,onChange]);
    if(!form)return <><p>Form configuration needs review. Existing values have been preserved.</p><Button onClick={()=>change(createPublicFormDraft())}>Replace with draft defaults</Button></>;
    return <div className="space-y-3">
        <label>Form title<Input value={form.title} maxLength={160} onChange={e=>change({...form,title:e.target.value})}/></label>
        <label>Button label<Input value={form.submitLabel} maxLength={80} onChange={e=>change({...form,submitLabel:e.target.value})}/></label>
        <label>Button alignment<select className="block w-full" value={form.submitAlign??'start'} onChange={e=>change({...form,submitAlign:e.target.value as PublicFormDraft['submitAlign']})}><option value="start">Start</option><option value="center">Center</option><option value="end">End</option></select></label>
        {!parsed.success && <p role="status">Complete all labels before previewing this form.</p>}
        <div className="flex items-center justify-between"><h3 className="font-medium">Fields · {form.fields.filter(f=>f.included!==false).length}/{form.fields.length}</h3><label><input type="checkbox" ref={el=>{if(el)el.indeterminate=form.fields.some(f=>f.included===false)&&form.fields.some(f=>f.included!==false);}} checked={form.fields.every(f=>f.included!==false)} onChange={e=>change({...form,fields:form.fields.map(f=>({...f,included:e.target.checked}))})}/> Enable all</label></div>
        <div ref={list} className="divide-y rounded border">{form.fields.map(item=><div key={item.name} data-form-field={item.name} className="flex items-center gap-1 p-1">
            <button type="button" data-field-grip="" aria-label={'Move '+item.label+' with up or down arrow'} className="touch-none cursor-grab p-1"><GripVertical size={16}/></button>
            <input type="checkbox" aria-label={'Include '+item.label} checked={item.included!==false} onChange={e=>change({...form,fields:form.fields.map(f=>f.name===item.name?{...f,included:e.target.checked}:f)})}/>
            <button type="button" className="flex min-w-0 flex-1 items-center justify-between gap-2 text-start" onClick={()=>{setAdding(false);select(item);}}>
                <span className="truncate">{item.label}{item.required?' *':''}</span>
                <small className="shrink-0 text-muted-foreground">{item.width==='half'?'½ · ':''}{types[item.choices||item.listId?'choice':item.type]}</small>
            </button>
        </div>)}</div>
        <Button variant="outline" disabled={form.fields.length>=24} onClick={()=>{let n=1;while(form.fields.some(f=>f.name==='field_'+n))n++;setAdding(true);select({name:'field_'+n,label:'New field',type:'text',required:false});}}>Add field</Button>
        {selected && <FieldDetails key={selected.name} form={form} initial={selected} isNew={adding} close={()=>select(null)} save={fields=>{change({...form,fields});select(null);}}/>}
    </div>;
}
