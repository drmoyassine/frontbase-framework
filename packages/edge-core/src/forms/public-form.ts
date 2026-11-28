import { z } from 'zod';

/** Authored form settings. Only the serving host can enable a public submission. */
export const publicFormDraftSchema = z.object({
    version: z.literal(1),
    submission: z.object({
        kind: z.literal('inquiry'),
        receiptMessage: z.string().trim().min(1).max(300).optional(),
        workflow: z.object({ id: z.string().uuid(), versionId: z.string().uuid() }).strict().optional(),
    }).strict().optional(),
    title: z.string().trim().min(1).max(160),
    submitLabel: z.string().trim().min(1).max(80),
    fields: z.array(z.object({
        name: z.string().regex(/^[a-z][a-z0-9_]{0,47}$/),
        label: z.string().trim().min(1).max(160),
        type: z.enum(['text', 'email', 'tel', 'textarea', 'consent']),
        required: z.boolean(),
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

export function readInquiryFields(form: PublicFormDraft, entries: URLSearchParams): Record<string, string | boolean> | null {
    const values: Record<string, string | boolean> = Object.create(null);
    if ([...entries.keys()].some(name => !form.fields.some(field => field.name === name))) return null;
    for (const field of form.fields) {
        const submitted = entries.getAll(field.name);
        if (submitted.length > 1) return null;
        const value = submitted[0]?.trim() ?? '';
        if ((field.required && !value) || (value && value.length < (field.minLength ?? 0)) || value.length > (field.maxLength ?? (field.type === 'textarea' ? 2000 : 254))) return null;
        if (field.type === 'consent') {
            if (value && value !== 'on') return null;
            values[field.name] = value === 'on';
        } else {
            if (value && field.type === 'email' && !z.string().email().safeParse(value).success) return null;
            if (value && field.choices && !field.choices.includes(value)) return null;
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
