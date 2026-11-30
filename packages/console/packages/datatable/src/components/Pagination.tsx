import {listMessage} from '@frontbase/types';
import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../lib/utils';

interface PaginationProps {
    labels?:Record<string,string>;
    currentPage: number;
    pageSize: number;
    totalCount?: number;
    resultLabel?:string; numbered?:boolean;
    loadedCount?:number;
    showCount?:boolean;
    loading?: boolean;
    onPageChange: (page: number) => void;
    className?: string;
}

/**
 * Pagination controls for DataTable
 */
export function Pagination({
    labels,
    currentPage,
    pageSize,
    totalCount,
    resultLabel,numbered=false,loadedCount=0,
    showCount=true,
    loading = false,
    onPageChange,
    className,
}: PaginationProps) {
    const message=(key:Parameters<typeof listMessage>[1],values:Record<string,string|number>={})=>listMessage({_localeLabels:labels},key,values);
    const totalPages = totalCount===undefined?undefined:Math.ceil(totalCount / pageSize);
    return (
        <div
            className={cn(
                'flex flex-col md:flex-row items-start md:items-center justify-between gap-2 py-4',
                className
            )}
        >
            {showCount&&<ListCount labels={labels} resultLabel={resultLabel} currentPage={currentPage} pageSize={pageSize} totalCount={totalCount} loadedCount={loadedCount}/>}
            <div className="flex items-center gap-2">
                <button
                    type="button" aria-label={message('previous')}
                    onClick={() => onPageChange(Math.max(0, currentPage - 1))}
                    disabled={currentPage === 0 || loading}
                    className={cn(
                        'p-2 rounded-md border hover:bg-muted',
                        'disabled:opacity-50 disabled:cursor-not-allowed',
                        'flex items-center gap-1'
                    )}
                >
                    <ChevronLeft className="h-4 w-4" />
                    <span className="hidden md:inline">{message('previous')}</span>
                </button>

                {numbered && totalPages ? Array.from({length:Math.min(7,totalPages)},(_,i)=>Math.max(0,Math.min(currentPage-3,totalPages-7))+i).map(page=><button key={page} type="button" aria-current={page===currentPage?'page':undefined} onClick={()=>onPageChange(page)}>{page+1}</button>) : <span className="text-sm px-2">
                    {message(totalPages===undefined?'page':'pageOf',{page:currentPage+1,pages:Math.max(1,totalPages??1)})}
                </span>}

                <button
                    type="button" aria-label={message('next')}
                    onClick={() => onPageChange(currentPage + 1)}
                    disabled={(totalPages===undefined?loadedCount<pageSize:currentPage >= totalPages - 1) || loading}
                    className={cn(
                        'p-2 rounded-md border hover:bg-muted',
                        'disabled:opacity-50 disabled:cursor-not-allowed',
                        'flex items-center gap-1'
                    )}
                >
                    <span className="hidden md:inline">{message('next')}</span>
                    <ChevronRight className="h-4 w-4" />
                </button>
            </div>
        </div>
    );
}

export function ListCount({labels,resultLabel,currentPage,pageSize,totalCount,loadedCount=0}:Pick<PaginationProps,'labels'|'resultLabel'|'currentPage'|'pageSize'|'totalCount'|'loadedCount'>) {
    const start = totalCount === 0 || totalCount===undefined&&!loadedCount ? 0 : currentPage * pageSize + 1;
    const end = totalCount===undefined?currentPage*pageSize+loadedCount:Math.min((currentPage + 1) * pageSize, totalCount);

    const values={from:start,to:end,count:totalCount??loadedCount,page:currentPage+1,pages:Math.ceil((totalCount??0)/pageSize)};
    const messages=resultLabel?{...labels,range:resultLabel}:labels;
    const context={_localeLabels:messages};
    if(totalCount && !resultLabel)return <p role="status" className="text-sm text-muted-foreground"><span className="md:hidden">{listMessage(context,'range',values)}</span><span className="hidden md:inline">{listMessage(context,'showing',values)}</span></p>;
    return <p role="status" className="text-sm text-muted-foreground">{listMessage({_localeLabels:messages},totalCount===undefined?'countOnPage':totalCount?'range':labels?.count&&!labels.noResults?'count':'noResults',{...values,count:totalCount??loadedCount})}</p>;
}
