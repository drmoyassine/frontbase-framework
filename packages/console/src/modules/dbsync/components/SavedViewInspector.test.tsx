import React,{useState} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {MemoryRouter} from 'react-router-dom';
const mocks=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),put:vi.fn(),patch:vi.fn(),create:vi.fn(),rows:vi.fn(),tables:vi.fn(),schema:vi.fn(),session:vi.fn(),saveSession:vi.fn(),clearSession:vi.fn()}));
vi.mock('./DatasourceSchemaSelector',()=>({useDatasourceSchema:()=>({data:{supported:false}}),DatasourceSchemaSelector:()=>null}));
vi.mock('./data-preview/DataPreviewContent',()=>({DataPreviewContent:({tableData}:any)=><div>{tableData?.records.map((row:any)=><div key={row.id}>{row.title}</div>)}</div>}));
vi.mock('../api',()=>({
 api:{get:mocks.get,post:mocks.post,put:mocks.put,patch:mocks.patch},
 viewsApi:{update:mocks.patch,create:mocks.create},
 datasourcesApi:{getTables:mocks.tables,getTablesData:mocks.rows,getTableSchema:mocks.schema,getSession:mocks.session,saveSession:mocks.saveSession,clearSession:mocks.clearSession}
}));
import {SavedFilterEditor,SavedViewInspector} from './SavedViewInspector';
import {SavedViews} from '../pages/SavedViews';
import DataPreviewModal from './DataPreviewModal';
const asset:any={id:'selected',name:'USA institutions',datasource_id:'source',datasource_name:'Studygram DB',target_table:'institutions',description:'Public-field projection.',filters:[{logic:'or',label:'Selected IDs',conditions:[{field:'id',operator:'in',value:[1,2]}]}],visible_columns:['title'],column_order:['id','title'],pinned_columns:['title'],field_mappings:{title:'title'},linked_views:{},webhooks:[],default_sort:{column:'title',direction:'desc'},updated_at:'revision-a',usage:[{pageId:'explore',name:'Explore',version:'Default',state:'Published',componentId:'list'}]};
afterEach(()=>{cleanup();vi.clearAllMocks();});
function wrapper(node:React.ReactNode,columns:Array<{name:string;type:string;primary_key?:boolean}>=[{name:'id',type:'number'},{name:'title',type:'text'},{name:'country_id',type:'number'}]){
 mocks.tables.mockResolvedValue({data:['institutions']});
 mocks.schema.mockResolvedValue({data:{columns}});
 mocks.post.mockResolvedValue({data:{rows:[{id:1,title:'Campus'}],total:1,pageSize:25}});
 return render(<MemoryRouter initialEntries={['/data-studio/saved-views?view=selected']}><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0}}})}>{node}</QueryClientProvider></MemoryRouter>);
}
it('uses the existing inspector header, sidebar and results for a saved view without restoring a browsing session',async()=>{
 mocks.get.mockResolvedValue({data:[asset]});
 wrapper(<SavedViews/>);
 expect(await screen.findByRole('dialog',{name:'Data Inspector'})).toBeTruthy();
 expect(await screen.findByText('Campus')).toBeTruthy();
 expect(screen.getByRole('button',{name:'Save View'})).toBeTruthy();
 expect(screen.getByRole('link',{name:'Explore · Default'}).getAttribute('href')).toContain('/builder/explore');
 expect(screen.getByPlaceholderText('Filter tables...')).toBeTruthy();
 expect(mocks.post).toHaveBeenCalledWith('/views/selected/preview/',{page:1},expect.objectContaining({signal:expect.anything()}));
 mocks.post.mockResolvedValueOnce({data:{rows:[{id:1,title:'Fresh campus'}],total:1,pageSize:25}});
 fireEvent.click(screen.getByRole('button',{name:'Refresh rows'}));
 expect(await screen.findByText('Fresh campus')).toBeTruthy();
 expect(mocks.session).not.toHaveBeenCalled();
 expect(mocks.saveSession).not.toHaveBeenCalled();
});
it('typed nested filters remain editable',async()=>{
 function Harness(){const [rules,setRules]=useState<any[]>(asset.filters);return <><SavedFilterEditor rules={rules} fields={['id']} onChange={setRules}/><output>{JSON.stringify(rules)}</output></>;}
 wrapper(<Harness/>);
 fireEvent.click(screen.getByText('Selected IDs · Match any · 1 rule'));
 fireEvent.change(await screen.findByRole('textbox',{name:'Filter value as JSON'}),{target:{value:'[2,3]'}});
 expect(screen.getByRole('status').textContent).toContain('[2,3]');
});
it('previews edited filters immediately and saves the selection with one click',async()=>{
 const country={field:'country_id',operator:'eq',value:22};
 const view={...asset,filters:[country,...asset.filters]};
 let persisted=view.filters;
 wrapper(<SavedViewInspector view={view} onClose={()=>{}}/>);
 mocks.post.mockImplementation(async (_url,body)=>{
  const rules=body.filters??persisted;
  const rows=[{id:1,title:'Campus'},...(rules.length===1?[{id:2,title:'Additional campus'}]:[])];
  return {data:{rows,total:rows.length,pageSize:25}};
 });
 mocks.patch.mockImplementation(async (_id,body)=>{
  persisted=body.filters;
  return {data:{...view,filters:persisted,updated_at:'revision-b'}};
 });
 await screen.findByText('Campus');
 const search=screen.getByPlaceholderText(/Search current page/);
 const columns=screen.getByRole('button',{name:/Columns/});
 fireEvent.click(screen.getByRole('button',{name:/Remove Selected IDs/}));
 expect(await screen.findByText('Additional campus')).toBeTruthy();
 expect(mocks.post.mock.lastCall?.[1]).toEqual({page:1,filters:[country]});
 expect(screen.getByPlaceholderText(/Search current page/)).toBe(search);
 expect(screen.getByRole('button',{name:/Columns/})).toBe(columns);
 expect(mocks.patch).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'country_id = 22'}));
 expect(screen.getByRole('option',{name:'= · Equals'})).toBeTruthy();
 fireEvent.click(screen.getByRole('button',{name:'Save View'}));
 await waitFor(()=>expect(mocks.patch).toHaveBeenCalledOnce());
 expect(mocks.patch.mock.lastCall?.[1]).toMatchObject({filters:[country],expected_updated_at:'revision-a'});
 expect(await screen.findByText('View saved.')).toBeTruthy();
 expect(mocks.post.mock.lastCall?.[1]).toEqual({page:1});
 expect(await screen.findByText('Additional campus')).toBeTruthy();
});
it('saves selected institution binding columns separately from displayed columns',async()=>{
 mocks.patch.mockResolvedValue({data:{...asset,detail_binding:true,binding_columns:['id'],updated_at:'revision-b'}});
 wrapper(<SavedViewInspector view={{...asset,detail_binding:true}} onClose={()=>{}}/>);
 fireEvent.click(await screen.findByText('Binding fields'));
 const fields=within(screen.getByRole('group',{name:'Detail binding fields'}));
 const title=await fields.findByRole('checkbox',{name:'title'});
 const id=fields.getByRole('checkbox',{name:'id'});
 const country=fields.getByRole('checkbox',{name:'country_id'});
 expect(title).toHaveProperty('checked',true);
 expect(id).toHaveProperty('checked',true);
 fireEvent.click(fields.getByRole('button',{name:'Deselect all'}));
 expect(title).toHaveProperty('checked',false);
 expect(id).toHaveProperty('checked',false);
 fireEvent.click(fields.getByRole('button',{name:'Select all'}));
 expect(title).toHaveProperty('checked',true);
 expect(id).toHaveProperty('checked',true);
 fireEvent.click(title);
 fireEvent.click(country);
 expect(mocks.patch).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Save View'}));
 await waitFor(()=>expect(mocks.patch).toHaveBeenCalled());
 expect(mocks.patch.mock.calls[0][1]).toMatchObject({
  binding_columns:['id'],visible_columns:['title'],filters:asset.filters,expected_updated_at:'revision-a'
 });
});
it.each([['reviewed defaults',['id','title','country_id']],['closed fields',undefined],['saved empty selection',[]]] as const)('preserves the binding save boundary for %s',async(mode,expected)=>{
 const view={...asset,detail_binding:true,...(mode==='saved empty selection'?{binding_columns:[]}:{} )};
 mocks.patch.mockResolvedValue({data:{...view,binding_columns:expected,updated_at:'revision-b'}});
 wrapper(<SavedViewInspector view={view} onClose={()=>{}}/>);
 if(mode!=='closed fields'){
  fireEvent.click(await screen.findByText(/^Binding fields/));
  const group=within(screen.getByRole('group',{name:'Detail binding fields'}));
  expect(await group.findByRole('checkbox',{name:'title'})).toHaveProperty('checked',mode==='reviewed defaults');
 }
 fireEvent.click(screen.getByRole('button',{name:'Save View'}));
 await waitFor(()=>expect(mocks.patch).toHaveBeenCalledOnce());
 const payload=mocks.patch.mock.calls[0][1];
 if(expected===undefined)expect(payload).not.toHaveProperty('binding_columns');
 else expect(payload.binding_columns).toEqual(expected);
});
it('the shared Save View preserves nested filters, metadata and the loaded revision on stale-save errors',async()=>{
 mocks.patch.mockRejectedValue({response:{data:{detail:'View changed. Reload before saving.'}}});
 wrapper(<SavedViewInspector view={asset} onClose={()=>{}}/>);
 await screen.findByText('Campus');
 fireEvent.click(screen.getByTitle('Rename View'));
 const name=screen.getByPlaceholderText('e.g., Active Institutions, Marketing Feed...');
 fireEvent.change(name,{target:{value:'My changed view'}});
 fireEvent.click(screen.getByRole('button',{name:'Confirm Save'}));
 await waitFor(()=>expect(mocks.patch).toHaveBeenCalled());
 expect(mocks.patch.mock.calls[0][0]).toBe('selected');
 expect(mocks.patch.mock.calls[0][1]).toMatchObject({expected_updated_at:'revision-a',filters:asset.filters,default_sort:asset.default_sort,pinned_columns:asset.pinned_columns,field_mappings:asset.field_mappings});
 expect(await screen.findByRole('alert')).toHaveProperty('textContent','View changed. Reload before saving.');
 expect(name).toHaveProperty('value','My changed view');
});

it('creates a view through the same inspector and Save View header',async()=>{
 mocks.session.mockResolvedValue({data:{}});
 mocks.rows.mockResolvedValue({data:{records:[{id:1,title:'New campus'}],total:1,offset:0,limit:50,has_more:false}});
 mocks.create.mockResolvedValue({data:{...asset,name:'New view'}});
 wrapper(<DataPreviewModal isOpen onClose={()=>{}} datasourceId="source" datasourceName="Studygram DB" table="institutions"/>);
 await screen.findByText('New campus');
 fireEvent.click(screen.getByRole('button',{name:'Save View'}));
 fireEvent.change(screen.getByPlaceholderText('e.g., Active Institutions, Marketing Feed...'),{target:{value:'New view'}});
 fireEvent.click(screen.getByRole('button',{name:'Confirm Save'}));
 await waitFor(()=>expect(mocks.create).toHaveBeenCalled());
 expect(mocks.create.mock.calls[0][0]).toBe('source');
 expect(mocks.create.mock.calls[0][1]).toMatchObject({name:'New view',target_table:'institutions'});
 expect(await screen.findByRole('status')).toHaveProperty('textContent','View saved.');
});

it('switching the table clears source-specific filters, mappings and ordering before saving',async()=>{
 mocks.tables.mockResolvedValueOnce({data:['institutions','programs']});
 mocks.rows.mockResolvedValue({data:{records:[],total:0,offset:0,limit:50,has_more:false}});
 mocks.patch.mockResolvedValue({data:{...asset,target_table:'programs',filters:[],field_mappings:{},default_sort:null,updated_at:'revision-b'}});
 wrapper(<SavedViewInspector view={asset} onClose={()=>{}}/>);
 await screen.findByText('Campus');
 fireEvent.click(screen.getByRole('button',{name:'programs'}));
 fireEvent.click(screen.getByRole('button',{name:'Save View'}));
 await waitFor(()=>expect(mocks.patch).toHaveBeenCalled());
 expect(mocks.patch.mock.calls[0][1]).toMatchObject({target_table:'programs',filters:[],field_mappings:{},default_sort:null,expected_updated_at:'revision-a'});
});

it('saves localized and shared source fields through the scoped localization settings',async()=>{
 mocks.get.mockResolvedValue({data:{revision:1,fields:[{name:'title',mode:'localized'}]}});
 mocks.put.mockResolvedValue({data:{revision:2,fields:[{name:'title',mode:'source'},{name:'fee',mode:'localized'}]}});
 wrapper(<SavedViewInspector view={asset} onClose={()=>{}}/>,
  [{name:'id',type:'integer',primary_key:true},{name:'title',type:'text'},{name:'fee',type:'numeric'}]);
 const summary=await screen.findByText('Field localization');
 const details=summary.closest('details')!;
 details.open=true;
 fireEvent(details,new Event('toggle'));
 const title=await screen.findByRole('combobox',{name:'Localization for title'});
 fireEvent.change(title,{target:{value:'source'}});
 fireEvent.change(await screen.findByRole('combobox',{name:'Localization for fee'}),{target:{value:'localized'}});
 expect(screen.queryByRole('combobox',{name:'Localization for id'})).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Save localization'}));
 await waitFor(()=>expect(mocks.put).toHaveBeenCalledWith('/views/selected/localization/',{
  expectedRevision:1,fields:[{name:'title',mode:'source'},{name:'fee',mode:'localized'}],
 }));
 expect(await screen.findByText('Field localization saved.')).toBeTruthy();
 expect(mocks.patch).not.toHaveBeenCalled();
});

vi.mock('../api/client',()=>({api:{get:mocks.get,put:mocks.put}}))
it('edits public offline coverage separately from the Saved View draft',async()=>{
 const rules=[{path:'/explore/',component:'items',version:'default',fields:['title'],coverage:'viewed',maxRows:10,maxBytes:2048,maxAgeMinutes:60}]
 const status={mode:'inherit',canPin:true,revision:4,rules}
 mocks.get.mockResolvedValue({data:status})
 mocks.put.mockResolvedValue({data:{...status,revision:5,mode:'pinned'}})
 wrapper(<SavedViewInspector view={asset} onClose={()=>{}}/>)
 fireEvent.click(await screen.findByText('Offline coverage'))
 const mode=await screen.findByLabelText('Saved View coverage')
 fireEvent.change(mode,{target:{value:'pinned'}})
 fireEvent.click(screen.getByRole('button',{name:'Save coverage'}))
 await screen.findByText(/Coverage saved/)
 expect(mocks.put).toHaveBeenCalledWith('/offline-coverage/?source=source&table=institutions&view=selected',{mode:'pinned',revision:4})
 expect(mocks.patch).not.toHaveBeenCalled()
})
