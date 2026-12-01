type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Slot = {start: number; end: number};

function documentFields(form: HTMLFormElement, arabic: boolean) {
    for (const input of form.querySelectorAll<HTMLInputElement>('[data-form-documents]')) {
        const wrapper=input.closest<HTMLElement>('[data-document-field]')!;
        const dropzone=wrapper.querySelector<HTMLElement>('[data-document-dropzone]')!;
        const template=wrapper.querySelector<HTMLTemplateElement>('[data-document-template]')!;
        const rows=wrapper.querySelector<HTMLElement>('[data-document-rows]')!;
        const status=wrapper.querySelector<HTMLElement>('[data-document-status]')!;
        const table=wrapper.querySelector<HTMLTableElement>('[data-document-table]')!;
        const count=wrapper.querySelector<HTMLElement>('[data-document-count]')!;
        const files=new Map<HTMLElement,File>();
        const required=input.required;
        input.required=false;
        const max=Number(input.dataset.formDocuments), size=Number(input.dataset.fileKib)*1024;
        const allowed=input.accept.toLowerCase().split(',');
        function checkCount() {
            input.setCustomValidity(required && !files.size?(arabic?'أضف مستندًا.':'Add a document.'):'');
            count.textContent=files.size+'/'+max;
            table.hidden=files.size===0;
        }
        function addFiles(selected:File[]) {
            if(input.disabled || !selected.length)return;
            status.textContent='';
            if(selected.length>max || max>1 && selected.length+files.size>max) {
                status.textContent=arabic?'تم تجاوز عدد الملفات.':'The file count limit was exceeded.';
            } else if(selected.some(file=>!file.size || file.size>size || !allowed.some(extension=>file.name.toLowerCase().endsWith(extension)))) {
                status.textContent=arabic?'تحقق من نوع الملف وحجمه.':'Check the file type and size.';
            } else {
                if(max===1 && selected.length){files.clear();rows.replaceChildren();}
                for(const file of selected){
                    const row=template.content.firstElementChild!.cloneNode(true) as HTMLElement;
                    row.querySelector('[data-document-name]')!.textContent=file.name;
                    const remove=row.querySelector<HTMLButtonElement>('[data-remove-document]')!;
                    remove.setAttribute('aria-label',(arabic?'إزالة ':'Remove ')+file.name);
                    remove.addEventListener('click',()=>{
                        files.delete(row);row.remove();checkCount();input.focus();
                    });
                    files.set(row,file);rows.append(row);
                }
            }
            checkCount();
        }
        input.addEventListener('change',()=>{
            addFiles(Array.from(input.files??[]));
            input.value='';
        });
        dropzone.addEventListener('dragover',event=>{
            if(!event.dataTransfer?.types.includes('Files'))return;
            event.preventDefault();
            event.dataTransfer.dropEffect=input.disabled?'none':'copy';
            if(!input.disabled)dropzone.setAttribute('data-drag-over','');
        });
        dropzone.addEventListener('dragleave',event=>{
            if(!(event.relatedTarget instanceof Node) || !dropzone.contains(event.relatedTarget))
                dropzone.removeAttribute('data-drag-over');
        });
        dropzone.addEventListener('drop',event=>{
            if(!event.dataTransfer?.types.includes('Files'))return;
            event.preventDefault();
            dropzone.removeAttribute('data-drag-over');
            addFiles(Array.from(event.dataTransfer.files));
        });
        checkCount();
        form.addEventListener('formdata',event=>{
            event.formData.delete(input.name);
            if(!files.size || input.disabled)return;
            const details=[];
            for(const [row,file] of files){
                event.formData.append(input.name,file);
                details.push(Object.fromEntries(Array.from(row.querySelectorAll<Control>('[data-document-key]'),
                    control=>[control.dataset.documentKey!,control.value])));
            }
            event.formData.append('_documents',JSON.stringify({field:input.name, details}));
        });
    }
}

function appointmentField(form: HTMLFormElement, locale: string, arabic: boolean) {
    const field=form.querySelector<HTMLElement>('[data-appointment-zone]');
    if(!field)return undefined;
    const zone=field.querySelector<HTMLSelectElement>('[data-visitor-zone]')!;
    const month=field.querySelector<HTMLInputElement>('[data-appointment-month]')!;
    const days=field.querySelector<HTMLElement>('[data-appointment-days]')!;
    const status=field.querySelector<HTMLElement>('[data-appointment-result]')!;
    const times=field.querySelector<HTMLSelectElement>('[data-appointment-time]')!;
    const duration=field.dataset.appointmentDuration;
    const formats=new Map<string,Intl.DateTimeFormat>();
    const dateKey=(time:number,timeZone:string)=>{
        let format=formats.get(timeZone);
        if(!format){
            format=new Intl.DateTimeFormat('en-CA',{timeZone,calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'});
            formats.set(timeZone,format);
        }
        const parts=format.formatToParts(time);
        return ['year','month','day'].map(key=>parts.find(part=>part.type===key)!.value).join('-');
    };
    const scheduleZone=field.dataset.appointmentZone!;
    const visitorZone=Intl.DateTimeFormat().resolvedOptions().timeZone || scheduleZone;
    const supported=Intl.supportedValuesOf?.('timeZone')??[
        'America/Los_Angeles','America/New_York','America/Sao_Paulo','Europe/London','Europe/Paris',
        'Africa/Cairo','Asia/Dubai','Asia/Kolkata','Asia/Kuwait','Asia/Singapore','Asia/Tokyo','Australia/Sydney',
    ];
    for(const item of new Set(['UTC',visitorZone,...supported])){
        if(item!==scheduleZone)zone.add(new Option(item,item));
    }
    zone.value=visitorZone;
    month.value=dateKey(Date.now(),zone.value).slice(0,7);
    let controller:AbortController|undefined;
    let slots=new Map<string,Slot[]>();
    let day='';
    const dayLabel=new Intl.NumberFormat(locale);
    const blank=()=>new Option(arabic?'اختر الوقت':'Choose a time','');
    function showTimes(value=''){
        const format=new Intl.DateTimeFormat(locale,{timeZone:zone.value,hour:'numeric',minute:'numeric',timeZoneName:'shortOffset'});
        times.replaceChildren(blank(),...(slots.get(day)??[])
            .map(slot=>new Option(format.format(slot.start),new Date(slot.start).toISOString())));
        if(value && Array.from(times.options).some(option=>option.value===value))times.value=value;
        for(const button of days.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.day===day));
        status.textContent=slots.size?(arabic?('المدة: '+duration+' دقيقة'):duration+' minutes'):(arabic?'لا توجد مواعيد متاحة هذا الشهر.':'No appointments available this month.');
    }
    function draw(value:string){
        day=value?dateKey(Date.parse(value),zone.value):slots.has(day)?day:'';
        days.replaceChildren();
        const base=new Date(month.value+'-01T00:00:00Z');
        const weekdays=new Intl.DateTimeFormat(locale,{timeZone:'UTC',weekday:'short'});
        const dateLabel=new Intl.DateTimeFormat(locale,{timeZone:'UTC',dateStyle:'full'});
        for(let index=0;index<7;index++){
            const label=document.createElement('span');
            label.textContent=weekdays.format(Date.UTC(2025,5,1+index));days.append(label);
        }
        for(let index=0;index<base.getUTCDay();index++)days.append(document.createElement('span'));
        for(let next=new Date(base);next.getUTCMonth()===base.getUTCMonth();next.setUTCDate(next.getUTCDate()+1)){
            const key=next.toISOString().slice(0,10);
            const button=document.createElement('button');
            button.type='button';button.textContent=dayLabel.format(next.getUTCDate());button.dataset.day=key;
            button.setAttribute('aria-label',dateLabel.format(next));button.disabled=!slots.has(key);
            button.addEventListener('click',()=>{day=key;showTimes();times.focus();});
            days.append(button);
        }
        showTimes(value);
    }
    async function load(preserve=''){
        if(!/^\d{4}-\d{2}$/.test(month.value))return;
        controller?.abort();
        const request=new AbortController();
        controller=request;
        times.replaceChildren(blank());
        status.textContent=arabic?'جارٍ تحميل المواعيد…':'Loading available times…';
        try {
            const result=await fetch(form.action+'/availability',{
                method:'POST', headers:{'Content-Type':'application/json'}, signal:request.signal,
                body:JSON.stringify({ticket:(form.elements.namedItem('_ticket') as HTMLInputElement).value,month:month.value,zone:zone.value}),
            });
            if(!result.ok)throw Error();
            const {slots:received}=await result.json() as {slots:Slot[]};
            if(request.signal.aborted)return;
            slots=new Map();
            for(const slot of received){
                const key=dateKey(slot.start,zone.value);
                if(!key.startsWith(month.value+'-'))continue;
                const group=slots.get(key)??[];
                group.push(slot);slots.set(key,group);
            }
            draw(preserve);
        } catch {
            if(!request.signal.aborted){
                slots.clear();days.replaceChildren();status.textContent=arabic?'تعذر تحميل المواعيد.':'Appointments could not be loaded.';
            }
        }
    }
    month.addEventListener('change',()=>void load());
    for(const button of field.querySelectorAll<HTMLButtonElement>('[data-month-shift]')){
        button.addEventListener('click',()=>{
            const selected=new Date(month.value+'-01T00:00:00Z');
            if(!Number.isFinite(selected.getTime()))return;
            selected.setUTCMonth(selected.getUTCMonth()+Number(button.dataset.monthShift));
            month.value=selected.toISOString().slice(0,7);
            void load();
        });
    }
    zone.addEventListener('change',()=>{
        const current=times.value;
        try {
            const targetMonth=dateKey(current?Date.parse(current):Date.now(),zone.value).slice(0,7);
            zone.setCustomValidity('');
            if(current)month.value=targetMonth;
            void load(current);
        } catch { zone.setCustomValidity(arabic?'اختر منطقة زمنية صالحة.':'Choose a valid time zone.');zone.reportValidity(); }
    });
    form.addEventListener('formdata',event=>event.formData.set('_zone',zone.value));
    const panel=form.closest<HTMLElement>('[role="tabpanel"]');
    if(!panel || !panel.hidden && panel.getAttribute('aria-hidden')!=='true')void load();
    else {
        const observer=new MutationObserver(()=>{
            if(panel.hidden || panel.getAttribute('aria-hidden')==='true')return;
            observer.disconnect();void load();
        });
        observer.observe(panel,{attributes:true,attributeFilter:['hidden','aria-hidden']});
    }
    return {
        refresh:()=>load(),
        describe:()=>times.value?new Intl.DateTimeFormat(locale,{timeZone:zone.value,dateStyle:'full',timeStyle:'short'}).format(Date.parse(times.value))+' · '+zone.value:'',
    };
}

export function initializeFormSteps(root: ParentNode) {
    for(const form of root.querySelectorAll<HTMLFormElement>('form.fb-form-shell:has([data-form-step])')){
        if(form.dataset.formStepsReady)continue;
        form.dataset.formStepsReady='true';
        const locale=document.documentElement.lang || 'en';
        const arabic=locale.startsWith('ar');
        const steps=Array.from(form.querySelectorAll<HTMLElement>('[data-form-step]'));
        const navigation=form.querySelector<HTMLElement>('[data-form-navigation]')!;
        const back=navigation.querySelector<HTMLButtonElement>('[data-form-back]')!;
        const next=navigation.querySelector<HTMLButtonElement>('[data-form-next]')!;
        const actions=form.querySelector<HTMLElement>('[data-form-submit]')!;
        const submit=actions.querySelector<HTMLButtonElement>('button')!;
        const progress=form.querySelector<HTMLElement>('[data-form-progress]')!;
        const status=form.querySelector<HTMLElement>('[data-form-status]')!;
        const selectedTime=document.createElement('p');
        selectedTime.dataset.formSelection='';
        progress.after(selectedTime);
        documentFields(form,arabic);
        const appointment=appointmentField(form,locale,arabic);
        let step=0, sending=false;
        function show(index:number,focus=true){
            step=index;
            steps.forEach((section,i)=>{section.hidden=index!==i;});
            const last=index===steps.length-1;
            back.hidden=index===0;
            next.hidden=last;
            actions.hidden=!last;
            submit.disabled=!last;
            progress.textContent=steps.length<2?'':arabic?'الخطوة '+(step+1)+' من '+steps.length:'Step '+(step+1)+' of '+steps.length;
            selectedTime.textContent=index>0?appointment?.describe()??'':'';
            if(focus)steps[index]!.querySelector<HTMLElement>('h3')?.focus();
        }
        const invalid=(section:HTMLElement)=>Array.from(section.querySelectorAll<Control>('input,select,textarea'))
            .find(control=>!control.disabled && !control.validity.valid);
        navigation.hidden=false;form.noValidate=true;
        show(0,false);
        back.addEventListener('click',()=>show(step-1));
        next.addEventListener('click',()=>{
            const error=invalid(steps[step]!);
            if(error)error.reportValidity();else show(step+1);
        });
        form.addEventListener('submit',async event=>{
            event.preventDefault();
            if(sending)return;
            if(step!==steps.length-1){next.click();return;}
            for(const [index,section] of steps.entries()){
                const error=invalid(section);
                if(error){show(index);error.reportValidity();return;}
            }
            sending=true;submit.disabled=true;
            status.textContent=arabic?'جارٍ الإرسال…':'Submitting…';
            try{
                const data=new FormData(form);
                const payload=form.enctype==='multipart/form-data'?data:new URLSearchParams(Array.from(data,([key,value])=>[key,String(value)]));
                const result=await fetch(form.action,{method:'POST',body:payload,headers:{Accept:'text/plain'}});
                status.textContent=await result.text();
                if(result.ok){
                    for(const section of steps)section.hidden=true;
                    navigation.hidden=true;actions.hidden=true;
                    status.tabIndex=-1;status.focus();
                }else if(result.status===409 && result.headers.get('X-Frontbase-Booking')==='slot_unavailable'){
                    show(0);void appointment?.refresh();
                }
            }catch{status.textContent=arabic?'تعذر تأكيد الإرسال. حاول مرة أخرى.':'Submission could not be confirmed. Try again.';}
            finally{sending=false;submit.disabled=actions.hidden;}
        });
    }
}
