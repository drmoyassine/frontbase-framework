import {useState} from 'react';
import {formWorkflowFields,publicFormDraftSchema,type PublicFormDraft} from '@frontbase/edge-core';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {ConfigureActionDialog} from '@/components/actions/triggers/ConfigureActionDialog';
import {useWorkflowDrafts,useWorkflowVersions} from '@/stores/actions';
import {InquiryWorkflowPicker} from './InquiryWorkflowPicker';

type Pin = NonNullable<PublicFormDraft['submission']>['workflow'];
export function FormSubmitActions({value,onChange}:{value:unknown;onChange(form:PublicFormDraft):void}) {
    const parsed=publicFormDraftSchema.safeParse(value);
    const form=parsed.success?parsed.data:undefined;
    const submission=form?.submission;
    const pin=submission?.workflow;
    const [open,setOpen]=useState(false);
    const [pending,setPending]=useState<Pin>(undefined);
    const workflows=useWorkflowDrafts();
    const versions=useWorkflowVersions(pin?.id??null);
    if(!form || !submission)return <p role="status">Submission is unavailable for this form draft.</p>;
    const name=workflows.data?.drafts?.find(item=>item.id===pin?.id)?.name;
    const version=versions.data?.data?.find(item=>item.id===pin?.versionId)?.versionNumber;
    function save(workflow:Pin){
        if(form && submission)onChange({...form,submission:{...submission,workflow}});
        setOpen(false);
    }
    return <section className="space-y-3" aria-label="Form submission">
        <h3 className="font-medium">On submit</h3>
        <p className="text-sm">{pin?`Run workflow · ${name??'Saved workflow'}${version?' · v'+version:''}`:'Record only'}</p>
        <Button variant="outline" onClick={()=>{setPending(pin);setOpen(true);}}>{pin?'Edit action':'Add Action'}</Button>
        <label className="block">On-screen confirmation<Input maxLength={300} placeholder="Thank you. Your inquiry has been received." value={submission.receiptMessage??''} onChange={e=>onChange({...form,submission:{...submission,receiptMessage:e.target.value||undefined}})}/></label>
        <ConfigureActionDialog open={open} close={()=>setOpen(false)}>
            <p>On submit → Run workflow</p>
            {open && <InquiryWorkflowPicker value={pending} onChange={setPending}/>}
            <details>
                <summary>Form submitted fields</summary>
                <ul className="space-y-1 text-sm">
                    {formWorkflowFields(form.fields).map(field=><li key={field.name}><code>fields.{field.name}</code> · {field.type}</li>)}
                    {form.fields.some(field=>field.included!==false && field.upload) && <li><code>documents</code> · Document details</li>}
                    {form.fields.some(field=>field.included!==false && field.appointment) && <li><code>appointment</code> · Booked time and resource</li>}
                </ul>
            </details>
            {form.recordTarget && pending && <label><input type="checkbox" checked={pending.idempotentHttp===true} onChange={e=>setPending({...pending,idempotentHttp:e.target.checked?true:undefined})}/>
                Retry a single HTTP action whose destination honors Idempotency-Key</label>}
            <div className="flex gap-2 justify-end">{pin && <Button variant="outline" onClick={()=>save(undefined)}>Remove action</Button>}
                <Button variant="outline" onClick={()=>setOpen(false)}>Cancel</Button><Button disabled={!pending} onClick={()=>save(pending)}>Save action</Button>
            </div>
        </ConfigureActionDialog>
    </section>;
}
