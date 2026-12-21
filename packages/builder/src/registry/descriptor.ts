/** Browser-safe projection. No renderers, registration, validators or host imports. */
import type { PropDefinition, PropType } from './EditableSchema.js';
export type { PropDefinition, PropType, SelectOption } from './EditableSchema.js';

export interface ComponentDescriptor {
    displayName: string;
    category: string;
    description?: string;
    editable: { props: PropDefinition[] };
}

export interface RegistryDescriptor {
    components: Record<string, ComponentDescriptor>;
}

function record(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function key(value: unknown): value is string {
    return typeof value === 'string' && !!value.trim() && value !== 'prototype' && !(value in Object.prototype);
}

const controls = {
    text: true, textarea: true, number: true, boolean: true, select: true,
    multiselect: true, color: true, date: true, image: true, url: true,
    code: true, richtext: true, array: true, object: true,
} satisfies Record<PropType, true>;

function control(value: unknown): value is PropType {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(controls, value);
}

// Project only authoring metadata. In particular never transport server validators.
function property(raw: unknown): PropDefinition | null {
    if (!record(raw) || !key(raw.name) || !control(raw.type)) return null;
    const prop: PropDefinition = { name: raw.name, label: raw.name, type: raw.type };
    for (const field of ['label', 'description', 'group', 'placeholder'] as const) {
        const value = raw[field];
        if (value === undefined) continue;
        if (typeof value !== 'string') return null;
        prop[field] = value;
    }
    for (const field of ['required', 'readOnly', 'hidden'] as const) {
        const value = raw[field];
        if (value === undefined) continue;
        if (typeof value !== 'boolean') return null;
        prop[field] = value;
    }
    for (const field of ['max', 'min', 'step'] as const) {
        const value = raw[field];
        if (value === undefined) continue;
        if (typeof value !== 'number' || !Number.isFinite(value)) return null;
        prop[field] = value;
    }
    if (raw.styleTarget !== undefined) {
        if (raw.styleTarget !== 'prop' && raw.styleTarget !== 'stylesData') return null;
        prop.styleTarget = raw.styleTarget;
    }
    if (raw.default !== undefined) {
        if (raw.default !== null && typeof raw.default === 'object'
            && !['array', 'object', 'multiselect'].includes(raw.type)) return null;
        prop.default = raw.default;
    }
    if (raw.options !== undefined) {
        if (!Array.isArray(raw.options)) return null;
        prop.options = [];
        const values = new Set<string>();
        for (const option of raw.options) {
            if (!record(option) || typeof option.label !== 'string' || typeof option.value !== 'string' || !option.value) return null;
            if (values.has(option.value)) return null;
            values.add(option.value);
            if (option.disabled !== undefined && typeof option.disabled !== 'boolean') return null;
            if (option.icon !== undefined && typeof option.icon !== 'string') return null;
            prop.options.push({
                label: option.label, value: option.value,
                ...(option.disabled !== undefined && { disabled: option.disabled }),
                ...(option.icon !== undefined && { icon: option.icon }),
            });
        }
    }
    return prop;
}

/** Flat agent export, wrapped array, or keyed editor descriptor. Never cache partial corruption. */
export function reshapeRegistryDescriptor(data: unknown): RegistryDescriptor | null {
    const source = record(data) ? data.components : data;
    const entries = Array.isArray(source)
        ? source.map((item: unknown) => [record(item) ? item.type : undefined, item] as const)
        : record(source) ? Object.entries(source) : [];
    if (!entries.length) return null;
    const components: RegistryDescriptor['components'] = Object.create(null);
    for (const [type, item] of entries) {
        if (!key(type) || components[type] || !record(item) || (item.type !== undefined && item.type !== type)) return null;
        const props = record(item.editable) ? item.editable.props : item.props;
        if (!Array.isArray(props)) return null;
        const { displayName = type, category = 'basic', description } = item;
        if (typeof displayName !== 'string' || typeof category !== 'string'
            || (description !== undefined && typeof description !== 'string')) return null;
        const fields: PropDefinition[] = [];
        const names = new Set<string>();
        for (const raw of props) {
            const prop = property(raw);
            if (!prop || names.has(prop.name)) return null;
            fields.push(prop);
            names.add(prop.name);
        }
        components[type] = { displayName, category, ...(description !== undefined && { description }), editable: { props: fields } };
    }
    return { components };
}

/** Read old drafts without changing a stored key or turning arbitrary fallback copy into a person's name. */
export function panelValues(type: string, props: Record<string, unknown>): Record<string, unknown> {
    if (type === 'Heading' && typeof props.level === 'string' && /^h[1-6]$/i.test(props.level)) {
        return { ...props, level: props.level.slice(1) };
    }
    if (type === 'Input' && props.type === undefined && typeof props.inputType === 'string') {
        return { ...props, type: props.inputType };
    }
    return props;
}
