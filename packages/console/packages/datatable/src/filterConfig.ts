import type {FilterConfig} from './types';
interface LegacyFilter {id:string;column:string;label:string;type?:'text'|'number';operator?:'eq'|'contains'}
export function repeaterFilters(controls:{filters?:LegacyFilter[];frontendFilters?:FilterConfig[]}, bindingFilters:FilterConfig[]=[]):FilterConfig[] {
    if(controls.frontendFilters)return controls.frontendFilters;
    return [...(controls.filters??[]).map(f=>({id:f.id,column:f.column,label:f.label,filterType:f.type??'text',operator:f.operator??'eq'})),...bindingFilters];
}
