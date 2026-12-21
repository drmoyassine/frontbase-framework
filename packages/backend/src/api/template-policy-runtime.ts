import {homepageDisplayFields} from '@frontbase/edge-core/localization';
import {preparedPolicy,type PreparedPolicy} from './published-request-plan.js';
import {resolveTemplatePolicy} from '@frontbase/edge-core/template-policy';
import type {PageLayoutData} from '@frontbase/edge-core';

/** Metadata uses the same authored, localized detail row as the visible Card. Never
 * perform an extra datasource read or expose unauthored fields to the browser. */
export function templatePolicyPresentation(layout:PageLayoutData,row:Record<string,unknown>|undefined,identity:string,locale:string,page:Record<string,unknown>,rowAlreadyProjected=false,prepared:PreparedPolicy=preparedPolicy(layout)){
    let record={...row},found=false;
    const visit=(nodes:PageLayoutData['content'])=>{for(const node of nodes){
        if(!found&&node.type==='Card'&&node.props?.binding&&Array.isArray(node.props.initialRows)&&node.props.initialRows.length===1){const candidate=node.props.initialRows[0];if(page.recordId===undefined||String(candidate.id)===String(page.recordId)){record={...record,...candidate};found=true;}}
        if(node.children)visit(node.children);
    }};if(!rowAlreadyProjected)visit(layout.content);
    const {policy,instructions}=prepared;
    const result=resolveTemplatePolicy(policy,identity,locale,record,page,instructions);
    const root=layout.root??{},context={...page,...root.publicationRecordContext as Record<string,unknown>};
    return {policy,values:result.values,layout:{...layout,root:{...root,publicationRecordContext:{...context,settings:result.values}}},record};
}

/** Reproject localized semantic fields, never feed formatted SEO back into record.title. */
export function localizedPolicyRecord(layout:PageLayoutData,record:Record<string,unknown>,route:Record<string,unknown>,fields?:ReturnType<typeof homepageDisplayFields>){
    const projected={...record};
    for(const field of fields??homepageDisplayFields(layout))if(field.record?.connectionId==='frontbase:publication'&&field.record.collection===route.collection&&field.record.key.some(key=>key.column==='id'&&String(key.value)===String(route.recordId))&&field.fieldKey)projected[field.fieldKey]=field.text;
    // Some sources expose their overview twice: full body and a clipped search summary.
    // Only inherit the translated overview if the live source proves this relationship.
    if(projected.summary===record.summary&&typeof record.summary==='string'&&record.summary.trim()&&
        typeof record.body==='string'&&record.body.startsWith(record.summary)&&
        typeof projected.body==='string'&&projected.body!==record.body){
        projected.summary=Array.from(projected.body).slice(0,1000).join('');
    }
    return projected;
}
