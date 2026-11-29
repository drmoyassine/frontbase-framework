import {expect,it,vi} from 'vitest';
import {createInquiryForm} from '@frontbase/edge-core';
import {useBuilderStore} from '@/stores/builder';
import {attachCanvasFormFields} from './canvasFormFields';

it('routes canvas selection and pointer drops to the form draft, preserving source fields and its pin',()=>{
    const state=useBuilderStore.getState();
    const form=createInquiryForm();
    form.submission!.workflow={id:'004703a5-43b7-47fe-8390-2fc85c33ed02',versionId:'cec63a00-c0f6-40c5-a512-112234567890'};
    const update=vi.fn(),focus=vi.fn();
    useBuilderStore.setState({...state,currentPageId:'page',pages:[{id:'page',layoutData:{root:{},content:[{id:'ask',type:'Form',props:{publicFormDraft:form}}]}}] as typeof state.pages,
        isPreviewMode:false, updateComponent:update,setFocusedField:focus});
    const iframe=document.createElement('iframe');
    document.body.append(iframe);
    const doc=iframe.contentDocument!;
    doc.body.innerHTML='<section data-fb-public-form-draft id="ask"><fieldset disabled><div class="fb-form-grid"><div data-form-field="first_name"><label>First</label></div><div data-form-field="last_name"><label>Last</label></div></div></fieldset></section>';
    const stop=attachCanvasFormFields(doc);
    try {
        const rows=doc.querySelectorAll<HTMLElement>('[data-form-field]');
        rows[0].querySelector('label')!.click();
        expect(focus).toHaveBeenCalledWith({componentId:'ask',fieldName:'first_name'});
        const grip=rows[0].querySelector<HTMLElement>('[data-field-grip]')!;
        Object.assign(grip,{setPointerCapture:vi.fn(),hasPointerCapture:()=>false});
        Object.assign(doc,{elementFromPoint:()=>rows[1]});
        const pointer=(type:string)=>Object.assign(new iframe.contentWindow!.Event(type,{bubbles:true,cancelable:true}),{pointerId:2,button:0,isPrimary:true,clientX:10,clientY:40});
        grip.dispatchEvent(pointer('pointerdown'));grip.dispatchEvent(pointer('pointermove'));grip.dispatchEvent(pointer('pointerup'));
        expect(update).toHaveBeenCalledTimes(1);
        const next=update.mock.calls[0][1].publicFormDraft;
        expect(next.fields.slice(0,2).map((f:{name:string})=>f.name)).toEqual(['last_name','first_name']);
        expect(next.submission).toEqual(form.submission);
    } finally {stop();iframe.remove();useBuilderStore.setState(state,true);}
});
