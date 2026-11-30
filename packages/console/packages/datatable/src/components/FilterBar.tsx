import {listMessage} from '@frontbase/types';
import React from 'react';
import type { FilterConfig } from '../types';
import { SearchableSelect } from './SearchableSelect';
import { SearchableMultiSelect } from './SearchableMultiSelect';
import { cn } from '../lib/utils';

interface FilterBarProps {
    compact?:boolean;
    onOpen?:()=>void;
    optionsStatus?:string;
    labels?:Record<string,string>;
    filters: FilterConfig[];
    filterValues: Record<string, any>;
    fetchedOptions: Record<string, { label: string; value: string }[]>;
    onFilterChange: (column: string, value: any) => void;
    onClearAll: () => void;
    className?: string;
}

/**
 * Filter bar component for DataTable
 * Renders filters based on their filterType configuration
 */
export function FilterBar({
    compact=false,onOpen,optionsStatus,labels,
    filters,
    filterValues,
    fetchedOptions,
    onFilterChange,
    onClearAll,
    className,
}: FilterBarProps) {
    if (!filters || filters.length === 0) return null;

    const message=(key:Parameters<typeof listMessage>[1],values:Record<string,string|number>={})=>listMessage({_localeLabels:labels},key,values);
    const active=filters.filter(f=>{const v=filterValues[f.column];return v!==undefined && v!==null && v!=='' && (!Array.isArray(v)||v.length>0);});
    const hasActiveFilters = active.length>0;

    const fields = (
        <div className={cn('flex flex-wrap gap-3 p-3 rounded-md border bg-muted/30', className)}>
            {optionsStatus&&<p role="status">{optionsStatus}</p>}
            {filters.map((filter) => {
                const label =
                    filter.label ||
                    filter.column.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
                const value = filterValues[filter.column];
                const rawOptions = fetchedOptions[filter.column] || filter.options || [];
                // Normalize to { label, value }[] — filter.options may be a plain string[].
                const options: { label: string; value: string }[] = rawOptions.map((opt) =>
                    typeof opt === 'string' ? { label: opt, value: opt } : opt
                );

                return (
                    <div key={filter.id} className="flex flex-col gap-1 min-w-[150px]">
                        <label className="text-xs font-medium text-muted-foreground">
                            {label}
                        </label>

                        {filter.filterType === 'text' && (
                            <input
                                type="text"
                                aria-label={label}
                                value={value ?? ''}
                                onChange={(e) => onFilterChange(filter.column, e.target.value)}
                                placeholder={message('filter',{label})}
                                className="px-2 py-1.5 rounded border border-input bg-background text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                            />
                        )}

                        {filter.filterType === 'dropdown' && (
                            <SearchableSelect label={label} labels={labels}
                                value={value ?? ''}
                                onChange={(v) => onFilterChange(filter.column, v)}
                                options={options}
                                placeholder={message('all')}
                            />
                        )}

                        {filter.filterType === 'multiselect' && (
                            <SearchableMultiSelect label={label} labels={labels}
                                value={Array.isArray(value) ? value : []}
                                onChange={(v) => onFilterChange(filter.column, v)}
                                options={options}
                                placeholder={message('select')}
                            />
                        )}

                        {filter.filterType === 'dateRange' && <div className="flex gap-2"><input type="date" aria-label={message('from',{label})} value={value?.from??''} onChange={event=>onFilterChange(filter.column,{...value,from:event.target.value})}/><input type="date" aria-label={message('to',{label})} value={value?.to??''} onChange={event=>onFilterChange(filter.column,{...value,to:event.target.value})}/></div>}
                        {filter.filterType === 'boolean' && (
                            <select aria-label={label}
                                value={value === undefined ? '' : String(value)}
                                onChange={(e) =>
                                    onFilterChange(
                                        filter.column,
                                        e.target.value === '' ? undefined : e.target.value === 'true'
                                    )
                                }
                                className="px-2 py-1.5 rounded border border-input bg-background text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                            >
                                <option value="">{message('all')}</option>
                                <option value="true">{message('yes')}</option>
                                <option value="false">{message('no')}</option>
                            </select>
                        )}

                        {filter.filterType === 'number' && (
                            <input
                                type="number"
                                aria-label={label}
                                value={value ?? ''}
                                onChange={(e) =>
                                    onFilterChange(
                                        filter.column,
                                        e.target.value ? Number(e.target.value) : ''
                                    )
                                }
                                placeholder={message('filter',{label})}
                                className="px-2 py-1.5 rounded border border-input bg-background text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                            />
                        )}
                    </div>
                );
            })}

            {hasActiveFilters && (
                <button
                    type="button" onClick={onClearAll}
                    className="self-end px-3 py-1.5 text-xs rounded border border-input hover:bg-muted"
                >
                    {message('clearFilters')}
                </button>
            )}
        </div>
    );
    return <>{compact ? <details className="relative" onToggle={event=>{if(event.currentTarget.open)onOpen?.();}}>
        <summary className="cursor-pointer rounded-md border bg-background px-3 py-2 text-sm">{message('filters')}{active.length?' ('+active.length+')':''}</summary>
        <div className="mt-2 sm:absolute sm:start-0 z-30 rounded-md bg-background shadow-lg">{fields}</div>
    </details> : fields}{active.map(f=>{
        const value=filterValues[f.column];
        const display=Array.isArray(value)?value.join(', '):typeof value==='object'?Object.values(value).filter(Boolean).join(' – '):String(value);
        return <button key={f.id} type="button" className="rounded-full border px-3 py-1 text-sm" onClick={()=>onFilterChange(f.column,undefined)}>{f.label||f.column}: {display} ×</button>;
    })}</>;
}
