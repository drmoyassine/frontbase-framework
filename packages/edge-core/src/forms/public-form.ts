import { z } from 'zod';
import { detailBindingColumnSchema } from '../inline-template.js';
import { formPattern } from './form-pattern.js';
import { internationalPhone } from './international-phone.js';
import { savedViewFilters, type SavedFilter } from '../saved-view-filters.js';

/** Authored form settings. Only the serving host can enable a public submission. */
export const publicFormDraftSchema = z.object({
    version: z.literal(1),
    submission: z.object({
        kind: z.literal('inquiry'),
        spamTrap:z.boolean().optional(),
        receiptMessage: z.string().trim().min(1).max(300).optional(),
        workflow: z.object({ id: z.string().uuid(), versionId: z.string().uuid(), idempotentHttp:z.literal(true).optional() }).strict().optional(),
    }).strict().optional(),
    recordTarget: z.object({
        datasourceId:z.string().min(1).max(128), table:detailBindingColumnSchema,
        mode:z.enum(['create','edit']), collection:z.string().min(1).max(128).optional(),
        matchFilters:z.unknown().transform((value,ctx):SavedFilter[]=>{
            try { return savedViewFilters(value); }
            catch { ctx.addIssue({code:'custom',message:'Invalid record matching conditions'}); return z.NEVER; }
        }).optional(),
        uniqueColumns:z.array(detailBindingColumnSchema).min(1).max(8).optional(),
    }).strict().optional(),
    submitAlign: z.enum(['start','center','end']).optional(),
    title: z.string().trim().min(1).max(160),
    submitLabel: z.string().trim().min(1).max(80),
    fields: z.array(z.object({
        name: z.string().regex(/^[a-z][a-z0-9_]{0,47}$/),
        label: z.string().trim().min(1).max(160),
        type: z.enum(['text', 'email', 'tel', 'textarea', 'consent', 'number', 'date', 'hidden', 'checkbox', 'switch', 'image', 'file']),
        required: z.boolean(),
        upload: z.object({providerId:z.string().min(1).max(128),bucket:z.string().min(1).max(128),maxKiB:z.number().int().min(1).max(512)}).strict().optional(),
        internationalPhone: z.boolean().optional(),
        defaultCountry: z.string().regex(/^[A-Z]{2}$/, 'Use a two-letter country code').optional(),
        price: z.boolean().optional(),
        pattern: z.string().min(1).max(160).optional(),
        patternMessage: z.string().trim().min(1).max(160).optional(),
        included: z.boolean().optional(),
        showWhen:z.object({field:z.string().min(1),equals:z.string().min(1).max(254)}).strict().optional(),
        listId: z.string().regex(/^[\w-]{1,128}$/).optional(),
        savedView: z.object({
            datasourceId: z.string().min(1).max(128), viewId: z.string().min(1).max(128),
            table: z.string().min(1).max(128), schema: z.string().min(1).max(63).optional(),
            valueColumn: detailBindingColumnSchema, labelColumn: detailBindingColumnSchema,
            dependency: z.object({field: z.string().min(1).max(48), column: detailBindingColumnSchema}).strict().optional(),
        }).strict().optional(),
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
    if (form.recordTarget && (!form.submission || form.recordTarget.mode === 'edit' &&
        (!form.recordTarget.collection || form.recordTarget.uniqueColumns)))
        ctx.addIssue({code:'custom',message:'Edit requires a current record collection',path:['recordTarget']});
    if (form.recordTarget?.uniqueColumns?.some(column=>!form.fields.some(field=>field.included!==false && field.name===column && field.required)))
        ctx.addIssue({code:'custom',message:'Duplicate prevention requires enabled, required key fields',path:['recordTarget','uniqueColumns']});
    if (form.recordTarget?.mode === 'create' && form.recordTarget.matchFilters)
        ctx.addIssue({code:'custom',message:'Matching conditions apply to Edit forms',path:['recordTarget','matchFilters']});
    for (const [index, field] of form.fields.entries()) {
        const limit = field.type === 'textarea' ? 2000 : 254;
        if(field.showWhen){
            const control=form.fields.find(f=>f.name===field.showWhen!.field);
            if(!control || control===field || control.showWhen || control.multiple || control.included===false || control.upload)
                ctx.addIssue({code:'custom',message:'Choose an enabled independent field for visibility',path:['fields',index,'showWhen']});
        }
        if (Boolean(field.upload) !== (field.type === 'file' || field.type === 'image'))
            ctx.addIssue({code:'custom',message:'Choose a private upload destination',path:['fields',index]});
        if (field.pattern && (field.type !== 'text' || field.listId || field.choices || field.savedView || !formPattern(field.pattern)) || field.patternMessage && !field.pattern)
            ctx.addIssue({code:'custom',message:'Use a whole-value text pattern with literal characters, character classes and at most one variable-length part.',path:['fields',index]});
        if (field.internationalPhone && (field.type !== 'tel' || form.fields.some(f => f.name === field.name + '_country')))
            ctx.addIssue({code:'custom',message:'International phone requires its own country selector',path:['fields',index]});
        if (field.price && (field.type !== 'number' || (field.minValue ?? 0) < 0))
            ctx.addIssue({code:'custom',message:'A price must be a nonnegative number',path:['fields',index]});
        if ((field.minLength !== undefined || field.maxLength !== undefined) &&
            (field.type === 'consent' || field.choices || (field.maxLength ?? limit) > limit || (field.minLength ?? 0) > (field.maxLength ?? limit)))
            ctx.addIssue({code:'custom', message:'Invalid field length limits', path:['fields',index]});
        if ((field.minValue!==undefined || field.maxValue!==undefined) && (field.type!=='number' || (field.minValue??-Infinity)>(field.maxValue??Infinity)))
            ctx.addIssue({code:'custom',message:'Invalid numeric limits',path:['fields',index]});
        if((field.minDate || field.maxDate) && (field.type!=='date' || field.minDate && field.maxDate && field.minDate>field.maxDate))
            ctx.addIssue({code:'custom',message:'Invalid date limits',path:['fields',index]});
        if((field.minSelections!==undefined || field.maxSelections!==undefined) && (!field.multiple || (field.minSelections??0)>(field.maxSelections??100)))
            ctx.addIssue({code:'custom',message:'Invalid selection limits',path:['fields',index]});
        if(field.presentation && (field.multiple || !field.choices && !field.listId && !field.savedView))
            ctx.addIssue({code:'custom',message:'Radio buttons require single selection',path:['fields',index]});
        if (field.savedView?.dependency) {
            const parent = form.fields.find(f=>f.name === field.savedView!.dependency!.field);
            if (!parent || parent.multiple || !(parent.choices || parent.listId || parent.savedView) || parent === field ||
                (field.included !== false && parent.included === false))
                ctx.addIssue({code:'custom',message:'Choose an enabled single-select parent',path:['fields',index]});
            const visited = new Set([field.name]);
            let ancestor = parent;
            while (ancestor) {
                if (visited.has(ancestor.name)) {
                    ctx.addIssue({code:'custom',message:'Choice dependencies must not form a cycle',path:['fields',index]});
                    break;
                }
                visited.add(ancestor.name);
                const next = ancestor.savedView?.dependency?.field;
                ancestor = next ? form.fields.find(f => f.name === next) : undefined;
            }
        }
        const choice = Boolean(field.choices || field.listId || field.savedView);
        if (([field.listId, field.choices, field.savedView].filter(Boolean).length > 1) || (choice && field.type !== 'text') || ((field.other || field.multiple) && !choice)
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
        if(field.internationalPhone)copy['formCountry_'+field.name]='Country or region';
        if(field.patternMessage)copy['formPatternMessage_'+field.name]=field.patternMessage;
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
        fields: form.fields.map(field => ({ ...field, ...(field.patternMessage && {patternMessage:formDisplayText(props,'formPatternMessage_'+field.name,field.patternMessage)}), label: formDisplayText(props, 'formLabel_' + field.name, field.label) })) };
}

export function createInquiryForm(): PublicFormDraft {
    return {
        version: 1, title: 'Submit an inquiry', submitLabel: 'Submit inquiry', submission: { kind: 'inquiry' },
        fields: [
            { name: 'first_name', label: 'First name', type: 'text', required: true, width:'half' },
            { name: 'last_name', label: 'Last name', type: 'text', required: true, width:'half' },
            { name: 'email', label: 'Email', type: 'email', required: true },
            { name: 'phone', label: 'Phone number', type: 'tel', required: false, internationalPhone:true },
            { name: 'contact_method', label: 'Preferred contact method', type: 'text', choices: ['Email', 'WhatsApp'], required: false },
            { name: 'message', label: 'How can we help?', type: 'textarea', required: true },
            { name: 'consent', label: 'I agree to be contacted about this inquiry.', type: 'consent', required: true },
        ],
    };
}

export type FormChoiceOptions = Record<string,readonly {value:string;label:string;parent?:string}[]>;
export type FormValues = Record<string,string|string[]|boolean>;
export function readInquiryFields(form: PublicFormDraft, entries: URLSearchParams, options:FormChoiceOptions = {}): FormValues | null {
    const values:FormValues = Object.create(null);
    const active = form.fields.filter(field=>field.included!==false && (!field.showWhen || entries.get(field.showWhen.field)===field.showWhen.equals));
    if ([...entries.keys()].some(name => !active.some(f => f.name === name || f.other && name === f.name+'_other' || f.internationalPhone && name === f.name+'_country'))) return null;
    for (const field of active) {
        if(field.choices || field.listId || field.savedView){
            const submitted=entries.getAll(field.name).filter(Boolean);
            if (submitted.length && submitted.length<(field.minSelections??0) || submitted.length>(field.maxSelections??100) || !field.multiple && submitted.length>1 || field.required && !submitted.length || new Set(submitted).size!==submitted.length) return null;
            const dependency = field.savedView?.dependency;
            const parent = dependency ? entries.get(dependency.field) : undefined;
            const eligible = (options[field.name] ?? []).filter(option => !dependency || (parent && parent !== '__other__' && option.parent === parent));
            if (dependency && (!parent || parent === '__other__') && submitted.length) return null;
            const allowed = new Set(field.listId || field.savedView ? eligible.map(option => option.value) : field.choices);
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
            if (value && field.pattern && !formPattern(field.pattern)?.test(value)) return null;
            if (field.internationalPhone) {
                const regions = entries.getAll(field.name + '_country');
                if (regions.length > 1) return null;
                const phone = value ? internationalPhone(value, regions[0]) : '';
                if (phone === undefined) return null;
                values[field.name] = phone;
                continue;
            }
            if(value && field.type==='number'){
                const numeric=Number(value);
                if (field.price && !/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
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
