import { publicFormDraftSchema, localizedPublicForm, formDisplayText, type FormChoiceOptions } from '../../forms/public-form.js';
import { phoneCountries } from '../../forms/international-phone.js';
import { escapeHtml } from './lib/utils.js';

const style = `<style>
@supports selector(:has(*)){[data-form-field]:not(:has(option[value="__other__"]:checked,input[type="radio"][value="__other__"]:checked))>.fb-form-other{display:none}
}
.fb-booking-page:not(.fb-site-palette) .fb-form-shell{--card:0 0% 100%;--card-foreground:222 47% 11%;--foreground:222 47% 11%;--background:0 0% 100%;--input:214 32% 86%;--border:214 32% 86%;--muted-foreground:215 16% 39%;--primary:212 63% 20%;--primary-foreground:0 0% 100%;color-scheme:light;color:hsl(var(--foreground))}
.fb-container>.fb-column:has(>.fb-form-shell){flex-grow:1;min-inline-size:0}
.fb-form-shell{container-type:inline-size;box-sizing:border-box;inline-size:100%;max-inline-size:none;min-inline-size:0;align-self:stretch}
.fb-form-shell .fb-phone{display:flex;align-items:center;gap:.5rem;border:1px solid hsl(var(--input,215 20% 83%));border-radius:.45rem;background:hsl(var(--card,0 0% 100%));color:inherit}
.fb-phone:focus-within{outline:2px solid currentColor;outline-offset:2px}
.fb-phone-region{position:relative;display:flex;align-items:center;justify-content:center;gap:.3rem;border-inline-end:1px solid hsl(var(--input,215 20% 83%));min-height:2.5rem;min-width:3.4rem}
.fb-phone-region select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.fb-phone input{box-sizing:border-box;flex:1;min-width:0;border:0;background:transparent;color:inherit;padding:.55rem .4rem;font:inherit}
.fb-phone [data-phone-dial]:empty{display:none}
.fb-form-grid{display:grid;gap:1rem;grid-template-columns:minmax(0,1fr)}
@container (min-width:18rem){.fb-form-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
.fb-form-grid>[data-width="full"]{grid-column:1/-1}
}
</style>`;

/** The shared preview stays inert unless the published host supplies its sealed ticket. */
export function renderPublicFormDraft(id: string, value: unknown, ticket?: string, copy: Record<string,unknown> = {}, options:FormChoiceOptions = {}, locale = 'en'): string {
    const result = publicFormDraftSchema.safeParse(value);
    if (!result.success) return '<div role="status">Application form configuration needs review.</div>';
    const form = localizedPublicForm(result.data,copy);
    const live = Boolean(form.submission && ticket);
    const fields = form.fields.filter(f=>f.included!==false).map((field, index) => {
        const inputId = `${id}-field-${index}`;
        const attrs = `id="${escapeHtml(inputId)}" name="${escapeHtml(field.name)}"${field.required ? ' required' : ''}${live ? '' : ' disabled'}`;
        const label = escapeHtml(field.label) + (field.required ? ' <span aria-hidden="true">*</span>' : '');
        const resolved=copy['formDefault_'+field.name];
        const defaults=typeof resolved==='string' || typeof resolved==='number'?String(resolved):
            form.recordTarget?.mode==='edit'?'':field.defaultValue??'';
        const mask = field.pattern ? ` pattern="${escapeHtml(field.pattern)}"${field.patternMessage?` title="${escapeHtml(field.patternMessage)}"`:''}` : '';
        const placeholder=field.placeholder?` placeholder="${escapeHtml(formDisplayText(copy,'formPlaceholder_'+field.name,field.placeholder))}"`:'';
        const hint=field.hint?`<small id="${escapeHtml(inputId)}-hint">${escapeHtml(formDisplayText(copy,'formHint_'+field.name,field.hint))}</small>`:'';
        const described=hint?` aria-describedby="${escapeHtml(inputId)}-hint"`:'';
        const limits = (field.minLength ? ` minlength="${field.minLength}"` : '') + ` maxlength="${field.maxLength ?? (field.type === 'textarea' ? 2000 : 254)}"`;
        const depends = field.savedView?.dependency;
        const parentAttr = (option: {parent?:string}) => option.parent === undefined ? '' : ` data-option-parent="${escapeHtml(option.parent)}"`;
        const dependency = depends ? ` data-choice-parent="${escapeHtml(depends.field)}"` : '';
        const visibility = field.showWhen ? ` data-show-when="${escapeHtml(field.showWhen.field)}" data-show-equals="${escapeHtml(field.showWhen.equals)}"` : '';
        const fieldAttrs = `${dependency}${visibility} data-form-field="${escapeHtml(field.name)}" data-width="${field.width ?? 'full'}"`;
        const cls = 'w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-foreground';
        if (field.upload) {
            const accept = field.type==='image'?'image/png,image/jpeg':'application/pdf,image/png,image/jpeg';
            return `<div ${fieldAttrs}><label for="${escapeHtml(inputId)}">${label}</label><input type="file" ${attrs} accept="${accept}"${described} class="${cls}">${hint}</div>`;
        }
        if (field.internationalPhone) {
            const authoredRegion = formDisplayText(copy, 'formCountry_' + field.name, 'Country or region');
            const regionLabel = locale.startsWith('ar') && authoredRegion === 'Country or region' ? 'الدولة أو المنطقة' : authoredRegion;
            const countries = phoneCountries(locale);
            const flag = (code:string) => String.fromCodePoint(...Array.from(code,c=>127397+c.charCodeAt(0)));
            const selected = countries.find(country=>country.code===field.defaultCountry);
            const regions = countries.map(({code, label, dial}) =>
                `<option value="${code}" data-dial="+${dial}" data-flag="${flag(code)}"${code===selected?.code?' selected':''}>${escapeHtml(label)} (+${dial})</option>`).join('');
            return `<div ${fieldAttrs}><label for="${escapeHtml(inputId)}">${label}</label><div class="fb-phone" dir="ltr"><label class="fb-phone-region"><span aria-hidden="true" data-phone-flag>${selected?flag(selected.code):'🌐'}</span><span aria-hidden="true">⌄</span><select aria-label="${escapeHtml(regionLabel)}" name="${escapeHtml(field.name)}_country"${live?'':' disabled'}><option value="">${escapeHtml(regionLabel)}</option>${regions}</select></label><span aria-hidden="true" data-phone-dial>${selected?'+'+selected.dial:''}</span><input type="tel" autocomplete="tel" dir="ltr" ${attrs}${limits}${placeholder}${described} value="${escapeHtml(defaults)}"></div>${hint}</div>`;
        }
        if(field.type==='hidden')return `<input type="hidden" ${attrs} value="${escapeHtml(defaults)}">`;
        if (field.type === 'consent' || field.type === 'checkbox' || field.type==='switch') return `<label ${fieldAttrs} class="flex items-start gap-2" for="${escapeHtml(inputId)}"><input type="checkbox" ${attrs}${field.type==='switch'?' role="switch"':''}${described}> <span>${label}</span>${hint}</label>`;
        const choices = field.listId || field.savedView ? options[field.name] ?? [] : field.choices?.map((value,i)=>({value,label:formDisplayText(copy,'formChoice_' + field.name + '_' + i,value)}));
        const other = field.other ? `<option value="__other__">${escapeHtml(formDisplayText(copy,'formOther_'+field.name,field.other.label))}</option>` : '';
        const otherText = field.other ? `<label class="fb-form-other">${escapeHtml(formDisplayText(copy,'formPrompt_'+field.name,field.other.prompt))}<input name="${escapeHtml(field.name)}_other" maxlength="254" class="${cls}"${live?'':' disabled'}></label>` : '';
        if(field.presentation==='radio' && choices){
            const items: {value:string;label:string;parent?:string}[]=[...choices,...(field.other?[{value:'__other__',label:formDisplayText(copy,'formOther_'+field.name,field.other.label)}]:[])];
            return `<fieldset ${fieldAttrs}${described}><legend>${label}</legend>${items.map(o=>`<label><input type="radio" name="${escapeHtml(field.name)}"${parentAttr(o)} value="${escapeHtml(o.value)}"${field.required?' required':''}${live?'':' disabled'}> ${escapeHtml(o.label)}</label>`).join('')}${otherText}${hint}</fieldset>`;
        }
        const input = choices
            ? `<select ${attrs} class="${cls}"${field.multiple?' multiple':''}>${field.multiple?'':'<option value=""></option>'}${choices.map(o=>`<option${parentAttr(o as {parent?:string})} value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('')}${other}</select>${otherText}`
            : field.type === 'textarea'
            ? `<textarea ${attrs} rows="4"${limits}${placeholder}${described} class="${cls}">${escapeHtml(defaults)}</textarea>`
            : `<input ${attrs} type="${field.type}"${mask}${limits}${placeholder}${described}${field.type==='date'?`${field.minDate?` min="${field.minDate}"`:''}${field.maxDate?` max="${field.maxDate}"`:''}`:''}${field.type==='number'?` step="${field.price?'0.01':'any'}"${field.minValue!==undefined || field.price?` min="${field.minValue??0}"`:''}${field.maxValue!==undefined?` max="${field.maxValue}"`:''}`:''} value="${escapeHtml(defaults)}" class="${cls}">`;
        return `<div ${fieldAttrs} class="space-y-2 min-w-0"><label for="${escapeHtml(inputId)}" class="block text-sm font-medium">${label}</label>${input}${hint}</div>`;
    }).join('');
    const grid = `<div class="fb-form-grid">${fields}</div>`;
    const alignment = `style="display:flex;justify-content:${form.submitAlign??'start'}"`;
    if (live) return `<form id="${escapeHtml(id)}" method="post"${form.recordTarget?.mode==='edit'?' data-record-edit=""':''}${form.fields.some(f=>f.included!==false && f.upload)?' enctype="multipart/form-data"':''} action="/api/public/inquiries" aria-labelledby="${escapeHtml(id)}-title" class="fb-form-shell w-full min-w-0 rounded-lg border bg-card p-6 space-y-4">
        ${style}<h2 id="${escapeHtml(id)}-title" class="text-xl font-semibold">${escapeHtml(form.title)}</h2>
        <input type="hidden" name="_ticket" value="${escapeHtml(ticket!)}">
        ${form.submission?.spamTrap===false?'':'<div aria-hidden="true" style="position:absolute;clip-path:inset(100%);width:1px;height:1px;overflow:hidden"><label>Leave empty<input name="_fb_optional" tabindex="-1" autocomplete="off"></label></div>'}
        ${grid}
        <div ${alignment}><button type="submit" class="rounded-md bg-primary px-4 py-2 text-primary-foreground">${escapeHtml(form.submitLabel)}</button></div>
    </form>`;
    // Deliberately no <form>, action, hydration marker or enabled submit: draft
    // authoring must never send applicant data in an accidental GET/navigation.
    return `<section id="${escapeHtml(id)}" class="fb-form-shell w-full min-w-0 rounded-lg border bg-card text-card-foreground p-6 space-y-4" data-fb-public-form-draft="1">
        ${style}<h2 class="text-xl font-semibold">${escapeHtml(form.title)}</h2>
        <p role="status" class="text-sm text-muted-foreground">${form.submission ? 'Inquiry submission is unavailable in this view.' : 'Preview only. Applications are not being collected.'}</p>
        <fieldset disabled aria-label="${escapeHtml(form.title)}" class="min-w-0">${grid}</fieldset>
        <div ${alignment}><button type="button" disabled class="rounded-md bg-primary px-4 py-2 text-primary-foreground opacity-50">${escapeHtml(form.submitLabel)}</button></div>
    </section>`;
}
