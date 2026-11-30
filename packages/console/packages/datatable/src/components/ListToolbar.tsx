import React from 'react';
import { Search } from 'lucide-react';
import { listMessage } from '@frontbase/types';

interface Props {
    labels?: Record<string,string>;
    search?: { label?:string; placeholder?:string; value:string; change:(value:string)=>void };
    sort?: { column:string; direction:'asc'|'desc'; columns:{name:string;label:string}[]; disabled?:boolean; change:(column:string,direction:'asc'|'desc')=>void };
    children?:React.ReactNode;
}

/** The table keeps its column-header sorting. Card lists pass their sortable columns here. */
export function ListToolbar({labels,search,sort,children}:Props) {
    const msg=(key:Parameters<typeof listMessage>[1])=>listMessage({_localeLabels:labels},key);
    const choices=sort?.columns.flatMap(col=>(['asc','desc'] as const).map(direction=>({
        ...col,direction,label:col.label+' · '+(col.name==='title'?(msg(direction==='asc'?'alphabeticalAsc':'alphabeticalDesc')):msg(direction==='asc'?'ascending':'descending'))
    })))??[];
    return <div className="flex flex-wrap items-center gap-2">
        {search&&<label className="relative min-w-0 w-full sm:flex-[1_1_14rem]">
            <span className="sr-only">{search.label||msg('search')}</span>
            <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"/>
            <input type="search" className="w-full rounded-md border bg-background py-2 ps-9 pe-3 text-sm" value={search.value} placeholder={search.placeholder||search.label||msg('searchPlaceholder')} onChange={event=>search.change(event.target.value)}/>
        </label>}
        {children}
        {sort&&<select aria-label={msg('order')} className="rounded-md border bg-background px-3 py-2 text-sm" disabled={sort.disabled} value={choices.findIndex(x=>x.name===sort.column&&x.direction===sort.direction)} onChange={event=>{
            const choice=choices[Number(event.target.value)];sort.change(choice?.name??'',choice?.direction??'asc');
        }}>
            <option value={-1}>{msg('defaultOrder')}</option>{choices.map((choice,index)=><option key={index} value={index}>{choice.label}</option>)}
        </select>}
    </div>;
}
