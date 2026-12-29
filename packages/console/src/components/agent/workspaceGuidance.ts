import {contextPermissions, type KnowledgeCard, type KnowledgeDiscovery,
    type MemoryFact,type MemoryRecipient} from '@frontbase/agent/control-plane';
import {modelRequest,modelApi} from './workspaceModels';

type Snapshot={recipient:MemoryRecipient;pool:string;skills:string[];
    labels:Omit<KnowledgeCard,'source'|'authorize'|'matches'>[]};
type Empty={empty:true};

/** Session-only. No catalogs, evidence or server handles enter offline storage. */
export async function workspaceGuidance(tag:string,signal:AbortSignal):Promise<KnowledgeDiscovery|null>{
    const load=<T>(abort:AbortSignal,read?:string)=>modelRequest<T>(modelApi+'/profile?guidance=1',{
        cache:'no-store',signal:abort,headers:{'x-frontbase-routing-tag':tag,
            ...(read && {'x-frontbase-guidance-read':read})},
    });
    const first=await load<Snapshot|Empty>(signal);
    if('empty' in first)return null;
    const {recipient,pool,skills}=first;
    const scope=contextPermissions(recipient,'browser');
    if(!scope || !pool)throw Error('Workspace guidance unavailable.');
    let initial=true;
    return {recipient,skills,destination:'browser',
        async catalog(abort){
            const current=initial?first:await load<Snapshot|Empty>(abort);
            initial=false;
            if('empty' in current || current.pool!==pool || !scope.matches(current.recipient,'browser'))
                throw Error('Workspace guidance changed.');
            // The authenticated endpoint has checked every label and rechecks
            // the complete pool and selected source at each subsequent read.
            return current.labels.map((label,i)=>Object.freeze({...label,matches:scope.matches,
                authorize:async(card:KnowledgeCard,who:MemoryRecipient,where:KnowledgeDiscovery['destination'])=>
                    scope.matches(who,where)&&card.stamp===label.stamp&&card.appliesWhen===label.appliesWhen,
                source:scope.guard({async read(_who,_where,signal){
                    const result=await load<{value:MemoryFact}>(signal,pool+'.'+i);
                    return result.value;
                }}),
            }));
        },
    };
}
