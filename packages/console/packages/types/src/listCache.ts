// Shared by the console and hydrated components. Freshness is independent of
// offline retention, permissions, explicit refresh and configured polling.
export const LIST_STALE_MS = 10 * 60_000;

export interface ListScope {
    dataSourceId?: string | number;
    sourceSchema?: string | null;
    tableName?: string;
}

const root = ['list-data-v1'] as const;

// Full responses may include rows the user never saw. Skip both new and
// legacy list entries when persisting or restoring the console query cache.
export function isListResponse(key?: readonly unknown[]) {
    return !!key && (key[0] === root[0] || (key[0] === 'tableData' && key.length >= 5) ||
        key[0] === 'grid-data-v4' || key[0] === 'datatable-live-v2' || key[0] === 'filter-options');
}

export function listCacheKey(scope?: ListScope | null) {
    return [...root, String(scope?.dataSourceId ?? ''), scope?.sourceSchema ?? '', scope?.tableName ?? ''] as const;
}

// React Query's prefix match invalidates every page, language, view and set of
// filter choices for the affected table. Keep the exact request in the suffix.
export function listInvalidation(scope?: ListScope) {
    return { queryKey: scope ? listCacheKey(scope) : root };
}
