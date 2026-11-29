import { arrayMove } from '@dnd-kit/sortable';
import type { PublicFormDraft } from '@frontbase/edge-core';

export function moveFormField(form: PublicFormDraft, source: string, target: string) {
    const from = form.fields.findIndex(field => field.name === source);
    const to = form.fields.findIndex(field => field.name === target);
    return from < 0 || to < 0 || from === to ? form : { ...form, fields: arrayMove(form.fields, from, to) };
}

// Bind to the owning document so the same interaction works inside the Builder iframe.
export function attachFieldOrdering(root: HTMLElement, move: (source: string, target: string) => void) {
    const doc = root.ownerDocument;
    let active: { id: number; field: HTMLElement; grip: HTMLElement } | undefined;
    let target: HTMLElement | null = null;
    const hit = (node: Element | null) => {
        const row = node?.closest<HTMLElement>('[data-form-field]');
        return row?.parentElement === root ? row : null;
    };
    const clear = () => {
        if (target) target.style.removeProperty('outline');
        target = null;
        if (active) {
            active.field.style.removeProperty('opacity');
            if (active.grip.hasPointerCapture(active.id)) active.grip.releasePointerCapture(active.id);
        }
        active = undefined;
    };
    const down = (e: PointerEvent) => {
        const grip = (e.target as Element)?.closest<HTMLElement>('[data-field-grip]');
        const field = hit(grip ?? null);
        if (!field || !grip || !e.isPrimary || e.button !== 0) return;
        e.preventDefault();
        grip.setPointerCapture(e.pointerId);
        active = {id:e.pointerId, field, grip};
        field.style.opacity = '0.55';
    };
    const over = (e: PointerEvent) => {
        if (active?.id !== e.pointerId) return;
        if (target) target.style.removeProperty('outline');
        target = hit(doc.elementFromPoint(e.clientX, e.clientY));
        if (target && target !== active.field) target.style.outline = '2px solid #2563eb';
    };
    const up = (e: PointerEvent) => {
        if (!active || active.id !== e.pointerId) return;
        const source = active.field.dataset.formField!;
        const destination = hit(doc.elementFromPoint(e.clientX, e.clientY))?.dataset.formField;
        clear();
        if (destination && destination !== source) move(source, destination);
    };
    const key = (e: KeyboardEvent) => {
        if (!(e.target as Element)?.closest('[data-field-grip]')) return;
        const field = hit(e.target as Element);
        if (!field || !['ArrowUp','ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        const sibling = e.key === 'ArrowUp' ? field.previousElementSibling : field.nextElementSibling;
        const destination = hit(sibling)?.dataset.formField;
        if (destination) move(field.dataset.formField!, destination);
    };
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', over);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', clear);
    root.addEventListener('lostpointercapture', clear);
    root.addEventListener('keydown', key);
    return () => {
        root.removeEventListener('pointerdown', down);
        root.removeEventListener('pointermove', over);
        root.removeEventListener('pointerup', up);
        root.removeEventListener('pointercancel', clear);
        root.removeEventListener('lostpointercapture', clear);
        root.removeEventListener('keydown', key);
        clear();
    };
}
