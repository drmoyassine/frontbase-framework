import { offlineDraftFields, publicFormDraftSchema, localizedPublicForm, formDisplayText, type FormChoiceOptions, type PublicFormDraft } from '../../forms/public-form.js';
import { phoneCountries } from '../../forms/international-phone.js';
import { escapeHtml } from './lib/utils.js';
import { resolvePropsStyles } from './lib/attrs.js';
import { stylesDataToCSS, type StylesData } from './lib/styles.js';
import { clientVisibilityAttributes } from '../visibility.js';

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
.fb-appointment-month input{min-inline-size:0}
.fb-appointment-time-heading{display:flex;align-items:center;justify-content:space-between;gap:.5rem;margin-block-end:.375rem}
.fb-appointment-time-heading select{max-inline-size:60%;min-inline-size:0;font:inherit}
[data-form-progress]{text-align:center}
[data-form-progress]:empty,[data-form-selection]:empty,[data-document-status]:empty{display:none}
[data-form-navigation]{display:grid;grid-template-columns:1fr 1fr;gap:.5rem;margin-block:.8rem;direction:ltr}
[data-form-back]{grid-column:1;justify-self:start}
[data-form-next]{grid-column:2;justify-self:end}
[data-form-submit]:not([hidden]){display:flex}
[data-form-navigation] button,[data-remove-document]{border:1px solid hsl(var(--border));border-radius:.4rem;padding:.4rem .75rem}
[data-form-navigation][hidden],[data-form-step][hidden],[data-form-submit][hidden]{display:none}
.fb-document-dropzone{position:relative;display:grid;justify-items:center;gap:.4rem;margin-block:.375rem;padding:1.2rem .75rem;border:1px dashed hsl(var(--muted-foreground));border-radius:.5rem;text-align:center;color:hsl(var(--muted-foreground));overflow-wrap:anywhere}
.fb-document-dropzone input{position:absolute;inset:0;inline-size:100%;block-size:100%;opacity:0;cursor:pointer}
.fb-document-dropzone:focus-within{outline:2px solid hsl(var(--primary));outline-offset:2px}
.fb-document-dropzone[data-drag-over]{border-style:solid;background:hsl(var(--primary)/.08);color:hsl(var(--primary))}
.fb-document-count{border:1px solid hsl(var(--border));border-radius:999px;padding:.1rem .55rem;color:hsl(var(--foreground))}
.fb-document-table{inline-size:100%;table-layout:fixed;border-spacing:0;margin-block-start:.75rem;font-size:.9rem}
.fb-document-table caption{text-align:start;font-weight:600;padding-block-end:.5rem}
.fb-document-table th,.fb-document-table td{text-align:start;vertical-align:top;padding:.55rem}
.fb-document-table thead{background:hsl(var(--muted,214 32% 95%));color:hsl(var(--muted-foreground))}
.fb-document-table tbody th,.fb-document-table tbody td{border-block-end:1px solid hsl(var(--border))}
.fb-document-table tbody th{overflow-wrap:anywhere}
.fb-document-table label{display:grid;gap:.25rem}
.fb-document-table input,.fb-document-table select,.fb-document-table textarea{inline-size:100%;min-inline-size:0}
.fb-document-table textarea{resize:vertical}
[data-remove-document]{min-inline-size:2.75rem;min-block-size:2.75rem;padding:.5rem}
[data-remove-document] svg{display:block}
@container (width >= 38rem){.fb-document-table .fb-document-field-label{position:absolute;clip-path:inset(50%);inline-size:1px;block-size:1px;overflow:hidden;white-space:nowrap}.fb-document-table th:last-child{inline-size:4.8rem}}
@container (width < 38rem){.fb-document-table,.fb-document-table caption,.fb-document-table tbody,.fb-document-table tr,.fb-document-table tbody th,.fb-document-table td{display:block}.fb-document-table thead{display:none}.fb-document-table tbody tr{border:1px solid hsl(var(--border));border-radius:.45rem;padding:.25rem;margin-block-end:.6rem}.fb-document-table tbody th,.fb-document-table tbody td{border:0}}
.fb-document-table[hidden]{display:none}
.fb-form-grid{display:grid;gap:1rem;grid-template-columns:minmax(0,1fr)}
@container (min-width:18rem){.fb-form-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
.fb-form-grid>[data-width="full"]{grid-column:1/-1}
</style>`;

const nativeStyle = `<style>
.fb-native-form{border-radius:var(--fb-form-radius,.875rem);padding:var(--fb-form-padding,clamp(1rem,4vw,1.5rem));box-shadow:0 1px 2px hsl(var(--foreground,222 47% 11%)/.06)}
.fb-native-form>h2{margin:0;font-size:clamp(1.125rem,4vw,1.375rem);line-height:1.3;letter-spacing:-.015em}
.fb-native-form [data-form-progress]:not(:empty){margin-block:1rem;padding:.35rem .75rem;border-radius:999px;background:hsl(var(--primary,212 63% 20%)/.08);color:inherit;font-size:.8125rem;font-weight:600}
.fb-native-form [data-form-step]>h3{margin-block:0 .875rem;font-size:1rem;font-weight:600}
.fb-native-form .fb-form-facts{margin-block:.625rem 1.125rem;padding:.875rem;gap:.75rem 1rem;border:1px solid hsl(var(--border,214 32% 86%));border-radius:.625rem;background:hsl(var(--primary,212 63% 20%)/.045)}
.fb-native-form .fb-form-facts dt{color:hsl(var(--muted-foreground,215 16% 39%));font-size:.8125rem}
.fb-native-form .fb-form-facts dd{margin:.2rem 0 0;font-weight:600;overflow-wrap:anywhere}
.fb-native-form :is(input:not([type=checkbox],[type=radio],[type=file],[type=hidden]),select,textarea){font-size:max(1rem,1em);min-block-size:3rem}
.fb-native-form :is(button,input,select,textarea):focus-visible{outline:2px solid hsl(var(--primary,212 63% 20%));outline-offset:2px}
.fb-native-form :is([data-form-navigation] button,[data-form-submit] button){min-block-size:3rem;border-radius:.625rem;padding-inline:1rem;font-weight:600}
.fb-native-form :is([data-form-next],[data-form-submit] button){background:hsl(var(--primary,212 63% 20%));color:hsl(var(--primary-foreground,0 0% 100%))}
.fb-native-form [data-form-navigation]:not([hidden]){margin-block:1.125rem .25rem;border-block-start:1px solid hsl(var(--border,214 32% 86%));padding-block-start:.875rem}
.fb-native-form .fb-appointment-picker>div{min-inline-size:0;padding:.75rem;border:1px solid hsl(var(--border,214 32% 86%));border-radius:.625rem;background:hsl(var(--primary,212 63% 20%)/.035)}
.fb-native-form .fb-appointment-month input{max-inline-size:100%;flex:1 1 auto;color:inherit;text-align:center}
.fb-native-form .fb-appointment-month button{min-block-size:3rem}
.fb-native-form .fb-appointment-days button{min-block-size:2.75rem;font-variant-numeric:tabular-nums}
.fb-native-form .fb-appointment-days button:not(:disabled):not([aria-pressed=true]){background:hsl(var(--background,0 0% 100%))}
.fb-native-form .fb-appointment-time-heading{flex-wrap:wrap;min-block-size:3rem}
.fb-native-form .fb-appointment-time-heading select{margin-inline-start:auto;max-inline-size:100%;font-size:.875rem}
.fb-native-form .fb-document-dropzone{padding-block:1.5rem;background:hsl(var(--primary,212 63% 20%)/.045);border-radius:.75rem}
.fb-native-form .fb-document-dropzone[data-drag-over]{background:hsl(var(--primary,212 63% 20%)/.12)}
.fb-native-form .fb-document-dropzone svg{color:hsl(var(--primary,212 63% 20%))}
.fb-native-form [data-remove-document]{min-block-size:3rem;min-inline-size:3rem}
@media(max-width:640px){.fb-page:has(.fb-native-form)>[data-fb-page-badge]{position:static!important;display:flex;justify-content:flex-end;padding:.75rem 1rem}}
</style>`;

const uploadIcon='<svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/></svg>';
const removeIcon='<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg>';

function draftControls(form: PublicFormDraft, ar: boolean) {
    const draft = form.offlineDraft;
    if (!draft) return '';
    const allowed = offlineDraftFields(form);
    const selected = allowed.filter(f => draft.fields.includes(f.name));
    if (selected.length !== draft.fields.length) return '';
    const labels = selected.map(f => escapeHtml(f.label)).join(ar ? '، ' : ', ');
    const button = (action: string, label: string) =>
        `<button type="button" data-draft-action="${action}" style="padding:.75rem;min-height:3rem;text-decoration:underline">${label}</button>`;
    return `<fieldset hidden data-draft-profile="${escapeHtml(draft.profileId)}" data-draft-fields="${draft.fields.join(',')}" lang="${ar?'ar':'en'}">
        <legend>${ar?'حفظ لوقت لاحق':'Save for later'}</legend>
        <p>${ar?'تُحفظ هذه الحقول على الجهاز وتُزامن عند الاتصال. الحفظ لا يرسل الطلب.':'These fields save on this device and sync when online. Saving does not submit your inquiry.'} ${labels}</p>
        ${button('save',ar?'حفظ المسودة':'Save draft')}${button('restore',ar?'استعادة المسودة':'Restore draft')}${button('clear',ar?'حذف المسودة':'Delete draft')}
        ${draft.inboxOnly ? button('inbox',ar?'حفظ في صندوقي':'Save to my inbox') + button('receipt',ar?'حالة المزامنة':'Check receipt') + button('next',ar?'بدء نسخة جديدة':'Start another copy') : ''}
        <div data-draft-conflict hidden>${button('keep-local',ar?'استخدام هذه النسخة':'Keep device draft')}${button('keep-server',ar?'استخدام النسخة المتزامنة':'Keep synced draft')}</div>
        <p role="status" data-draft-status></p>
    </fieldset>`;
}

/** Offline pages get a new, empty editor built from eligible public labels.
 * No submission URL, ticket, workflow configuration, defaults or visitor values. */
export function renderOfflineInquiry(id: string, value: unknown, locale: string): string | undefined {
    const result = publicFormDraftSchema.safeParse(value);
    if (!result.success || !/^[\w-]{1,128}$/.test(id)) return;
    const form = result.data;
    const ar = locale.startsWith('ar');
    const controls = draftControls(form,ar);
    if (!controls || !form.offlineDraft || (form.offlineDraft.inboxOnly && form.submission?.workflow)) return;
    const selected = offlineDraftFields(form).filter(f=>form.offlineDraft!.fields.includes(f.name));
    // Reject interpolations. Never evaluate a variable in a public snapshot.
    if ([form.title,...selected.flatMap(f=>[f.label,...(f.choices??[])])].some(s=>/[<>{}]/.test(s))) return;
    const fields = selected.map(({name,label,type,choices,maxLength,required,minLength,pattern})=>({
        name,label,type,required:form.offlineDraft?.inboxOnly ? required : false,choices,maxLength,
        ...(form.offlineDraft?.inboxOnly && {minLength,pattern}),
    }));
    const draft = {version:1 as const,title:form.title,fields,offlineDraft:form.offlineDraft,submitLabel:form.submitLabel,
        submission:{kind:'inquiry' as const}};
    return renderForm(id,draft,undefined,{}, {},locale,{},true);
}

/** The shared preview stays inert unless the published host supplies its sealed ticket. */
export function renderPublicFormDraft(id: string, value: unknown, ticket?: string, copy: Record<string,unknown> = {}, options:FormChoiceOptions = {}, locale = 'en', appearance = copy): string {
    const result = publicFormDraftSchema.safeParse(value);
    if (!result.success) return '<div role="status">Application form configuration needs review.</div>';
    return renderForm(id,localizedPublicForm(result.data,copy),result.data.offlineDraft?.inboxOnly ? undefined : ticket,copy,options,locale,appearance,false);
}

function renderForm(id:string, form:PublicFormDraft, ticket:string|undefined, copy:Record<string,unknown>,
    options:FormChoiceOptions, locale:string, appearance:Record<string,unknown>, offline:boolean):string {
    const live = offline || Boolean(form.submission && ticket);
    const native = form.submission?.kind==='application' || form.submission?.kind==='appointment';
    const formStyle = native ? style+nativeStyle : style;
    const ar=locale.startsWith('ar');
    const multiStep=(form.steps?.length??0)>1;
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
            const schedule=field.appointment;
            const dateLabel=escapeHtml(formDisplayText(copy,'formChooseDate_'+field.name,schedule.chooseDate??(ar?'اختر التاريخ':'Choose a date')));
            const zoneLabel=escapeHtml(formDisplayText(copy,'formTimeZone_'+field.name,schedule.timeZoneLabel??(ar?'المنطقة الزمنية':'Time zone')));
            const zone=escapeHtml(schedule.timeZone);
            return `<div ${fieldAttrs} data-appointment-zone="${zone}" data-appointment-duration="${schedule.duration}">
                <noscript>${ar?'فعّل JavaScript لاختيار موعد.':'Enable JavaScript to choose an appointment.'}</noscript>
                <div class="fb-appointment-picker">
                    <div><div class="fb-appointment-month">
                        <button type="button" data-month-shift="-1" aria-label="${ar?'الشهر السابق':'Previous month'}"${live?'':' disabled'}>${ar?'›':'‹'}</button>
                        <input type="month" data-appointment-month aria-label="${dateLabel}"${live?'':' disabled'}>
                        <button type="button" data-month-shift="1" aria-label="${ar?'الشهر التالي':'Next month'}"${live?'':' disabled'}>${ar?'‹':'›'}</button>
                    </div><div data-appointment-days class="fb-appointment-days"></div></div>
                    <div><div class="fb-appointment-time-heading">
                        <label for="${escapeHtml(inputId)}">${escapeHtml(formDisplayText(copy,'formChooseTime_'+field.name,schedule.chooseTime??(ar?'اختر الوقت':'Choose a time')))}</label>
                        <select data-visitor-zone aria-label="${zoneLabel}" dir="ltr" class="rounded-md border border-input bg-background px-2 py-1"${live?'':' disabled'}><option value="${zone}">${zone}</option></select>
                    </div><select data-appointment-time ${attrs} class="${cls}"><option value=""></option></select></div>
                </div>
                <p data-appointment-result role="status"></p>
            </div>`;
        }
        if (field.upload) {
            const upload=field.upload;
            const custom=upload.details!==undefined || upload.maxFiles!==undefined || upload.extensions!==undefined;
            const accept = custom?(upload.extensions??(field.type==='image'?['png','jpg','jpeg']:['pdf','png','jpg','jpeg'])).map(ext=>'.'+ext).join(',')
                :field.type==='image'?'image/png,image/jpeg':'application/pdf,image/png,image/jpeg';
            if(!custom)return `<div ${fieldAttrs}><label for="${escapeHtml(inputId)}">${label}</label><input type="file" ${attrs} accept="${accept}"${described} class="${cls}">${hint}</div>`;
            const max=upload.maxFiles??1;
            const size=upload.maxKiB>=1024?`${+(upload.maxKiB/1024).toFixed(2)} ${ar?'م.ب':'MB'}`:`${upload.maxKiB} ${ar?'ك.ب':'KB'}`;
            const limitsId=escapeHtml(inputId)+'-limits';
            const details=(upload.details??[]).map(detail=>{
                const key='formDocument_'+field.name+'_'+detail.key;
                const title=escapeHtml(formDisplayText(copy,key,detail.label));
                const common=`class="${cls}" data-document-key="${detail.key}"${detail.required?' required':''}`;
                const control=detail.kind==='select'
                    ? `<select ${common}><option value="">${ar?'اختر':'Select'} ${title}</option>${detail.choices!.map(choice=>`<option value="${choice.value}">${escapeHtml(formDisplayText(copy,key+'_'+choice.value,choice.label))}</option>`).join('')}</select>`
                    : detail.kind==='textarea' ? `<textarea ${common} maxlength="${detail.maxLength??500}" rows="2"></textarea>`
                    : `<input type="text" ${common} maxlength="${detail.maxLength??254}">`;
                return {title,cell:`<td role="cell"><label><span class="fb-document-field-label">${title}</span>${control}${detail.hint?`<small>${escapeHtml(formDisplayText(copy,'formDocumentHint_'+field.name+'_'+detail.key,detail.hint))}</small>`:''}</label></td>`};
            });
            return `<div ${fieldAttrs} data-document-field><label for="${escapeHtml(inputId)}">${label}</label>
                <div class="fb-document-dropzone" data-document-dropzone>
                    <input type="file" ${attrs} accept="${accept}" data-form-documents="${max}" data-file-kib="${upload.maxKiB}"${max>1?' multiple':''} aria-describedby="${limitsId}${hint?' '+escapeHtml(inputId)+'-hint':''}">
                    ${uploadIcon}<span>${ar?'اسحب الملفات وأفلتها هنا أو انقر لاختيارها':'Drag and drop files here or click to select'}</span>
                    <small id="${limitsId}"><bdi>${accept.replaceAll('.','').toUpperCase().split(',').join(', ')}</bdi> · ${ar?`الحد الأقصى ${max}، ${size} لكل ملف`:`Max ${max} ${max===1?'file':'files'}, ${size} each`}</small>
                    <small class="fb-document-count" role="status"><bdi data-document-count>0/${max}</bdi> ${ar?'ملفات':'files'}</small>
                </div>${hint}
                <p data-document-status role="status"></p>
                <table class="fb-document-table" role="table" hidden data-document-table>
                    <caption>${ar?'تفاصيل المستندات':'Document details'}</caption>
                    <thead role="rowgroup"><tr role="row"><th scope="col">${ar?'اسم الملف':'File name'}</th>${details.map(d=>`<th scope="col">${d.title}</th>`).join('')}<th scope="col">${ar?'الإجراءات':'Actions'}</th></tr></thead>
                    <tbody data-document-rows role="rowgroup"></tbody>
                </table>
                <template data-document-template><tr role="row"><th scope="row" role="rowheader" data-document-name></th>${details.map(d=>d.cell).join('')}<td role="cell"><button data-remove-document type="button">${removeIcon}</button></td></tr></template>
            </div>`;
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
    const enhanced=Boolean(form.steps || visible.some(field=>field.appointment || field.upload &&
        (field.upload.details!==undefined || field.upload.extensions!==undefined || field.upload.maxFiles!==undefined)));
    const grid = form.steps ? form.steps.map((step,index)=>{
        const stepLabel=formDisplayText(copy,'formStep_'+step.key,step.label);
        const facts=step.summary?.flatMap((item,i)=>{
            const value=copy['formSummaryValue_'+step.key+'_'+i];
            return typeof value==='string' && value.trim() ? [`<div><dt>${escapeHtml(formDisplayText(copy,'formSummaryLabel_'+step.key+'_'+i,item.label))}</dt><dd>${escapeHtml(value.trim())}</dd></div>`] : [];
        }).join('')??'';
        const items=fields.filter((_,i)=>(visible[i]!.step??form.steps![0]!.key)===step.key);
        return `<section data-form-step="${index}"${live&&index>0?' hidden':''}><h3 tabindex="-1">${escapeHtml(stepLabel)}</h3>${facts?`<dl class="fb-form-facts">${facts}</dl>`:''}<div class="fb-form-grid">${items.join('')}</div></section>`;
    }).join('') : `<div class="fb-form-grid"${enhanced?' data-form-step="0"':''}>${fields.join('')}</div>`;
    const navigation=enhanced && live ? `<div data-form-navigation hidden><button type="button" dir="auto" data-form-back hidden>${escapeHtml(formDisplayText(copy,'formBackLabel',ar?'رجوع':'Back'))}</button><button type="button" dir="auto" data-form-next${multiStep?'':' hidden'}>${escapeHtml(formDisplayText(copy,'formNextLabel',ar?'التالي':'Next'))}</button></div>` : '';
    const alignment = `style="justify-content:${form.submitAlign??'start'}"`;
    const baseClass = 'fb-form-shell w-full min-w-0 rounded-lg border bg-card p-6 space-y-4'+(native?' fb-native-form':'');
    const {className,styleString}=resolvePropsStyles(live ? baseClass : baseClass+' text-card-foreground',appearance);
    const authoredStyle=appearance.style as StylesData|undefined;
    const inlineStyle=authoredStyle?.stylingMode==='css' && authoredStyle.rawCSS ? stylesDataToCSS(authoredStyle) : styleString;
    const attrs=`id="${escapeHtml(id)}" class="${escapeHtml(className)}"${inlineStyle?' style="'+escapeHtml(inlineStyle)+'"':''}${clientVisibilityAttributes(appearance)}`;
    if (offline) return `<form ${attrs} method="dialog" data-offline-inquiry aria-labelledby="${id}-title">
        ${formStyle}<h2 id="${id}-title">${escapeHtml(form.title)}</h2>
        <p>${form.offlineDraft?.inboxOnly
            ? (ar?'نسخة خاصة بك فقط. لن يتم إرسال طلب إلى فريق الموقع.':'Only you receive this copy. Your personal inbox syncs when connected. The site team receives nothing.')
            : ar?'مسودة فقط. احفظ تعديلاتك ثم أعد فتح الصفحة عند الاتصال لاستعادة المسودة وإرسالها.':'Draft only. Save your changes here. When online, reopen this page and restore the draft to submit it.'}</p>
        ${grid}${draftControls(form,ar)}
    </form>`;
    if (live) return `<form ${attrs} method="post"${form.recordTarget?.mode==='edit'?' data-record-edit=""':''}${form.fields.some(f=>f.included!==false && f.upload)?' enctype="multipart/form-data"':''} action="/api/public/inquiries" aria-labelledby="${escapeHtml(id)}-title">
        ${formStyle}<h2 id="${escapeHtml(id)}-title" class="text-xl font-semibold">${escapeHtml(form.title)}</h2>
        <input type="hidden" name="_ticket" value="${escapeHtml(ticket!)}">
        ${form.submission?.spamTrap===false?'':'<div aria-hidden="true" style="position:absolute;clip-path:inset(100%);width:1px;height:1px;overflow:hidden"><label>Leave empty<input name="_fb_optional" tabindex="-1" autocomplete="off"></label></div>'}
        ${multiStep?`<noscript>${ar?'فعّل JavaScript للمتابعة إلى الخطوة التالية.':'Enable JavaScript to continue to the next step.'}</noscript>`:''}
        <p data-form-progress role="status">${multiStep?(ar?`الخطوة 1 من ${form.steps!.length}`:`Step 1 of ${form.steps!.length}`):''}</p>
        ${grid}${navigation}${draftControls(form, ar)}<p data-form-status role="status"></p>
        <div ${alignment} data-form-submit${multiStep?' hidden':''}><button type="submit"${multiStep?' disabled':''} class="rounded-md bg-primary px-4 py-2 text-primary-foreground">${escapeHtml(form.submitLabel)}</button></div>
    </form>`;
    // Deliberately no <form>, action, hydration marker or enabled submit: draft
    // authoring must never send applicant data in an accidental GET/navigation.
    return `<section ${attrs} data-fb-public-form-draft="1">
        ${formStyle}<h2 class="text-xl font-semibold">${escapeHtml(form.title)}</h2>
        <p role="status" class="text-sm text-muted-foreground">${form.submission
            ? (ar ? 'لا يمكن إرسال الاستفسار في وضع المعاينة.' : 'Inquiry submission is unavailable in this view.')
            : (ar ? 'للمعاينة فقط. لا يتم استلام الطلبات.' : 'Preview only. Applications are not being collected.')}</p>
        <fieldset disabled aria-label="${escapeHtml(form.title)}" class="min-w-0">${grid}</fieldset>
        <div ${alignment} data-form-submit><button type="button" disabled class="rounded-md bg-primary px-4 py-2 text-primary-foreground opacity-50">${escapeHtml(form.submitLabel)}</button></div>
    </section>`;
}
