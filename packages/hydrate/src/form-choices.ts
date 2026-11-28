/** Bind only authored dependent selects. Each form owns its own controls and values. */
export function initializeDependentChoices(root: ParentNode) {
    for (const form of root.querySelectorAll<HTMLFormElement>('form.fb-form-shell')) {
        for (const phone of form.querySelectorAll<HTMLElement>('.fb-phone')) {
            const select=phone.querySelector('select')!;
            const sync=()=>{
                const option=select.selectedOptions[0];
                phone.querySelector('[data-phone-flag]')!.textContent=option?.dataset.flag??'🌐';
                phone.querySelector('[data-phone-dial]')!.textContent=option?.dataset.dial??'';
            };
            select.addEventListener('change',sync);
            form.addEventListener('reset',()=>queueMicrotask(sync));
            sync();
        }
        if(form.hasAttribute('data-record-edit')){
            const changed=new Set<string>();
            const mark=(event:Event)=>{
                const target=event.target;
                const field=target instanceof Element?target.closest<HTMLElement>('[data-form-field]'):null;
                if(field?.dataset.formField)changed.add(field.dataset.formField);
            };
            form.addEventListener('input',mark);form.addEventListener('change',mark);
            form.addEventListener('formdata',event=>{
                for(const key of changed)event.formData.append('_changed',key);
            });
        }
        const conditional=form.querySelectorAll<HTMLElement>('[data-show-when]');
        if(conditional.length){
            const visibility=()=>{
                const values=new FormData(form);
                for(const field of conditional){
                    const hidden=values.get(field.dataset.showWhen!)!==field.dataset.showEquals;
                    field.hidden=hidden;
                    for(const input of field.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea')){
                        if(hidden && !input.disabled){input.disabled=true;input.dataset.hiddenByCondition='';}
                        if(!hidden && input.hasAttribute('data-hidden-by-condition')){input.disabled=false;delete input.dataset.hiddenByCondition;}
                    }
                }
            };
            visibility();form.addEventListener('input',visibility);form.addEventListener('change',visibility);
        }
        form.addEventListener('invalid',event=>{
            const input=event.target;
            if(input instanceof HTMLInputElement && input.validity.patternMismatch && input.title)input.setCustomValidity(input.title);
        },true);
        form.addEventListener('input',event=>{
            const input=event.target;
            if(input instanceof HTMLInputElement && input.validity.customError && input.pattern)input.setCustomValidity('');
        });
        const children = [...form.querySelectorAll<HTMLElement>('[data-choice-parent]')];
        if (!children.length) continue;
        const update = (name: string) => {
            const control = form.elements.namedItem(name);
            const value = control instanceof RadioNodeList || control instanceof HTMLSelectElement ||
                (control instanceof HTMLInputElement && (control.type !== 'radio' || control.checked)) ? control.value : '';
            for (const child of children.filter(field=>field.dataset.choiceParent===name)) {
                const field = child.dataset.formField!;
                const select = child.querySelector('select');
                if (select) select.selectedIndex = -1;
                for (const item of child.querySelectorAll<HTMLOptionElement|HTMLInputElement>('option, input[type="radio"]')) {
                    const allowed = Boolean(value && value !== '__other__' && (!item.dataset.optionParent || item.dataset.optionParent===value));
                    item.disabled = !allowed;
                    if (item instanceof HTMLOptionElement) {
                        item.hidden = !allowed;
                        item.selected = !item.value && !select?.multiple;
                    } else {
                        item.checked = false;
                        if (item.parentElement) item.parentElement.hidden = !allowed;
                    }
                }
                const note = child.querySelector<HTMLInputElement>('.fb-form-other input');
                if (note) note.value = '';
                update(field);
            }
        };
        const parents = new Set(children.map(child=>child.dataset.choiceParent!));
        parents.forEach(name=>{if (!children.some(child=>child.dataset.formField===name)) update(name);});
        form.addEventListener('change', event=>{
            const control = event.target;
            if ((control instanceof HTMLInputElement || control instanceof HTMLSelectElement) && parents.has(control.name))
                update(control.name);
        });
    }
}
