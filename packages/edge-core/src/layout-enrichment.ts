/**
 * Revert everything enrichLayoutBindings added — the save-path counterpart to
 * enrich-on-read. The console builder round-trips the layout it holds, so
 * without this the baked dataRequest and the normalization copies would be
 * persisted into stored layouts, where a stale queryConfig (old table, old
 * columns) could shadow later binding edits. Removes ONLY our artifacts:
 *   - comp.binding when props.binding also exists (the normalization alias —
 *     the builder authors props.binding, never both);
 *   - binding.dataRequest when it is OURS (proxy + empty url). A pre-existing
 *     dataRequest (e.g. a legacy direct-strategy request) is left alone;
 *   - binding.columns + the schemaSnapshot flag when the schema bake set them
 *     (authored columns never carry the flag);
 *   - binding.columnOrder when it duplicates `columns`;
 *   - binding.datasourceId when a dataSourceId/datasource_id variant remains.
 * Accepts a JSON string layout (parse → strip → re-stringify). Mutates in
 * place; returns the same value (same type as the input).
 */
export function stripLayoutEnrichment(layout: unknown): unknown {
    if (typeof layout === 'string') {
        try { return JSON.stringify(stripLayoutEnrichment(JSON.parse(layout))); } catch { return layout; }
    }
    if (!layout || typeof layout !== 'object') return layout;

    const stripBinding = (b: Record<string, unknown>): void => {
        const dr = b.dataRequest as Record<string, unknown> | undefined;
        const ours = !!(dr && typeof dr === 'object' && dr.fetchStrategy === 'proxy' && !dr.url);
        if (ours) {
            delete b.dataRequest;
            // Remove the schema snapshot bake when its marker is present — and
            // only then (authored Form columns are objects too; shape cannot
            // tell them apart, the flag can).
            if (b.schemaSnapshot === true) {
                delete b.columns;
                delete b.schemaSnapshot;
            }
        }
        if (Array.isArray(b.columnOrder) && Array.isArray(b.columns)
            && JSON.stringify(b.columnOrder) === JSON.stringify(b.columns)) {
            delete b.columnOrder;
        }
        if (b.datasourceId !== undefined && (b.dataSourceId !== undefined || b.datasource_id !== undefined)) {
            delete b.datasourceId;
        }
    };

    const walk = (node: unknown): void => {
        if (Array.isArray(node)) {
            node.forEach(walk);
            return;
        }
        if (!node || typeof node !== 'object') return;
        const comp = node as Record<string, unknown>;

        const props = comp.props;
        if (props && typeof props === 'object' && !Array.isArray(props)) {
            if ((props as Record<string, unknown>).binding && comp.binding) {
                delete comp.binding; // our normalization alias — props.binding is authoritative
            }
        }
        const binding = comp.binding ?? (props && typeof props === 'object' && !Array.isArray(props)
            ? (props as Record<string, unknown>).binding : undefined);
        if (binding && typeof binding === 'object' && !Array.isArray(binding)) {
            stripBinding(binding as Record<string, unknown>);
        }

        for (const value of Object.values(comp)) {
            if (value && typeof value === 'object') walk(value);
        }
    };

    walk(layout);
    return layout;
}
