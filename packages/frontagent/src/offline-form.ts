import { ordinaryFields, offlineCollection } from './offline/records';
import { visitorStore, visitorEnrollment, submissionKey, enqueueSubmission } from './visitor-offline';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

// Resolve fresh controls on each action. Never serialize a whole form, signed
// ticket, file, consent, anti-spam field or button into a replicated record.
function controls(form: HTMLFormElement, names: readonly string[]) {
    if (!(form instanceof HTMLFormElement)) throw Error('Expected a form.');
    const elements = Array.from(form.elements);
    return names.map(name => {
        const matches = elements.filter(node => node.getAttribute('name') === name);
        const el = matches[0];
        if (matches.length !== 1 || !form.contains(el) || el.matches(':disabled')
            || el.closest('[hidden],[inert],[aria-hidden="true"]')
            || el.hasAttribute('readonly') || el.hasAttribute('mask')
            || !(el instanceof HTMLInputElement && ['text','search','email','tel','url','number','date'].includes(el.type)
                || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement && !el.multiple)
            || /(?:^|\s)(?:off|cc-\S+|one-time-code|.*password|webauthn)(?:\s|$)/i.test(el.autocomplete))
            throw Error('Offline form fields must be unique, editable ordinary text fields or single choices.');
        return el as Field;
    });
}

/** Store an editable personal draft. Restoring never submits the form. */
export async function openOfflineForm(profileId: string, formId: string, fields: readonly string[]) {
    if (!Array.isArray(fields) || fields.some(name => typeof name !== 'string')
        || new Set(fields).size !== fields.length) throw Error('Invalid offline form fields.');
    const names = Object.keys(ordinaryFields(Object.fromEntries(fields.map(name => [name, '']))));
    submissionKey(formId,'draft');
    const store = await visitorStore(profileId);
    const check = visitorEnrollment(profileId);
    const drafts = offlineCollection(store,'form-drafts');
    function read(form:HTMLFormElement) {
        check();
        return ordinaryFields(Object.fromEntries(controls(form,names).map(el=>[el.name,el.value])));
    }
    // Store only the current receipt ID in the scoped device store. A crash
    // between saving this ID and enqueueing can safely retry the same ID.
    const slot = 'inbox-receipt:' + formId;
    return {
        async inbox(form:HTMLFormElement, action:'inbox'|'receipt'|'next') {
            if (!['inbox','receipt','next'].includes(action)) throw Error('Invalid inbox action.');
            check();
            return navigator.locks.request('frontbase:'+slot,async()=>{
                check();
                let id=await store.getLocal<string>(slot);
                check();
                const status = id ? await store.submissionStatus(submissionKey(formId,id)) : 'missing';
                check();
                if (action==='receipt') return status;
                if (action==='next') {
                    if (status!=='synced') return status;
                    await store.removeLocal(slot);
                    return 'ready' as const;
                }
                if (!id) {
                    id=crypto.randomUUID();
                    await store.putLocal(slot,id);
                }
                check();
                await this.queue(form,id);
                return this.receipt(id);
            });
        },
        async save(form:HTMLFormElement) {
            await drafts.put(formId,read(form));
        },
        async restore(form:HTMLFormElement) {
            check();
            const before = controls(form,names).map(el=>el.value);
            const data = await drafts.get(formId);
            check();
            if (!data) return false;
            const targets = controls(form,names);
            if (Object.keys(data).length !== names.length || targets.some((el,i)=>{
                if (before[i] !== el.value || !Object.hasOwn(data, el.name)) return true;
                const copy = el.cloneNode(true) as Field;
                copy.value = data[el.name]!;
                return copy.value !== data[el.name] || (copy instanceof HTMLSelectElement &&
                    (!copy.selectedOptions.length || copy.selectedOptions[0]!.matches(':disabled')));
            })) throw Error('The form changed. Review the saved draft before restoring it.');
            targets.forEach(el=>{ el.value=data[el.name]!; });
            return true;
        },
        async clear() { check(); await drafts.remove(formId); },
        async sync() { check(); await store.sync(); check(); },
        async pending() { check(); return drafts.pending(formId); },
        async conflicts() { check(); return (await drafts.conflicts()).filter(c=>c.id===formId); },
        async resolve(op:string,choice:'keep-local'|'keep-server') {
            check();
            if (!(await drafts.conflicts()).some(c=>c.id===formId && c.op===op)) throw Error('Unknown form conflict.');
            check();
            await drafts.resolve(op,choice);
        },
        // Inbox-only forms can explicitly queue a submission. A native
        // workflow needs a fresh online ticket and normal server validation.
        async queue(form:HTMLFormElement, submissionId:string) {
            const data=read(form);
            if (form.hasAttribute('action') || form.querySelector('[formaction], [name="_ticket"]')
                || !HTMLFormElement.prototype.checkValidity.call(form))
                throw Error('This form requires regular submission or field corrections.');
            check();
            return enqueueSubmission(store,formId,data,submissionId);
        },
        async receipt(submissionId:string) {
            check();
            return store.submissionStatus(submissionKey(formId,submissionId));
        },
    };
}
