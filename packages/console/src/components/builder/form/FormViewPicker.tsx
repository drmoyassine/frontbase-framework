import {DataSourceSelector} from '@/components/data-binding/DataSourceSelector';
import {useSavedViews} from '@/components/builder/data-binding/LiveSourceSelector';
import type {PublicFormDraft} from '@frontbase/edge-core';

type Field = PublicFormDraft['fields'][number];
type Source = NonNullable<Field['savedView']>;
export function FormViewPicker({source,parents,change}:{source:Source;parents:Field[];change(value:Source):void}) {
    const views = useSavedViews(source.datasourceId);
    const view = views.data?.find(item => item.id === source.viewId);
    const columns = view?.binding_columns ?? view?.visible_columns ?? [];
    const options = columns.map(column => <option key={column}>{column}</option>);
    return <>
        <DataSourceSelector value={source.datasourceId} autoSelect={false} onValueChange={datasourceId=>change({datasourceId,viewId:'',table:'',valueColumn:'',labelColumn:''})}/>
        <label>Saved View<select value={source.viewId} onChange={event=>{
            const item = views.data?.find(v=>v.id===event.target.value);
            change({...source,viewId:item?.id??'',table:item?.target_table??'',schema:item?.source_schema??undefined,valueColumn:'',labelColumn:'',dependency:undefined});
        }}><option value="">Choose a view</option>{views.data?.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
        {views.isError && <p role="alert">Saved Views could not be loaded. <button type="button" onClick={()=>void views.refetch()}>Retry</button></p>}
        {view && <>
            {(['valueColumn','labelColumn'] as const).map(key=><label key={key}>{key==='valueColumn'?'Stored ID column':'Display column'}<select value={source[key]} onChange={e=>change({...source,[key]:e.target.value})}><option value="">Choose a column</option>{options}</select></label>)}
            {!columns.length && <p>Select the columns to expose in the Saved View first.</p>}
            <label>Filter by another field<select value={source.dependency?.field??''} onChange={e=>change({...source,dependency:e.target.value?{field:e.target.value,column:''}:undefined})}><option value="">Independent choices</option>{parents.map(p=><option key={p.name} value={p.name}>{p.label}</option>)}</select></label>
            {source.dependency && <label>Parent ID column<select value={source.dependency.column} onChange={e=>change({...source,dependency:{field:source.dependency!.field,column:e.target.value}})}><option value="">Choose a column</option>{options}</select></label>}
        </>}
    </>;
}
