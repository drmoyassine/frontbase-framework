import React from 'react';
import {afterEach, expect, it, vi} from 'vitest';
import {cleanup, renderHook, waitFor, act} from '@testing-library/react';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {isListResponse, listCacheKey, listInvalidation, LIST_STALE_MS} from '@frontbase/types';
import {useGridQuery} from '@frontbase/grid';
import {useDataTableData} from '@frontbase/datatable';
import {useFilterOptions} from '../../packages/datatable/src/hooks/useFilterOptions';
import {useDataPreviewData} from '@/modules/dbsync/hooks/data-preview/useDataPreviewData';

const preview = vi.hoisted(()=>vi.fn(async()=>({data:{rows:[],total:0}})));
vi.mock('@/modules/dbsync/api',()=>({
    api:{post:preview},
    datasourcesApi:{getTables:async()=>({data:[]}),getTableSchema:async()=>({data:{}})}
}));
const binding = {componentId:'c',dataSourceId:'42',sourceSchema:'public',tableName:'items',viewId:'v',
    columnOverrides:{},columnOrder:['title'],_localePath:'/en/'};
const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
const wrapper=({children}:{children:React.ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>;
afterEach(()=>{ cleanup();client.clear();vi.unstubAllGlobals();vi.clearAllMocks(); });

it('refreshes active Grid/Repeater, DataTable, options and inspector together with one ten-minute rule',async()=>{
    const fetcher=vi.fn(async()=>new Response(JSON.stringify({success:true,data:{rows:[],total:0},rows:[]})));
    vi.stubGlobal('fetch',fetcher);
    renderHook(()=>{
        useGridQuery({mode:'edge',binding:binding as any});
        useDataTableData({mode:'edge',binding,page:0,pageSize:10});
        useFilterOptions({...binding,mode:'edge',binding,filters:[{column:'title',filterType:'dropdown'}],
            pageList:{path:'/en/',componentId:'c',versionId:'default'}});
        useDataPreviewData({isOpen:true,datasourceId:42,selectedTable:'items',sourceSchema:'public',
            appliedFilters:[],showDataSearchResults:false,dataSearchQuery:'',
            savedView:{id:'v',target_table:'items',source_schema:'public',updated_at:'1',filters:[]}});
    },{wrapper});
    const queries=()=>client.getQueryCache().findAll(listInvalidation(binding));
    await waitFor(()=>expect(queries().map(q=>q.state.status)).toEqual(Array(4).fill('success')));
    expect(LIST_STALE_MS).toBe(600000);
    for(const q of queries()) expect(q.options).toMatchObject({staleTime:600000});
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(preview).toHaveBeenCalledTimes(1);
    await act(()=>client.invalidateQueries(listInvalidation(binding)));
    expect(fetcher).toHaveBeenCalledTimes(6);
    expect(preview).toHaveBeenCalledTimes(2);
});

it('marks inactive pages and choices stale without fetching or touching unrelated tables',async()=>{
    const keys=[binding,binding,{...binding,sourceSchema:'other'},{...binding,dataSourceId:'other'},
        {...binding,tableName:'other'}].map((scope,i)=>[...listCacheKey(scope),i]);
    keys.forEach(key=>client.setQueryData(key,[]));
    client.setQueryData(['tableSchema',42,'public','items'],[]);
    await client.invalidateQueries(listInvalidation({...binding,dataSourceId:42}));
    expect(keys.map(key=>client.getQueryState(key)?.isInvalidated)).toEqual([true,true,false,false,false]);
    expect(client.getQueryState(['tableSchema',42,'public','items'])?.isInvalidated).toBe(false);
    expect(client.isFetching()).toBe(0);
});

it('partitions choices by saved view and language and does not treat a failed response as fresh',async()=>{
    const fetcher=vi.fn(async()=>new Response('{}',{status:503}));
    vi.stubGlobal('fetch',fetcher);
    const options={mode:'builder' as const,tableName:binding.tableName,dataSourceId:binding.dataSourceId,
        filters:[{column:'title',filterType:'dropdown',optionsDataRequest:{url:'',body:{}}}] as any};
    const {result,rerender}=renderHook((b:typeof binding)=>useFilterOptions({...options,binding:b}),{wrapper,initialProps:binding});
    await waitFor(()=>expect(result.current.isError).toBe(true));
    fetcher.mockImplementation(async()=>new Response('{"values":["A"]}'));
    await act(()=>client.invalidateQueries(listInvalidation(binding)));
    await waitFor(()=>expect(result.current.data?.title?.[0].value).toBe('A'));
    rerender({...binding,viewId:'v2'});
    await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(3));
    rerender({...binding,viewId:'v2',_localePath:'/ar/'});
    await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(4));
});

it('excludes complete list responses from durable React Query storage, including legacy keys',()=>{
    for (const key of [[...listCacheKey(binding),'inspector'], ['grid-data-v4'], ['datatable-live-v2'],
        ['filter-options'], ['tableData',42,'public','items',[]]]) expect(isListResponse(key)).toBe(true);
    expect(isListResponse(['tableSchema',42,'public','items'])).toBe(false);
    expect(isListResponse(['saved-view-detail','v'])).toBe(false);
});
