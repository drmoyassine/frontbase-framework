import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {VariableInput} from '@/components/builder/VariableInput';
import type {PublicFormDraft} from '@frontbase/edge-core';

type Step = NonNullable<PublicFormDraft['steps']>[number];

export function FormStepSettings({form,change}:{form:PublicFormDraft;change(next:PublicFormDraft):void}) {
    const steps=form.steps;
    if(!steps)return <Button type="button" variant="outline" onClick={()=>change({...form,steps:[
        {key:'first',label:'Step one'},{key:'second',label:'Step two'},
    ]})}>Add form steps</Button>;
    const changeStep=(key:string,patch:Partial<Step>)=>change({...form,steps:steps.map(step=>step.key===key?{...step,...patch}:step)});
    return <details>
        <summary>Form steps</summary>
        <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-2">
                <label>Back label<Input value={form.backLabel??''} placeholder="Back" maxLength={80}
                    onChange={e=>change({...form,backLabel:e.target.value||undefined})}/></label>
                <label>Next label<Input value={form.nextLabel??''} placeholder="Next" maxLength={80}
                    onChange={e=>change({...form,nextLabel:e.target.value||undefined})}/></label>
            </div>
            {steps.map((step,index)=><fieldset key={step.key} className="space-y-2 rounded border p-2">
                <legend>Step {index+1}</legend>
                <label>Heading<Input value={step.label} maxLength={80} onChange={e=>changeStep(step.key,{label:e.target.value})}/></label>
                <div className="flex flex-wrap gap-1">
                    {[-1,1].map(direction=><Button key={direction} type="button" variant="outline" size="sm"
                        disabled={!steps[index+direction]} onClick={()=>{
                            const reordered=[...steps];
                            const position=index+direction;
                            [reordered[position],reordered[index]]=[step,reordered[position]!];
                            change({...form,steps:reordered});
                        }}>{direction===-1?'Move earlier':'Move later'}</Button>)}
                    <Button type="button" variant="ghost" size="sm" disabled={steps.length<=2} onClick={()=>change({...form,
                        steps:steps.filter(item=>item.key!==step.key),
                        fields:form.fields.map(field=>field.step===step.key?{...field,step:undefined}:field),
                    })}>Remove step</Button>
                </div>
                <details>
                    <summary>Read-only summary</summary>
                    {step.summary?.map((item,i)=><div className="space-y-2 border-b py-2" key={i}>
                        <label>Label<Input value={item.label} maxLength={80} onChange={e=>changeStep(step.key,{
                            summary:step.summary!.map((field,j)=>j===i?{...field,label:e.target.value}:field),
                        })}/></label>
                        <label>Value<VariableInput value={item.value} allowedGroups={['record','page']} onChange={value=>changeStep(step.key,{
                            summary:step.summary!.map((field,j)=>j===i?{...field,value}:field),
                        })}/></label>
                        <Button type="button" variant="ghost" size="sm" onClick={()=>changeStep(step.key,{summary:step.summary!.filter((_,j)=>j!==i)})}>Remove value</Button>
                    </div>)}
                    <Button type="button" variant="outline" size="sm" disabled={(step.summary?.length??0)>=8}
                        onClick={()=>changeStep(step.key,{summary:[...step.summary??[],{label:'Field',value:''}]})}>Add summary value</Button>
                </details>
            </fieldset>)}
            <div className="flex flex-wrap gap-1">
                <Button type="button" variant="outline" disabled={steps.length>=8} onClick={()=>{
                    let index=steps.length+1;
                    while(steps.some(step=>step.key==='step_'+index)) index++;
                    change({...form,steps:[...steps,{key:'step_'+index,label:'New step'}]});
                }}>Add step</Button>
                <Button type="button" variant="ghost" onClick={()=>change({...form,steps:undefined,fields:form.fields.map(field=>({...field,step:undefined}))})}>Use one page</Button>
            </div>
        </div>
    </details>;
}
