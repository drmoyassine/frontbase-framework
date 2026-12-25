import { LIST_STALE_MS, listCacheKey } from '@frontbase/types';
import { requestPageList } from '@frontbase/types';
import { useQuery } from '@tanstack/react-query';
import type { FilterConfig, DataRequest } from '../types';

/**
 * Resolve {{ENV_VAR}} placeholders in a string
 */
function resolveEnvVars(template: string): string {
    if (typeof window === 'undefined') {
        return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
            return (process.env as Record<string, string>)[key] || '';
        });
    }
    return template;
}

export function pageListChoices(binding?:{_pageScopedList?:boolean;_localePath?:string;componentId?:string;_blockVersionId?:string}) {
    if(binding?._pageScopedList&&binding._localePath&&binding.componentId)return {path:binding._localePath,componentId:binding.componentId,versionId:binding._blockVersionId??'default'};
}

interface UseFilterOptionsOptions {
    mode: 'builder' | 'edge';
    filters: FilterConfig[];
    tableName?: string;
    dataSourceId?: string;
    binding?: { sourceSchema?:string; viewId?:string; _localePath?:string; refreshInterval?:number } | null;
    cascadingFilters?: Record<string, any>;
    searchQuery?: string;
    pageList?:{path:string;componentId:string;versionId:string};
    enabled?: boolean;
}

/**
 * Fetch filter options for dropdown/multiselect filters
 * Supports cascading filters (options update based on other filter values)
 */
export function useFilterOptions({
    mode,
    filters,
    tableName,
    dataSourceId, binding,
    cascadingFilters = {},
    searchQuery,
    pageList, enabled = true,
}: UseFilterOptionsOptions) {
    return useQuery({
        queryKey: [...listCacheKey({dataSourceId,tableName,sourceSchema:binding?.sourceSchema}),
            'filter-options', mode, pageList, binding?.viewId, binding?._localePath, filters, pageList?null:cascadingFilters, pageList?null:searchQuery],
        queryFn: async ({signal}) => {
            const options: Record<string, { label: string; value: string }[]> = {};

            if(pageList) {
                const choices=filters.filter(f=>['dropdown','multiselect'].includes(f.filterType)&&!f.options?.length).map(f=>f.column);
                if(!choices.length)return options;
                const res=await requestPageList(pageList.path,{componentId:pageList.componentId,versionId:pageList.versionId,page:0,pageSize:1,filters:[],choices},signal);
                if(!res.ok)throw Error('Filter choices could not be loaded.');
                const {rows}=await res.json();
                for(const column of choices) {
                    const values=new Set<string>();
                    for(const row of rows){
                        const raw=row[column];
                        if(raw==null)continue;
                        const entries=Array.isArray(raw)?raw:filters.some(f=>f.column===column&&f.filterType==='multiselect')?String(raw).split(','):[String(raw)];
                        for(const item of entries){const value=String(item).trim();if(value)values.add(value);}
                    }
                    options[column]=[...values].sort((a,b)=>a.localeCompare(b)).map(value=>({value,label:value}));
                }
                return options;
            }
            for (const filter of filters) {
                // Only fetch for dropdown/multiselect with dynamic options
                if (!['dropdown', 'multiselect'].includes(filter.filterType)) continue;
                if (!filter.optionsDataRequest) {
                    // Use static options if no data request
                    if (filter.options) {
                        options[filter.column] = (filter.options as any[]).map((opt: any) =>
                            typeof opt === 'string' ? { label: opt, value: opt } : opt
                        );
                    }
                    continue;
                }

                // Build cascading filter context (exclude current filter)
                const otherFilters = Object.entries(cascadingFilters)
                    .filter(([col]) => col !== filter.column)
                    .filter(([_, val]) => val !== undefined && val !== null && val !== '')
                    .map(([column, value]) => {
                        const filterConfig = filters.find((f) => f.column === column);
                        return {
                            column,
                            filterType: filterConfig?.filterType || 'text',
                            value,
                        };
                    });

                // Build request body
                const requestBody: Record<string, any> = {
                    ...filter.optionsDataRequest.body,
                    filters: otherFilters,
                };

                // Add search context if active
                if (searchQuery?.trim()) {
                    requestBody.search_query = searchQuery;
                }

                let rawOptions: any[] = [];

                if (mode === 'edge') {
                    // Edge mode: use /api/data/execute
                    const url = resolveEnvVars(filter.optionsDataRequest.url);
                    const headers: Record<string, string> = {};
                    for (const [k, v] of Object.entries(filter.optionsDataRequest.headers || {})) {
                        headers[k] = resolveEnvVars(v);
                    }

                    const response = await fetch('/api/data/execute', {
                        method: 'POST', signal,
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            dataRequest: {
                                ...filter.optionsDataRequest,
                                url,
                                headers,
                                body: requestBody,
                            },
                        }),
                    });

                    if (!response.ok) throw Error('Filter choices could not be loaded.');
                    const result = await response.json();
                    if (result.success) {
                        rawOptions = result.data?.rows || result.data || [];
                    } else throw Error('Filter choices could not be loaded.');
                } else {
                    // Builder mode: fetch distinct values from the Frontbase API
                    const response = await fetch(
                        `/api/sync/datasources/${dataSourceId}/tables/${tableName}/columns/${filter.column}/distinct`, {signal}
                    );
                    if (response.ok) {
                        const result = await response.json();
                        rawOptions = result.values || [];
                    } else throw Error('Filter choices could not be loaded.');
                }

                // Normalize options
                if (Array.isArray(rawOptions)) {
                    options[filter.column] = rawOptions.map((val: any) => {
                        const strVal =
                            val !== null && typeof val === 'object'
                                ? (Object.values(val)[0] as string)
                                : String(val);
                        return { label: strVal, value: strVal };
                    });
                }
            }

            return options;
        },
        enabled: enabled && filters.length > 0,
        staleTime: LIST_STALE_MS,
        refetchInterval: binding?.refreshInterval && binding.refreshInterval > 0 ? binding.refreshInterval * 1000 : false,
    });
}
