import { publicFormDraftSchema } from '@frontbase/edge-core';
import { useBuilderStore } from '@/stores/builder';
import { findComponent, inheritedVersionOwner } from '@/lib/tree-utils';
import { attachFieldOrdering, moveFormField } from './fieldOrdering';

export function attachCanvasFormFields(doc: Document) {
    const cleanups: Array<() => void> = [];
    const ownerSelector = '[data-fb-public-form-draft], [data-react-component="Form"]';
    for (const grid of doc.querySelectorAll<HTMLElement>('.fb-form-grid')) {
        const id = grid.closest(ownerSelector)?.id;
        if (!id) continue;
        const editable = () => {
            const state = useBuilderStore.getState();
            const nodes = state.pages.find(page => page.id === state.currentPageId)?.layoutData?.content;
            if (state.isPreviewMode || state.elementPickerMode?.active || state.scrollTargetSelectionMode || !nodes ||
                (state.editingVersions?.[id] && state.editingVersions[id] !== 'default') ||
                inheritedVersionOwner(nodes,id,state.editingVersions ?? {})) return;
            const node = findComponent(nodes,id);
            if (node?.type !== 'Form') return;
            const parsed = publicFormDraftSchema.safeParse(node.props.publicFormDraft);
            if(node.props.publicFormDraft !== undefined && !parsed.success)return;
            return {node, custom:parsed.success ? parsed.data : undefined};
        };
        const open = (event: Event) => {
            const row = (event.target as Element).closest<HTMLElement>('[data-form-field]');
            if (!row || row.parentElement !== grid || !editable()) return;
            event.preventDefault();
            event.stopPropagation();
            if ((event.target as Element).closest('[data-field-grip]')) return;
            const state = useBuilderStore.getState();
            state.setSelectedComponentId(id);
            state.setFocusedField({componentId:id,fieldName:row.dataset.formField!});
        };
        // Disabled inputs in the inert preview cannot receive clicks. Route author clicks to their field wrapper.
        // Browsers can suppress click delivery throughout a disabled fieldset.
        // Inputs are individually disabled by the preview renderer and stay inert.
        const fieldset=grid.closest('fieldset');
        const wasDisabled=fieldset?.disabled;
        if(fieldset)fieldset.disabled=false;
        const style = doc.createElement('style');
        style.textContent = '.fb-form-grid [data-form-field]{position:relative;cursor:pointer}.fb-form-grid :is(input,select,textarea){pointer-events:none}.fb-form-grid [data-field-grip]{position:absolute;inset-inline-end:0;top:0;z-index:1;cursor:grab;touch-action:none;background:Canvas;color:CanvasText;border:1px solid GrayText;border-radius:4px;padding:1px 5px;font:16px sans-serif}';
        grid.before(style);
        const grips: HTMLElement[] = [];
        for (const row of Array.from(grid.children) as HTMLElement[]) {
            if (!row.dataset.formField) continue;
            const grip = doc.createElement('span');
            grip.dataset.fieldGrip = '';
            grip.tabIndex = 0;
            grip.setAttribute('role','button');
            grip.setAttribute('aria-label','Reorder '+row.dataset.formField+' with up or down arrow');
            grip.textContent = '⠿';
            row.append(grip);
            grips.push(grip);
        }
        // Run before document's generic component selection in capture phase.
        const capture = (e: Event) => { if (grid.contains(e.target as Node)) open(e); };
        doc.addEventListener('click',capture,true);
        const stop = attachFieldOrdering(grid,(source,target) => {
            const form = editable();
            if (!form) return;
            const update=useBuilderStore.getState().updateComponent;
            if(form.custom){
                const next=moveFormField(form.custom,source,target);
                if(next!==form.custom)update(id,{publicFormDraft:next});
            }else{
                const visible=Array.from(grid.children).map(row=>(row as HTMLElement).dataset.formField).filter((key):key is string=>Boolean(key));
                const saved:string[]=Array.isArray(form.node.props.fieldOrder)?form.node.props.fieldOrder:[];
                const order=[...new Set([...saved,...visible])];
                const from=order.indexOf(source),to=order.indexOf(target);
                if(from<0 || to<0 || from===to)return;
                order.splice(from,1);
                order.splice(to,0,source);
                update(id,{fieldOrder:order});
            }
        });
        cleanups.push(() => {stop(); doc.removeEventListener('click',capture,true); style.remove(); if(fieldset)fieldset.disabled=!!wasDisabled; grips.forEach(grip=>grip.remove());});
    }
    return () => cleanups.forEach(cleanup => cleanup());
}
