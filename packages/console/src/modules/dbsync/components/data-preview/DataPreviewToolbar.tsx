import React from 'react';
import { RefreshCw, Search, Plus, Trash2, Filter, ChevronDown, X } from 'lucide-react';
import { ColumnsDropdown } from './ColumnsDropdown';

interface DataPreviewToolbarProps {
    refreshRows?: () => Promise<void>;
    refreshing?: boolean;
    filterEditor?: React.ReactNode;
    filters: { field: string; operator: string; value: string }[];
    updateFilter: (index: number, f_key: 'field' | 'operator' | 'value', value: string) => void;
    removeFilter: (index: number) => void;
    addFilter: () => void;
    setAppliedFilters: (filters: any[]) => void;
    availableFields: string[];
    globalSearch: string;
    setGlobalSearch: (search: string) => void;
    allMatches: { colKey: string; rowIndex: number }[];
    currentMatchIndex: number;
    handlePrevMatch: (scrollToColumn: (col: string) => void) => void;
    handleNextMatch: (scrollToColumn: (col: string) => void) => void;
    scrollToColumn: (col: string) => void;
    isColumnsDropdownOpen: boolean;
    setIsColumnsDropdownOpen: (open: boolean) => void;
    columnSearch: string;
    setColumnSearch: (search: string) => void;
    availableTableFields: string[];
    visibleColumns: string[];
    toggleVisibility: (col: string) => void;
    setVisibleColumns: (cols: string[]) => void;
    pinnedColumns: string[];
    columnOrder: string[];
    togglePin: (col: string) => void;
    setColumnOrder: (order: string[]) => void;
}

export const DataPreviewToolbar = ({
    refreshRows, refreshing, filterEditor,
    filters,
    updateFilter,
    removeFilter,
    addFilter,
    setAppliedFilters,
    availableFields,
    globalSearch,
    setGlobalSearch,
    allMatches,
    currentMatchIndex,
    handlePrevMatch,
    handleNextMatch,
    scrollToColumn,
    isColumnsDropdownOpen,
    setIsColumnsDropdownOpen,
    columnSearch,
    setColumnSearch,
    availableTableFields,
    visibleColumns,
    toggleVisibility,
    setVisibleColumns,
    pinnedColumns,
    columnOrder,
    togglePin,
    setColumnOrder
}: DataPreviewToolbarProps) => {
    const filterControls = (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
                {filterEditor ?? <>{filters.map((filter, index) => (
                    <div key={index} className="flex items-center gap-1 bg-white dark:bg-gray-800 p-1 rounded border border-gray-200 shadow-sm animate-in fade-in slide-in-from-left-2">
                        <select
                            aria-label="Filter field"
                            value={filter.field}
                            onChange={(e) => updateFilter(index, 'field', e.target.value)}
                            className="px-2 py-1 text-[10px] bg-transparent outline-none font-medium min-w-[80px]"
                        >
                            <option value="">Select Field...</option>
                            {availableFields.map(f => (
                                <option key={f} value={f}>{f}</option>
                            ))}
                        </select>
                        <select
                            aria-label="Filter operator"
                            value={filter.operator}
                            onChange={(e) => updateFilter(index, 'operator', e.target.value)}
                            className="px-1 py-1 text-[10px] font-mono text-primary-600 bg-gray-50 dark:bg-gray-900 rounded"
                        >
                            <option value="==">= · Equals</option>
                            <option value="!=">≠ · Does not equal</option>
                            <option value=">">{'>'} · Greater than</option>
                            <option value="<">{'<'} · Less than</option>
                            <option value="contains">∋ · Contains</option>
                            <option value="not_contains">∌ · Does not contain</option>
                            <option value="in">∈ · In list</option>
                            <option value="not_in">∉ · Not in list</option>
                            <option value="is_empty">∅ · Is empty</option>
                            <option value="is_not_empty">≠ ∅ · Is not empty</option>
                        </select>
                        {!['is_empty', 'is_not_empty'].includes(filter.operator) && (
                            <input
                                type="text"
                                placeholder="Value"
                                value={filter.value}
                                onChange={(e) => updateFilter(index, 'value', e.target.value)}
                                className="w-24 px-2 py-1 text-[10px] outline-none border-l border-gray-100 pl-2"
                            />
                        )}
                        <button type="button" aria-label="Remove filter" onClick={() => removeFilter(index)} className="p-1 hover:text-red-500 rounded text-gray-400">
                            <Trash2 size={10} />
                        </button>
                    </div>
                ))}
                <button
                    onClick={addFilter}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 border border-gray-200 border-dashed rounded-lg text-xs font-medium text-gray-500 hover:text-primary-600 transition-all"
                >
                    <Plus size={12} />
                    Add Filter
                </button>
                {filters.length > 0 && (
                    <button
                        onClick={() => setAppliedFilters([...filters])}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-primary-foreground rounded-lg text-xs font-bold transition-all shadow-sm"
                    >
                        <Filter size={12} />
                        Apply Filters
                    </button>
                )}</>}
        </div>
    );

    return (
        <div className="shrink-0 border-b border-border bg-muted/20">
            <div className="flex min-w-0 items-center gap-3 px-4 py-3">
                <div className="relative min-w-0 flex-1 group/search">
                    <Search aria-hidden="true" className="absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                        type="text"
                        aria-label="Search current page"
                        placeholder="Search current page..."
                        value={globalSearch}
                        onChange={(e) => setGlobalSearch(e.target.value)}
                        className="h-9 w-full rounded-md border border-input bg-background ps-8 pe-16 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                    />
                    {globalSearch && (
                        <div className="absolute end-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded bg-muted p-0.5">
                            <button
                                type="button"
                                aria-label="Previous search match"
                                onClick={() => handlePrevMatch(scrollToColumn)}
                                disabled={allMatches.length === 0}
                                className="p-0.5 hover:bg-gray-200 dark:hover:bg-gray-600 rounded disabled:opacity-30"
                            >
                                <ChevronDown className="w-3 h-3 rotate-180" />
                            </button>
                            <span className="text-[9px] font-mono min-w-[2.5em] text-center text-gray-500">
                                {allMatches.length > 0 ? `${currentMatchIndex + 1}/${allMatches.length}` : '0/0'}
                            </span>
                            <button
                                type="button"
                                aria-label="Next search match"
                                onClick={() => handleNextMatch(scrollToColumn)}
                                disabled={allMatches.length === 0}
                                className="p-0.5 hover:bg-gray-200 dark:hover:bg-gray-600 rounded disabled:opacity-30"
                            >
                                <ChevronDown className="w-3 h-3" />
                            </button>
                            <button
                                type="button"
                                aria-label="Clear search"
                                onClick={() => setGlobalSearch('')}
                                className="p-0.5 hover:bg-red-100 text-gray-400 hover:text-red-500 rounded"
                            >
                                <X size={10} />
                            </button>
                        </div>
                    )}
                </div>

                {refreshRows && <button type="button" title="Refresh rows" aria-label="Refresh rows"
                    className="shrink-0 rounded p-2 hover:bg-muted disabled:opacity-50"
                    disabled={refreshing} onClick={() => void refreshRows()}>
                    <RefreshCw aria-hidden="true" size={14} className={refreshing ? 'animate-spin' : ''}/>
                </button>}
                <ColumnsDropdown
                    isColumnsDropdownOpen={isColumnsDropdownOpen}
                    setIsColumnsDropdownOpen={setIsColumnsDropdownOpen}
                    columnSearch={columnSearch}
                    setColumnSearch={setColumnSearch}
                    availableFields={availableTableFields}
                    visibleColumns={visibleColumns}
                    toggleVisibility={(col) => toggleVisibility(col)}
                    setVisibleColumns={setVisibleColumns}
                    tableData={null}
                    pinnedColumns={pinnedColumns}
                    columnOrder={columnOrder}
                    togglePin={togglePin}
                    setColumnOrder={setColumnOrder}
                />
            </div>
            <div className="max-h-[30dvh] overflow-y-auto overscroll-contain border-t border-border px-4 py-3">{filterControls}</div>
        </div>
    );
};
