import { useQueryClient } from '@tanstack/react-query';
import { listInvalidation } from '@frontbase/types';
import {repeaterFilters} from '../../../../console/packages/datatable/src/filterConfig';
import {ListToolbar} from '../../../../console/packages/datatable/src/components/ListToolbar';
import {Pagination,ListCount} from '../../../../console/packages/datatable/src/components/Pagination';
import {listMessage} from '@frontbase/types';
import {pageListChoices,useFilterOptions} from '../../../../console/packages/datatable/src/hooks/useFilterOptions';
import {FilterBar} from '../../../../console/packages/datatable/src/components/FilterBar';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useGridQuery } from '@frontbase/grid';
import { RecordContextProvider } from './RecordContext';
import { NativeRecordNode } from './NativeRecordNode';

interface TemplateNode {
    id?: string;
    type: string;
    props?: Record<string, any>;
    children?: TemplateNode[];
}

export interface RepeaterProps {
    /** Baked at publish time (carries `dataRequest` for edge-mode fetching). */
    binding?: any;
    columns?: number;
    mobileColumns?:number;
    tabletColumns?:number;
    layout?: 'grid' | 'list';
    /** The user-designed template subtree (raw component defs from __PAGE_DATA__). */
    template?: TemplateNode[];
    /** Cap rendered rows on the published page. */
    maxRows?: number;
    singleRecord?:boolean;
    gap?: number;
    controls?: { resultLabel?:string; frontendFilters?:import('../../../../console/packages/datatable/src/types').FilterConfig[]; compactFilters?:boolean; refresh?:boolean; count?: boolean; ordering?: boolean; search?: boolean; searchColumn?: string; searchLabel?: string; searchPlaceholder?: string; paginationPosition?: 'top'|'bottom'|'both'; paginationStyle?: 'previous-next'|'numbered'; filters?: {id:string;column:string;label:string;operator?:'eq'|'contains';type?:'text'|'number'}[] };
    loadingText?: string;
    emptyText?: string;
    errorText?: string;
    _pageScopedList?: boolean;
    localeLabels?: Record<string,string>;
    _blockVersionId?: string;
    initialRows?:any[];
    initialTotal?:number;
    _initialQuery?:{page?:number;search?:string;sortColumn?:string;direction?:string};
}

function gridLayoutClass(columns: number): string {
    const cols = Math.min(Math.max(columns || 3, 1), 4);
    if (cols === 1) return 'grid grid-cols-1 gap-4';
    if (cols === 2) return 'grid grid-cols-1 md:grid-cols-2 gap-4';
    if (cols === 3) return 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4';
    return 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4';
}

/**
 * Published-page Repeater (edge client). Fetches rows and renders the
 * user-designed template once per row, each wrapped in a RecordContext so
 * `{{ record.* }}` resolves to the current row — matching the canvas preview.
 */
export function Repeater({
    binding,
    columns = 3,
    mobileColumns=1,
    tabletColumns=2,
    layout = 'grid',
    template = [],
    maxRows = 100,
    singleRecord=false,
    gap = 16,
    controls = {},
    loadingText,
    emptyText,
    errorText,
    _blockVersionId = 'default',
    _pageScopedList = false,
    localeLabels,
    initialRows,
    initialTotal,
    _initialQuery,
}: RepeaterProps) {
    const [page, setPage] = useState(_initialQuery?.page??0), [search, setSearch] = useState(_initialQuery?.search??'');
    const [sortColumn, setSortColumn] = useState(_initialQuery?.sortColumn ?? binding?.sorting?.column ?? '');
    const [direction, setDirection] = useState<'asc'|'desc'>((_initialQuery?.direction as 'asc'|'desc') ?? binding?.sorting?.direction ?? 'asc');
    const [filterValues, setFilterValues] = useState<Record<string, any>>({});
    const sourceKey = JSON.stringify([binding?.dataSourceId, binding?.tableName, binding?.viewId, binding?.dataRequest]);
    const previousSource=useRef(sourceKey);
    useEffect(() => { if(previousSource.current===sourceKey)return;previousSource.current=sourceKey;setPage(0); setSearch(''); setFilterValues({}); setSortColumn(binding?.sorting?.column ?? ''); setDirection(binding?.sorting?.direction ?? 'asc'); }, [sourceKey]);
    const fallbackBinding = {
        dataSourceId: '',
        tableName: '',
        pagination: { enabled: false, pageSize: 12, page: 0 },
        sorting: { enabled: false },
        filtering: { searchEnabled: false, filters: {} },
        columnOverrides: {},
    };

    const filters=useMemo(()=>repeaterFilters(controls,binding?.frontendFilters),[controls,binding?.frontendFilters]);
    const [opened,setOpened]=useState(false);
    const queryBinding = useMemo(() => {
        const interactive=[
            ...(search && controls.searchColumn ? [{ id:'repeater-search',column:controls.searchColumn,operator:'contains',value:search }] : []),
];
        return { ...(binding || fallbackBinding),
        _blockVersionId,frontendFilters:filters,
        ...(_pageScopedList ? {_localePath:window.location.pathname} : {}),
        ...(localeLabels ? {_localeLabels:localeLabels} : {}),
        filtering:{...binding?.filtering,filters:{...binding?.filtering?.filters,...Object.fromEntries(filters.filter(f=>filterValues[f.column]!==undefined).map((filter:any)=>[filter.column,filterValues[filter.column]]))}},
        pagination: { ...binding?.pagination,...(singleRecord?{enabled:true}:{}), page:singleRecord?0:page, pageSize: singleRecord?1: Math.min(100, Math.max(1, binding?.pagination?.pageSize || 12)) },
        sorting: { ...binding?.sorting, column: sortColumn, direction },
        hiddenFilters: [...binding?.hiddenFilters ?? [],...interactive],
        // SSR has already resolved static hidden predicates. Visitor-entered
        // controls are new literal predicates and must join that resolved set.
        ...(binding?._resolvedHiddenFilters!==undefined?{_resolvedHiddenFilters:[...binding._resolvedHiddenFilters,...interactive.map(filter=>({column:filter.column,op:filter.operator,value:filter.value}))]}:{})
    };}, [binding,page,search,sortColumn,direction,controls.searchColumn,filters,filterValues,_blockVersionId,singleRecord,_pageScopedList,localeLabels]);
    const { data, isLoading, error, totalCount } = useGridQuery({
        mode: 'edge',
        binding: queryBinding,
        enabled: !!binding?.tableName,
        initialData: !Object.values(filterValues).some(v=>v!==undefined&&v!=='') && page===(_initialQuery?.page??0)&&search===(_initialQuery?.search??'')&&sortColumn===(_initialQuery?.sortColumn??binding?.sorting?.column??'')&&direction===(_initialQuery?.direction??binding?.sorting?.direction??'asc')?initialRows:undefined,
        initialTotal,
    });

    const queryClient = useQueryClient();
    const options=useFilterOptions({binding,mode:'edge',filters,tableName:binding?.tableName,dataSourceId:binding?.dataSourceId,
        pageList:pageListChoices(queryBinding),
        cascadingFilters:filterValues,searchQuery:search,enabled:!!binding?.tableName&&(!controls.compactFilters||opened)});
    if (!binding?.tableName) {
        return <div className="rounded-lg border bg-muted/20 p-6 text-center text-sm text-muted-foreground">Repeater — no data source configured.</div>;
    }

    const rows: any[] = data || [];
    const layoutClass = layout === 'list' ? 'flex flex-col' : 'fb-repeater-grid grid';
    const pageSize = queryBinding.pagination.pageSize;
    const pagination=binding.pagination?.enabled?<Pagination labels={queryBinding._localeLabels} currentPage={page} pageSize={pageSize} totalCount={totalCount} loadedCount={rows.length} loading={isLoading} numbered={controls.paginationStyle==='numbered'} showCount={false} onPageChange={setPage}/>:null;
    const position=controls.paginationPosition??'bottom';
    const columnsForSort:string[]=_pageScopedList?['title']:binding.source?.kind==='publication'?['title','id']:binding.columnOrder??[];
    return (
        <div className="fb-repeater space-y-4" style={{gridColumn:'1 / -1',minWidth:0,width:'100%'}} aria-busy={isLoading}>
            <ListToolbar labels={queryBinding._localeLabels} search={(controls.search??binding.filtering?.searchEnabled)&&controls.searchColumn?{
                label:controls.searchLabel,placeholder:controls.searchPlaceholder,value:search,change:value=>{setSearch(value);setPage(0);}
            }:undefined} sort={controls.ordering?{column:sortColumn,direction,columns:columnsForSort.map(name=>({name,label:binding.columnOverrides?.[name]?.displayName??(name==='title'?listMessage(queryBinding,'name'):name)})),
                change:(column,dir)=>{setSortColumn(column);setDirection(dir);setPage(0);}
            }:undefined}>
                <FilterBar compact={controls.compactFilters} onOpen={()=>setOpened(true)} labels={queryBinding._localeLabels} filters={filters} filterValues={filterValues}
                    optionsStatus={options.isError?listMessage(queryBinding,'error'):options.isFetching?listMessage(queryBinding,'loading'):undefined} fetchedOptions={options.data??{}}
                    onFilterChange={(column,value)=>{setFilterValues(values=>({...values,[column]:value}));setPage(0);}} onClearAll={()=>{setFilterValues({});setPage(0);}}/>
                {controls.refresh&&<button type="button" disabled={isLoading} onClick={()=>void queryClient.invalidateQueries(listInvalidation(binding ?? {}))}>{listMessage(queryBinding,'refresh')}</button>}
            </ListToolbar>
            {controls.count&&!error&&!isLoading&&<ListCount labels={queryBinding._localeLabels} resultLabel={controls.resultLabel} currentPage={page} pageSize={pageSize} totalCount={totalCount} loadedCount={rows.length}/>}
            {!singleRecord&&(position === 'top' || position === 'both') && pagination}
            <style>{'.fb-repeater-grid{grid-template-columns:repeat(var(--fb-list-mobile),minmax(0,1fr))}@media(min-width:768px){.fb-repeater-grid{grid-template-columns:repeat(var(--fb-list-tablet),minmax(0,1fr))}}@media(min-width:1024px){.fb-repeater-grid{grid-template-columns:repeat(var(--fb-list-desktop),minmax(0,1fr))}}'}</style>
            {error ? <div role="alert" className="rounded border p-6 text-sm">{errorText ?? listMessage(queryBinding,'error')}</div> : isLoading ? <p role="status">{loadingText ?? listMessage(queryBinding,'loading')}</p> : !rows.length ? <p role="status">{emptyText ?? listMessage(queryBinding,'empty')}</p> : <div className={layoutClass} style={{gap:Math.max(0,Math.min(64,gap)),'--fb-list-mobile':Math.min(4,Math.max(1,mobileColumns)),'--fb-list-tablet':Math.min(4,Math.max(1,tabletColumns)),'--fb-list-desktop':Math.min(4,Math.max(1,columns))} as React.CSSProperties}>
            {rows.slice(0, maxRows).map((row, i) => (
                <RecordContextProvider key={row.id ?? i} value={row}>
                    {template.map((node, j) => (
                        <NativeRecordNode key={node.id || j} node={node as any} instance={i===0?'':String(row.id ?? i)} recordScope={JSON.stringify([binding.dataSourceId,binding.tableName])} />
                    ))}
                </RecordContextProvider>
            ))}
            </div>}
            {!singleRecord&&(position === 'bottom' || position === 'both') && pagination}
        </div>
    );
}
