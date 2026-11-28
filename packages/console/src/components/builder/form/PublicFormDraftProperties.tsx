import React, { useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';
import { createPublicFormDraft, publicFormDraftSchema, type PublicFormDraft } from '@frontbase/edge-core';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useBuilderStore } from '@/stores/builder';
import { attachFieldOrdering, moveFormField } from './fieldOrdering';

type Field = PublicFormDraft['fields'][number];
const types = {text:'Text',email:'Email',tel:'Phone',textarea:'Long text',consent:'Consent checkbox',choice:'Choice list'};
function FieldDetails({form,initial,isNew,close,save}:{form:PublicFormDraft;initial:Field;isNew:boolean;close():void;save(fields:Field[]):void}) {
    const [field,set] = useState(initial);
    const index = form.fields.findIndex(item => item.name === field.name);
    const kind = field.choices ? 'choice' : field.type;
    const patch = (changes: Partial<Field>) => set(current=>({...current,...changes}));
    const changed = isNew ? [...form.fields,field] : form.fields.map(item=>item.name===field.name?field:item);
    const valid = publicFormDraftSchema.safeParse({...form,fields:changed});
    const limit = field.type==='textarea' ? 2000 : 254;
    return <Dialog open onOpenChange={open=>{if(!open)close();}}><DialogContent aria-describedby={undefined} className="max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{isNew?'Add field':'Field details'}</DialogTitle></DialogHeader>
        <label>Label<Input value={field.label} maxLength={160} onChange={e=>patch({label:e.target.value})}/></label>
        <label>Field type<select className="block w-full" value={kind} onChange={e=>{
            const next=e.target.value as keyof typeof types;
            patch({type:next==='choice'?'text':next,choices:next==='choice'?['Option 1']:undefined,minLength:undefined,maxLength:undefined});
        }}>{Object.entries(types).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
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
            {field.type==='email' && <p className="text-sm">Requires a valid email address.</p>}
            {field.type!=='consent' && !field.choices && <div className="grid grid-cols-2 gap-2">{(['minLength','maxLength'] as const).map(key=><label key={key}>{key==='minLength'?'Minimum length':'Maximum length'}<Input type="number" min={1} max={limit} placeholder={key==='minLength'?'Optional':String(limit)} value={field[key]??''} onChange={e=>patch({[key]:e.target.value===''?undefined:Number(e.target.value)})}/></label>)}</div>}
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
        {!parsed.success && <p role="status">Complete all labels before previewing this form.</p>}
        <h3 className="font-medium">Fields · {form.fields.length}</h3>
        <div ref={list} className="divide-y rounded border">{form.fields.map(item=><div key={item.name} data-form-field={item.name} className="flex items-center gap-1 p-1">
            <button type="button" data-field-grip="" aria-label={'Move '+item.label+' with up or down arrow'} className="touch-none cursor-grab p-1"><GripVertical size={16}/></button>
            <button type="button" className="flex min-w-0 flex-1 items-center justify-between gap-2 text-start" onClick={()=>{setAdding(false);select(item);}}>
                <span className="truncate">{item.label}{item.required?' *':''}</span>
                <small className="shrink-0 text-muted-foreground">{item.width==='half'?'½ · ':''}{types[item.choices?'choice':item.type]}</small>
            </button>
        </div>)}</div>
        <Button variant="outline" disabled={form.fields.length>=24} onClick={()=>{let n=1;while(form.fields.some(f=>f.name==='field_'+n))n++;setAdding(true);select({name:'field_'+n,label:'New field',type:'text',required:false});}}>Add field</Button>
        {selected && <FieldDetails key={selected.name} form={form} initial={selected} isNew={adding} close={()=>select(null)} save={fields=>{change({...form,fields});select(null);}}/>}
    </div>;
}
