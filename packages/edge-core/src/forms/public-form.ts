import { z } from 'zod';

/** Authored form settings. Only the serving host can enable a public submission. */
export const publicFormDraftSchema = z.object({
    version: z.literal(1),
    submission: z.object({
        kind: z.literal('inquiry'),
        receiptMessage: z.string().trim().min(1).max(300).optional(),
        workflow: z.object({ id: z.string().uuid(), versionId: z.string().uuid() }).strict().optional(),
    }).strict().optional(),
    submitAlign: z.enum(['start','center','end']).optional(),
    title: z.string().trim().min(1).max(160),
    submitLabel: z.string().trim().min(1).max(80),
    fields: z.array(z.object({
        name: z.string().regex(/^[a-z][a-z0-9_]{0,47}$/),
        label: z.string().trim().min(1).max(160),
        type: z.enum(['text', 'email', 'tel', 'textarea', 'consent', 'number', 'date', 'hidden', 'checkbox', 'switch']),
        required: z.boolean(),
        included: z.boolean().optional(),
        listId: z.string().regex(/^[\w-]{1,128}$/).optional(),
        multiple: z.boolean().optional(),
        other: z.object({label:z.string().trim().min(1).max(80),prompt:z.string().trim().min(1).max(160)}).strict().optional(),
        hint: z.string().trim().max(160).optional(),
        placeholder: z.string().max(160).optional(),
        defaultValue: z.string().max(160).optional(),
        presentation: z.literal('radio').optional(),
        minDate: z.string().date().optional(),
        maxDate: z.string().date().optional(),
        minSelections: z.number().int().min(0).max(100).optional(),
        maxSelections: z.number().int().min(1).max(100).optional(),
        minValue: z.number().finite().optional(),
        maxValue: z.number().finite().optional(),
        width: z.enum(['full','half']).optional(),
        minLength: z.number().int().min(1).max(2000).optional(),
        maxLength: z.number().int().min(1).max(2000).optional(),
        choices: z.array(z.string().trim().min(1).max(80)).min(1).max(16).optional(),
    }).strict()).min(1).max(24),
}).strict().superRefine((form, ctx) => {
    for (const [index, field] of form.fields.entries()) {
        const limit = field.type === 'textarea' ? 2000 : 254;
        if ((field.minLength !== undefined || field.maxLength !== undefined) &&
            (field.type === 'consent' || field.choices || (field.maxLength ?? limit) > limit || (field.minLength ?? 0) > (field.maxLength ?? limit)))
            ctx.addIssue({code:'custom', message:'Invalid field length limits', path:['fields',index]});
        if ((field.minValue!==undefined || field.maxValue!==undefined) && (field.type!=='number' || (field.minValue??-Infinity)>(field.maxValue??Infinity)))
            ctx.addIssue({code:'custom',message:'Invalid numeric limits',path:['fields',index]});
        if((field.minDate || field.maxDate) && (field.type!=='date' || field.minDate && field.maxDate && field.minDate>field.maxDate))
            ctx.addIssue({code:'custom',message:'Invalid date limits',path:['fields',index]});
        if((field.minSelections!==undefined || field.maxSelections!==undefined) && (!field.multiple || (field.minSelections??0)>(field.maxSelections??100)))
            ctx.addIssue({code:'custom',message:'Invalid selection limits',path:['fields',index]});
        if(field.presentation && (field.multiple || !field.choices && !field.listId))
            ctx.addIssue({code:'custom',message:'Radio buttons require single selection',path:['fields',index]});
        const choice = Boolean(field.choices || field.listId);
        if ((field.listId && field.choices) || (choice && field.type !== 'text') || ((field.other || field.multiple) && !choice)
            || (field.other && form.fields.some(f => f.name === field.name + '_other')) || field.choices?.includes('__other__'))
            ctx.addIssue({code:'custom',message:'Invalid choice configuration',path:['fields',index]});
        if (field.choices && (field.type !== 'text' || new Set(field.choices).size !== field.choices.length))
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Choices require unique text options', path: ['fields', index, 'choices'] });
    }
    if (new Set(form.fields.map(field => field.name)).size !== form.fields.length)
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Field names must be unique', path: ['fields'] });
});
export type PublicFormDraft = z.infer<typeof publicFormDraftSchema>;

/** Display slots share the field's workflow name so reordering fields preserves translations. */
export function publicFormDisplayCopy(value: unknown): Record<string, string> {
    const parsed = publicFormDraftSchema.safeParse(value);
    if (!parsed.success) return {};
    const form = parsed.data;
    const copy: Record<string, string> = { formTitle: form.title, formSubmitLabel: form.submitLabel };
    if (form.submission?.receiptMessage) copy.formReceiptMessage = form.submission.receiptMessage;
    for (const field of form.fields) {
        copy['formLabel_' + field.name] = field.label;
        if(field.hint)copy['formHint_'+field.name]=field.hint;
        if(field.placeholder)copy['formPlaceholder_'+field.name]=field.placeholder;
        if(field.other){copy['formOther_' + field.name]=field.other.label;copy['formPrompt_'+field.name]=field.other.prompt;}
        field.choices?.forEach((choice, index) => { copy['formChoice_' + field.name + '_' + index] = choice; });
    }
    return copy;
}

export function formDisplayText(props: Record<string, unknown>, key: string, fallback: string): string {
    const text = props[key];
    const limit = key === 'formReceiptMessage' ? 300 : key === 'formSubmitLabel' || key.startsWith('formChoice_') ? 80 : 160;
    return typeof text === 'string' && text.trim() && text.length <= limit ? text : fallback;
}

export function localizedPublicForm(form: PublicFormDraft, props: Record<string, unknown>): PublicFormDraft {
    return { ...form, ...(form.submission?.receiptMessage ? {submission:{...form.submission,
        receiptMessage:formDisplayText(props,'formReceiptMessage',form.submission.receiptMessage)}} : {}), title: formDisplayText(props, 'formTitle', form.title),
        submitLabel: formDisplayText(props, 'formSubmitLabel', form.submitLabel),
        fields: form.fields.map(field => ({ ...field, label: formDisplayText(props, 'formLabel_' + field.name, field.label) })) };
}

export function createInquiryForm(): PublicFormDraft {
    return {
        version: 1, title: 'Submit an inquiry', submitLabel: 'Submit inquiry', submission: { kind: 'inquiry' },
        fields: [
            { name: 'first_name', label: 'First name', type: 'text', required: true },
            { name: 'last_name', label: 'Last name', type: 'text', required: true },
            { name: 'email', label: 'Email', type: 'email', required: true },
            { name: 'phone', label: 'Phone number', type: 'tel', required: false },
            { name: 'contact_method', label: 'Preferred contact method', type: 'text', choices: ['Email', 'WhatsApp'], required: false },
            { name: 'message', label: 'How can we help?', type: 'textarea', required: true },
            { name: 'consent', label: 'I agree to be contacted about this inquiry.', type: 'consent', required: true },
        ],
    };
}

export type FormChoiceOptions = Record<string,readonly {value:string;label:string}[]>;
export type FormValues = Record<string,string|string[]|boolean>;
export function readInquiryFields(form: PublicFormDraft, entries: URLSearchParams, options:FormChoiceOptions = {}): FormValues | null {
    const values:FormValues = Object.create(null);
    const active = form.fields.filter(field=>field.included!==false);
    if ([...entries.keys()].some(name => !active.some(f => f.name === name || f.other && name === f.name+'_other'))) return null;
    for (const field of active) {
        if(field.choices || field.listId){
            const submitted=entries.getAll(field.name).filter(Boolean);
            if (submitted.length && submitted.length<(field.minSelections??0) || submitted.length>(field.maxSelections??100) || !field.multiple && submitted.length>1 || field.required && !submitted.length || new Set(submitted).size!==submitted.length) return null;
            const allowed=new Set(field.listId ? options[field.name]?.map(option=>option.value) ?? [] : field.choices);
            const ids=submitted.filter(value=>value!=='__other__');
            if(ids.some(id=>!allowed.has(id)))return null;
            const other=submitted.includes('__other__');
            if(other && !field.other)return null;
            const notes=entries.getAll(field.name+'_other');
            if (notes.length>1 || other && (!notes[0]?.trim() || notes[0].length>254))return null;
            if(other)values[field.name+'_other']=notes[0]!.trim();
            values[field.name]=field.multiple?ids:ids[0]??'';
            continue;
        }
        const submitted = entries.getAll(field.name);
        if (submitted.length > 1) return null;
        const value = submitted[0]?.trim() ?? '';
        if ((field.required && !value) || (value && value.length < (field.minLength ?? 0)) || value.length > (field.maxLength ?? (field.type === 'textarea' ? 2000 : 254))) return null;
        if (field.type === 'consent' || field.type === 'checkbox' || field.type === 'switch') {
            if (value && value !== 'on') return null;
            values[field.name] = value === 'on';
        } else {
            if(value && field.type==='number'){
                const numeric=Number(value);
                if(!/^-?(?:\d+\.?\d*|\.\d+)$/.test(value) || !Number.isFinite(numeric) || numeric<(field.minValue??-Infinity) || numeric>(field.maxValue??Infinity))return null;
            }
            if(value && field.type==='date'){
                const date=new Date(value+'T00:00:00Z');
                if(field.minDate && value<field.minDate || field.maxDate && value>field.maxDate)return null;
                if(!/^\d{4}-\d\d-\d\d$/.test(value)||!Number.isFinite(date.valueOf())||date.toISOString().slice(0,10)!==value)return null;
            }
            if (value && field.type === 'email' && !z.string().email().safeParse(value).success) return null;
            values[field.name] = value;
        }
    }
    return values;
}

export function createPublicFormDraft(): PublicFormDraft {
    return { version: 1, title: 'Request guidance', submitLabel: 'Request guidance', fields: [
        { name: 'name', label: 'Your name', type: 'text', required: true },
        { name: 'email', label: 'Email', type: 'email', required: true },
        { name: 'phone', label: 'Phone / WhatsApp', type: 'tel', required: false },
        { name: 'intake', label: 'Preferred intake', type: 'text', required: false },
        { name: 'message', label: 'How can we help?', type: 'textarea', required: false },
    ] };
}
