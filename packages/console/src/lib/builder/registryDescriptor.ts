/** Builder owns the wire projection and generates the stock controls at build time. */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { reshapeRegistryDescriptor } from '@frontbase/builder/descriptor';
import type { ComponentDescriptor, PropDefinition, RegistryDescriptor } from '@frontbase/builder/descriptor';
import { builtins } from '@frontbase/builder/descriptor/builtins';
import type { PropertyFieldConfig } from '@/components/builder/registry/propertySchemas';
import { fetchRegistry } from './builderApi';

export { reshapeRegistryDescriptor };
export type {
    RegistryDescriptor, ComponentDescriptor, PropType as FrameworkPropType,
    SelectOption as FrameworkSelectOption,
} from '@frontbase/builder/descriptor';
export type FrameworkPropDefinition = Omit<PropDefinition, 'label' | 'type'> & { label?: string; type: string };

// Never merge individual props. A host can deliberately omit a field or give a type zero fields.
export function withBuiltins(remote: RegistryDescriptor | null): RegistryDescriptor {
    if (!remote) return builtins;
    return { components: { ...builtins.components, ...remote.components } };
}

interface RegistryRead {
    cached?: RegistryDescriptor;
    pending?: Promise<RegistryDescriptor | null>;
}

// No persistent storage or reuse across project objects. Failed reads are retryable.
const defaultScope = {};
const reads = new WeakMap<object, RegistryRead>();
export function fetchRegistryDescriptor(scope: object = defaultScope): Promise<RegistryDescriptor | null> {
    const read: RegistryRead = reads.get(scope) ?? {};
    if (read.cached) return Promise.resolve(read.cached);
    if (read.pending) return read.pending;
    reads.set(scope, read);
    read.pending = fetchRegistry().then(reshapeRegistryDescriptor).then(remote => {
        if (!remote) return null;
        read.cached = withBuiltins(remote);
        return read.cached;
    }).catch(() => null).finally(() => { delete read.pending; });
    return read.pending;
}

export function getCachedRegistryDescriptor(scope: object = defaultScope): RegistryDescriptor | null {
    return reads.get(scope)?.cached ?? null;
}

export function getDescriptorComponent(type: string, scope: object = defaultScope): ComponentDescriptor | undefined {
    const { components } = getCachedRegistryDescriptor(scope) ?? builtins;
    return Object.prototype.hasOwnProperty.call(components, type) ? components[type] : undefined;
}

export function useRegistryDescriptor(project?: object | null): RegistryDescriptor {
    // A panel without a loaded project may outlive a login transition.
    const scope = useMemo(() => project ?? {}, [project]);
    const subscribe = useCallback((notify: () => void) => {
        const load = () => { void fetchRegistryDescriptor(scope).then(notify); };
        load();
        window.addEventListener('online', load);
        return () => window.removeEventListener('online', load);
    }, [scope]);
    const snapshot = () => getCachedRegistryDescriptor(scope) ?? builtins;
    return useSyncExternalStore(subscribe, snapshot, () => builtins);
}

// ---------------------------------------------------------------------------
// Mapper: framework PropDefinition → PropertyFieldConfig
// ---------------------------------------------------------------------------

/**
 * Convert a framework `PropDefinition` into a `PropertyFieldConfig`
 * the SchemaDrivenProperties engine can render.
 *
 * Returns `null` when the prop should NOT appear in the Properties panel:
 *  - hidden and read-only props,
 *  - `styleTarget: 'stylesData'` props (edited in the Styling tab — root CSS),
 *  - types without a clean UI primitive (`array`/`object`/`multiselect`/`date`),
 *    which need bespoke editors (e.g. Select.options, DataTable.columns).
 *
 * For `select` props with no options, returns null (nothing to choose).
 */
export function mapPropDefinitionToFieldConfig(
    prop: FrameworkPropDefinition
): PropertyFieldConfig | null {
    if (prop.hidden || prop.readOnly) return null;
    // Root-level CSS props live on the Styling tab, not the Properties panel.
    if (prop.styleTarget === 'stylesData') return null;

    const base = {
        name: prop.name,
        label: prop.label ?? prop.name,
        placeholder: prop.placeholder,
        defaultValue: prop.default,
        group: prop.group,
        description: prop.description,
    };

    switch (prop.type) {
        case 'text':
        case 'url':
            // Variable-capable text input (shows the "@ for variables" hint).
            return { ...base, type: 'text', syntaxContext: 'output' };

        case 'textarea':
            return { ...base, type: 'text', syntaxContext: 'output', multiline: true };

        case 'code':
        case 'richtext':
            // Multi-line, non-variable text (embed HTML, custom CSS fragments).
            return { ...base, type: 'textarea', rows: 6 };

        case 'number':
            return {
                ...base,
                type: 'number',
                min: prop.min,
                max: prop.max,
            };

        case 'boolean':
            return { ...base, type: 'boolean' };

        case 'select': {
            if (!prop.options || prop.options.length === 0) return null;
            return {
                ...base,
                type: 'select',
                options: prop.options.map((o) => ({ value: o.value, label: o.label, disabled: o.disabled })),
            };
        }

        case 'color':
            return { ...base, type: 'color' };

        case 'image':
            // Image sources support the nearest record scope.
            return { ...base, type: 'text', syntaxContext: 'output' };

        // No clean primitive yet — skip (component keeps bespoke editor or default).
        case 'multiselect':
        case 'array':
        case 'object':
        case 'date':
            return null;

        default:
            return null;
    }
}

/**
 * Map all editable props for a component into renderable field configs,
 * preserving the framework's declaration order and dropping skipped props.
 */
export function mapComponentPropsToFields(
    descriptor: ComponentDescriptor
): PropertyFieldConfig[] {
    return descriptor.editable.props
        .map(mapPropDefinitionToFieldConfig)
        .filter((f): f is PropertyFieldConfig => f !== null);
}
