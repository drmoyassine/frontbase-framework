import {walkBlockTree,applyBlockVersion} from '@frontbase/edge-core/block-versions';
import {directorySources,directoryViewRole,liveViewBindingSchema,templateRecordFields,type DirectoryConfiguration} from '@frontbase/edge-core/directory/configuration';
import {publicFormDraftSchema,type PageLayoutData} from '@frontbase/edge-core';
export interface ElementBindingIssue {pageId:string;elementId:string;versionId:string;code:string;message:string}

export async function publicationUploadIssues(pages:{pageId:string;layout:PageLayoutData}[],read:(path:string)=>Promise<unknown>):Promise<ElementBindingIssue[]> {
 const issues:ElementBindingIssue[]=[],buckets=new Map<string,Promise<boolean>>();
 for(const {pageId,layout} of pages){
  const checks:{elementId:string;versionId:string;provider:string;bucket:string;label:string}[]=[];
  try {
   walkBlockTree(layout.content,node=>{
    if(node.type!=='Form')return;
    for(const versionId of ['default',...(node.versions??[]).map(version=>version.id)]){
     const parsed=publicFormDraftSchema.safeParse(applyBlockVersion(node,versionId).props?.publicFormDraft);
     if(!parsed.success||!parsed.data.submission)continue;
     for(const field of parsed.data.fields){
      if(field.included===false||!field.upload)continue;
      checks.push({elementId:node.id,versionId,provider:field.upload.providerId,bucket:field.upload.bucket,label:field.label});
     }
    }
   });
  } catch {
   issues.push({pageId,elementId:'$page',versionId:'default',code:'layout_invalid',message:'Repair the element tree in Builder.'});
   continue;
  }
  for(const {elementId,versionId,provider,bucket,label} of checks){
   const key='/api/storage/buckets/'+encodeURIComponent(bucket)+'/upload-security?provider_id='+encodeURIComponent(provider);
   let ready=buckets.get(key);
   if(!ready){
    ready=read(key).then(value=>{
     const status=(value as {source?:string}|null)?.source;
     return status==='bucket'||status==='deployment';
    }).catch(()=>false);
    buckets.set(key,ready);
   }
   if(!await ready)issues.push({pageId,elementId,versionId,code:'form_scanner_required',
       message:'Configure malware scanning in Storage for the private bucket used by “'+label+'”.'});
   if(issues.length>=100)return issues;
  }
 }
 return issues;
}
/** Read-only authoring preflight. Readers must resolve resources within the authenticated tenant. */
export async function publicationBindingDiagnostics(pages:{pageId:string;layout:PageLayoutData}[],read:(path:string)=>Promise<any>,configuration?:DirectoryConfiguration):Promise<ElementBindingIssue[]> {
 const issues:ElementBindingIssue[]=[],cache=new Map<string,Promise<any>>();
 const get=(path:string)=>{let value=cache.get(path);if(!value){value=read(path);cache.set(path,value);}return value;};
 for(const page of pages){
  if(issues.length>=100)return issues;
  const entries:{node:any;versionId:string}[]=[];
  try{walkBlockTree(page.layout.content,node=>{for(const versionId of ['default',...(node.versions??[]).map(v=>v.id)])entries.push({node:applyBlockVersion(node,versionId),versionId});});}catch{issues.push({pageId:page.pageId,elementId:'$page',versionId:'default',code:'layout_invalid',message:'This page has an invalid element tree. Open it in the builder and repair the layout.'});continue;}
  for(const {node,versionId} of entries){
   if(issues.length>=100)return issues;
   const raw=node.props?.binding??node.binding;if(!raw||raw.source)continue;
   const report=(code:string,message:string)=>issues.push({pageId:page.pageId,elementId:node.id,versionId,code,message});
   if(!['Repeater','DataTable','Grid','Card','KPICard','Chart','InfoList'].includes(node.type)){report('binding_element_unsupported','Use this data binding on a supported data element.');continue;}
   const parsed=liveViewBindingSchema.safeParse(raw);
   if(!parsed.success){report('binding_invalid','Complete this element’s Bind selection and binding settings.');continue;}
   const binding=parsed.data,enc=encodeURIComponent;let effectiveSchema=binding.sourceSchema;
   try {
    const view=await get('/api/sync/views/'+enc(binding.viewId)+'/');
    if(String(view.datasource_id)!==binding.dataSourceId||view.target_table!==binding.tableName||(binding.sourceSchema!==undefined&&view.source_schema!=null&&view.source_schema!==binding.sourceSchema)){report('view_mismatch','The selected saved view no longer matches this datasource and table. Rebind this element.');continue;}
    effectiveSchema??=view.source_schema??undefined;
   }catch{report('view_unavailable','The saved view is unavailable. Check access or select an existing view.');continue;}
   try {
    const base='/api/sync/datasources/'+enc(binding.dataSourceId)+'/tables/'+enc(binding.tableName)+'/fields/?';
    const params=new URLSearchParams();if(effectiveSchema)params.set('schema',effectiveSchema);
    const catalog=await get(base+params);
    if(!Array.isArray(catalog.fields))throw Error('schema');
    let fields=new Set(catalog.fields.map((field:any)=>field.path));
    const role=configuration?.directoryViewProjection&&directoryViewRole(configuration,binding);
    let optionalFallbackField:string|undefined;
    if(role&&configuration){
      const mapping=directorySources(configuration)[role].fieldMapping;
      // Directory cards can use the record title when no alt-text column is mapped.
      if (!mapping.coverAlt) optionalFallbackField='coverAlt';
      fields=new Set(Object.entries(mapping).filter(([alias,column])=>fields.has(column)&&!['body','gallery','sourceOrigin','contentRole'].includes(alias)).map(([alias])=>alias));
      // The live directory projection supplies these aliases through its scoped parent joins.
      if(role==='program'){
       const sources=directorySources(configuration);
       if(sources.institution.fieldMapping.title)fields.add('institutionName');
       if(sources.city.fieldMapping.title)fields.add('location');
       if(sources.institution.fieldMapping.country)fields.add('country');
       if(sources.institution.fieldMapping.logo)fields.add('logo');
      }
    }
    const own={id:node.id,type:'Text',props:node.props};
    const used=new Set([...templateRecordFields([own,...node.children??[]],optionalFallbackField),...binding.columnOrder??[],...binding.searchColumns??[],...Object.values(binding.fieldMapping??{}),...(binding.sorting.column?[binding.sorting.column]:[])]);
    for(const field of used){
     if(field.split('.').length>2&&!fields.has(field)){
      const relation=field.slice(0,field.lastIndexOf('.')),expanded=new URLSearchParams(params);expanded.set('relationship',relation);
      try{const extra=await get(base+expanded);for(const item of extra.fields??[])fields.add(item.path);}catch{report('relationship_unavailable','Relationship for field “'+field+'” is unavailable. Check Data Studio relationships.');continue;}
     }
     if(!fields.has(field))report('field_unavailable','Field “'+field+'” is unavailable. Update this element’s @ binding or selected fields.');if(issues.length>=100)return issues;
    }
   }catch{report('schema_unavailable','The selected table/schema could not be inspected. Check the datasource connection and access.');}
  }
 }
 return issues;
}
