import { z } from 'zod';
import type { PageComponent, PageLayoutData } from '../ssr/types.js';
import { walkBlockTree } from '../block-versions.js';

export const publicationListSourceSchema=z.object({kind:z.literal('publication'),hash:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export function standardPublicationQueries(layout:PageLayoutData):string[]{
    const result=new Set<string>();
    const inspect=(node:PageComponent,props=node.props??{})=>{
        const binding=(props.binding??node.binding) as Record<string,any>|undefined;
        if(binding?.source?.kind!=='publication')return;
        publicationListSourceSchema.parse(binding.source);
        if(node.type!=='Repeater'||binding.dataSourceId!=='frontbase:publication'||!['institutions','programs','articles'].includes(binding.tableName))throw Error('invalid_snapshot_binding');
        result.add(`directory.${({institutions:'institution',programs:'program',articles:'article'} as Record<string,string>)[binding.tableName]}.list`);
    };
    walkBlockTree(layout.content,node=>{inspect(node);for(const version of node.versions??[])if(version.overrides.props?.binding)inspect(node,{...node.props,...version.overrides.props});});
    return [...result];
}
