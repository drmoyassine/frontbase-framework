import type { PageComponent, PageLayoutData } from '../ssr/types.js';
import { directorySources } from './source-contract.js';
import type { DirectoryConfiguration } from './configuration-schema.js';
import { serializeCondition } from '../conditions.js';

export const bookingProgramFilters = () => [
    {id:'degree',column:'degree',label:'Degree',filterType:'dropdown'},
    {id:'intake',column:'intakes',label:'Intake',filterType:'multiselect'},
];

/** Explicit draft upgrade. Retain authored card structure, styles, actions and element IDs. */
export function upgradeBookingListControls(layout: PageLayoutData, config: DirectoryConfiguration): PageLayoutData | undefined {
    const role=(layout.root?.bookingForX as {role?:string})?.role;
    if(role!=='institution' && role!=='directory')return;
    const view=config.detailViews?.program;
    if(!view||!config.directoryViewProjection)return;
    const programTable=directorySources(config).program.tableName;
    let changed=false;
    const convertCard=(node:PageComponent):PageComponent=>{
        const {recordBindings,...props}=node.props??{};
        const binding=recordBindings as Record<string,any>|undefined;
        let visibility=node.visibilityCondition;
        if(binding){
            for(const property of ['text','src','alt','href']){
                const field=binding[property];
                if(!field)continue;
                props[property]='{{ record.'+field+(property==='text'&&binding.format==='number'?' | number':'')+' }}';
            }
            const field=binding.sectionText || (binding.hideWhenEmpty && (binding.src||binding.text||binding.href));
            if(field&&!visibility)visibility=serializeCondition({left:{kind:'variable',path:'record.'+field},operator:'is_set'});
        }
        return {...node,props,...(visibility?{visibilityCondition:visibility}:{}),...(node.children?{children:node.children.map(convertCard)}:{})};
    };
    // Keep custom record formatters and version-specific bindings intact if this migration cannot reproduce them.
    const supportedCard = (node: PageComponent): boolean => {
        const binding = node.props?.recordBindings as Record<string, unknown> | undefined;
        if (binding && (Object.keys(binding).some(key => !['text','src','alt','href','sectionText','hideWhenEmpty','format'].includes(key))
            || (binding.format && binding.format !== 'number'))) return false;
        return !node.versions?.length && (node.children ?? []).every(supportedCard);
    };
    const related=new Set<string>();
    const gather=(nodes:PageComponent[])=>{for(const n of nodes){if(n.type==='Repeater'&&(n.props?.directoryQuery as any)?.queryId==='directory.program.list' && !n.versions?.length && (n.children??[]).every(supportedCard))related.add(n.id);if(n.children)gather(n.children);}};
    if(role==='institution')gather(layout.content);
    const walk=(nodes:PageComponent[]):PageComponent[]=>nodes.flatMap((node):PageComponent[]=>{
        const props=node.props??{};
        if(related.has(node.id)){
            const {directoryQuery,hideWhenNoRecords,...rest}=props;
            changed=true;
            return [{...node,props:{...rest,binding:{componentId:node.id,dataSourceId:config.datasourceId,tableName:programTable,viewId:view,
                pagination:{enabled:true,page:0,pageSize:Math.min(config.browsing.pageSize,(directoryQuery as any).params?.limit??12)},
                sorting:{enabled:true,column:'title',direction:'asc'},filtering:{searchEnabled:false,filters:{}},
                columnOrder:['title'],columnOverrides:{},hiddenFilters:[{id:node.id+'-institution',column:'institutionId',operator:'eq',value:{kind:'variable',path:'page.recordId'}}]},
                controls:{compactFilters:true,count:true,ordering:true,search:true,searchColumn:'title',searchPlaceholder:'Search programs',frontendFilters:bookingProgramFilters()}},children:node.children?.map(convertCard)}];
        }
        if(related.has(String(props.directoryResultsFor))){
            if(props.directoryResultCount===true)return [];
            const {directoryResultsFor,...rest}=props;
            return [{...node,props:rest}];
        }
        const upgradeControls=(value:any,program:boolean)=>{
            if(!value||value.frontendFilters)return value;
            const old=value.filters??[];
            const retained=old.filter((f:any)=>!(value.searchColumn==='title'&&f.column==='title'&&f.operator==='contains'&&f.label==='Title contains'));
            const defaults=bookingProgramFilters();
            const next=retained.map((f:any)=>{
                const match=program&&defaults.find(d=>d.id===f.id&&d.column===f.column&&d.label===f.label&&f.type==='text'&&f.operator==='contains');
                return match||{...f,filterType:f.type??'text',operator:f.operator??'eq'};
            });
            if(program)for(const filter of defaults)if(!next.some((f:any)=>f.column===filter.column))next.push(filter);
            if(!program&&old.length===retained.length)return value;
            changed=true;
            const {filters,...rest}=value;
            return {...rest,frontendFilters:next,...(program?{compactFilters:true,searchPlaceholder:value.searchPlaceholder&&value.searchPlaceholder!=='Find a program'?value.searchPlaceholder:'Search programs'}:{})};
        };
        const binding=props.binding as {viewId?:string;hiddenFilters?:{column?:string;operator?:string;value?:{path?:string}}[]}|undefined;
        const parentScoped=binding?.hiddenFilters?.some(f=>f.column==='institutionId'&&f.operator==='eq'&&f.value?.path==='page.recordId');
        if(role==='institution'&&node.type==='Repeater'&&binding?.viewId===view&&(props.listAlias==='programs'||parentScoped)) {
            return [{...node,props:{...props,controls:upgradeControls(props.controls,true)}}];
        }
        if(role==='directory'&&node.type==='Repeater'&&node.versions?.some(v=>v.id==='programs')){
            return [{...node,props:{...props,controls:upgradeControls(props.controls,false)},versions:node.versions.map(v=>v.id!=='programs'?v:{...v,overrides:{...v.overrides,props:{...v.overrides.props,controls:upgradeControls(v.overrides.props?.controls??props.controls,true)}}})}];
        }
        return [{...node,...(node.children?{children:walk(node.children)}:{})}];
    });
    const content=walk(layout.content);
    return changed?{...layout,content}:undefined;
}
