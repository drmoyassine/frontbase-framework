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
.fb-appointment-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:.25rem;margin-block:.5rem}
.fb-appointment-days button{min-block-size:2.25rem;border:1px solid hsl(var(--border));border-radius:.35rem}
.fb-appointment-days button[aria-pressed=true]{background:hsl(var(--primary));color:hsl(var(--primary-foreground))}
.fb-appointment-days button:disabled{opacity:.4}
.fb-appointment-picker{display:grid;gap:.75rem}
@container (min-width:32rem){.fb-appointment-picker{grid-template-columns:minmax(0,1.5fr) minmax(0,1fr)}}
.fb-appointment-month{display:flex;align-items:center;justify-content:space-between;gap:.4rem}
.fb-appointment-month button{border:1px solid hsl(var(--border));border-radius:.35rem;min-inline-size:2.2rem;min-block-size:2.2rem}
.fb-form-facts{display:grid;gap:.5rem;grid-template-columns:repeat(auto-fit,minmax(8rem,1fr));margin-block:1rem}
.fb-form-facts dt{font-size:.85em}
[data-form-navigation]{display:flex;gap:.5rem;margin-block:.8rem}
[data-form-navigation] button,[data-remove-document]{border:1px solid hsl(var(--border));border-radius:.4rem;padding:.4rem .75rem}
[data-form-navigation][hidden],[data-form-step][hidden],[data-form-submit][hidden]{display:none}
[data-document-rows] article{display:grid;gap:.35rem;padding:.5rem;border:1px solid hsl(var(--border));margin-block:.5rem}
[data-document-rows] input,[data-document-rows] select,[data-document-rows] textarea{display:block;width:100%}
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
    const visible = form.fields.filter(f=>f.included!==false);
    const fields = visible.map((field, index) => {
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
        if (field.appointment) {
            const ar=locale.startsWith('ar');
            const schedule=field.appointment;
            return `<div ${fieldAttrs} data-appointment-zone="${escapeHtml(schedule.timeZone)}" data-appointment-duration="${schedule.duration}">
                <noscript>${ar?'فعّل JavaScript لاختيار موعد.':'Enable JavaScript to choose an appointment.'}</noscript>
                <label>${escapeHtml(formDisplayText(copy,'formTimeZone_'+field.name,schedule.timeZoneLabel??(ar?'المنطقة الزمنية':'Time zone')))} <input data-visitor-zone value="${escapeHtml(schedule.timeZone)}"${live?'':' disabled'}></label>
                <div class="fb-appointment-picker">
                    <div><div class="fb-appointment-month">
                        <button type="button" data-month-shift="-1" aria-label="${ar?'الشهر السابق':'Previous month'}"${live?'':' disabled'}>${ar?'›':'‹'}</button>
                        <label>${escapeHtml(formDisplayText(copy,'formChooseDate_'+field.name,schedule.chooseDate??(ar?'اختر التاريخ':'Choose a date')))} <input type="month" data-appointment-month${live?'':' disabled'}></label>
                        <button type="button" data-month-shift="1" aria-label="${ar?'الشهر التالي':'Next month'}"${live?'':' disabled'}>${ar?'‹':'›'}</button>
                    </div><div data-appointment-days class="fb-appointment-days"></div></div>
                    <label for="${escapeHtml(inputId)}">${escapeHtml(formDisplayText(copy,'formChooseTime_'+field.name,schedule.chooseTime??(ar?'اختر الوقت':'Choose a time')))} <select ${attrs} class="${cls}"><option value=""></option></select></label>
                </div>
                <p data-appointment-result role="status"></p>
            </div>`;
        }
        if (field.upload) {
            const upload=field.upload;
            const custom=upload.details!==undefined || upload.maxFiles!==undefined || upload.extensions!==undefined;
            const accept = custom?(upload.extensions??(field.type==='image'?['png','jpg','jpeg']:['pdf','png','jpg','jpeg'])).map(ext=>'.'+ext).join(',')
                :field.type==='image'?'image/png,image/jpeg':'application/pdf,image/png,image/jpeg';
            const constraints=custom ? ` data-form-documents="${upload.maxFiles??1}" data-file-kib="${upload.maxKiB}"${(upload.maxFiles??1)>1?' multiple':''}` : '';
            const configuration=custom ? `<template data-document-template>
                ${(upload.details??[]).map(detail=>{
                    const key='formDocument_'+field.name+'_'+detail.key;
                    const title=escapeHtml(formDisplayText(copy,key,detail.label));
                    const common=`data-document-key="${detail.key}"${detail.required?' required':''}`;
                    const control=detail.kind==='select'
                        ? `<select ${common}><option value=""></option>${detail.choices!.map(choice=>`<option value="${choice.value}">${escapeHtml(formDisplayText(copy,key+'_'+choice.value,choice.label))}</option>`).join('')} </select>`
                        : detail.kind==='textarea' ? `<textarea ${common} maxlength="${detail.maxLength??500}" rows="2"></textarea>`
                        : `<input type="text" ${common} maxlength="${detail.maxLength??254}">`;
                    return `<label>${title}${control}${detail.hint?`<small>${escapeHtml(formDisplayText(copy,'formDocumentHint_'+field.name+'_'+detail.key,detail.hint))}</small>`:''}</label>`;
                }).join('')}<button data-remove-document type="button">${locale.startsWith('ar')?'إزالة':'Remove'}</button>
            </template><div data-document-rows></div><p data-document-status role="status"></p>` : '';
            return `<div ${fieldAttrs}><label for="${escapeHtml(inputId)}">${label}</label><input type="file" ${attrs} accept="${accept}"${constraints}${described} class="${cls}">${hint}${configuration}</div>`;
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
        const choices = field.listId || field.savedView || field.recordChoices ? options[field.name] ?? [] : field.choices?.map((value,i)=>({value,label:formDisplayText(copy,'formChoice_' + field.name + '_' + i,value)}));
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
    });
    const ar=locale.startsWith('ar');
    const enhanced=Boolean(form.steps || visible.some(field=>field.appointment || field.upload &&
        (field.upload.details!==undefined || field.upload.extensions!==undefined || field.upload.maxFiles!==undefined)));
    const grid = form.steps ? form.steps.map((step,index)=>{
        const stepLabel=formDisplayText(copy,'formStep_'+step.key,step.label);
        const facts=step.summary?.flatMap((item,i)=>{
            const value=copy['formSummaryValue_'+step.key+'_'+i];
            return typeof value==='string' && value.trim() ? [`<div><dt>${escapeHtml(formDisplayText(copy,'formSummaryLabel_'+step.key+'_'+i,item.label))}</dt><dd>${escapeHtml(value.trim())}</dd></div>`] : [];
        }).join('')??'';
        const items=fields.filter((_,i)=>(visible[i]!.step??form.steps![0]!.key)===step.key);
        return `<section data-form-step="${index}"><h3 tabindex="-1">${escapeHtml(stepLabel)}</h3>${facts?`<dl class="fb-form-facts">${facts}</dl>`:''}<div class="fb-form-grid">${items.join('')}</div></section>`;
    }).join('') : `<div class="fb-form-grid"${enhanced?' data-form-step="0"':''}>${fields.join('')}</div>`;
    const navigation=enhanced && live ? `<div data-form-navigation hidden><button type="button" data-form-back>${escapeHtml(formDisplayText(copy,'formBackLabel',ar?'رجوع':'Back'))}</button><button type="button" data-form-next>${escapeHtml(formDisplayText(copy,'formNextLabel',ar?'التالي':'Next'))}</button></div>` : '';
    const alignment = `style="display:flex;justify-content:${form.submitAlign??'start'}"`;
    if (live) return `<form id="${escapeHtml(id)}" method="post"${form.recordTarget?.mode==='edit'?' data-record-edit=""':''}${form.fields.some(f=>f.included!==false && f.upload)?' enctype="multipart/form-data"':''} action="/api/public/inquiries" aria-labelledby="${escapeHtml(id)}-title" class="fb-form-shell w-full min-w-0 rounded-lg border bg-card p-6 space-y-4">
        ${style}<h2 id="${escapeHtml(id)}-title" class="text-xl font-semibold">${escapeHtml(form.title)}</h2>
        <input type="hidden" name="_ticket" value="${escapeHtml(ticket!)}">
        ${form.submission?.spamTrap===false?'':'<div aria-hidden="true" style="position:absolute;clip-path:inset(100%);width:1px;height:1px;overflow:hidden"><label>Leave empty<input name="_fb_optional" tabindex="-1" autocomplete="off"></label></div>'}
        <p data-form-progress role="status"></p>
        ${grid}${navigation}<p data-form-status role="status"></p>
        <div ${alignment} data-form-submit><button type="submit" class="rounded-md bg-primary px-4 py-2 text-primary-foreground">${escapeHtml(form.submitLabel)}</button></div>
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
