import { defineTool } from '@frontbase/agent/mcp-sdk';
import { z } from 'zod/v4';
import { google, type Call, type Row } from './ads-campaigns.js';
import { schemas } from './ads-v26.js';

const id=z.string().regex(/^[1-9]\d{0,18}$/);
const allowed=schemas.GoogleAdsGoogleadsV26Services__MutateOperation!;
const operation=z.record(z.string(),z.unknown()).refine(op=>Object.keys(op).length===1 && Object.hasOwn(allowed,Object.keys(op)[0]!));
export const bulk=z.array(operation).min(1).max(1000);
type Execute=(args:Call)=>Promise<Row>;
export function jobTools(customer:string,stage:(ops:Row[])=>Promise<Row>,execute:Execute) {
    const root='customers/'+customer;
    return [
        defineTool({name:'propose_bulk_pause',permission:'ads.propose',effect:'write',
            description:'Propose pausing a list of distinct campaign IDs in a reviewed asynchronous batch. Review per-operation results for partial failures.',
            fields:{campaignIds:z.array(id).min(1).max(1000)},run({campaignIds}){
                if(new Set(campaignIds).size!==campaignIds.length) throw Error('duplicate_campaign');
                return stage(campaignIds.map(cid=>({campaignOperation:{update:{resourceName:root+'/campaigns/'+cid,status:'PAUSED'},updateMask:'status'}})));
            }}),
        defineTool({name:'propose_batch_job',permission:'ads.propose',effect:'write',
            description:'Propose independent Google MutateOperation objects for a batch. No temporary IDs across operations. Partial failures are possible.',
            fields:{operations:bulk},run:({operations})=>stage(operations)}),
        defineTool({name:'batch_job_status',permission:'ads.read',effect:'read',fields:{jobId:id},
            description:'Poll by numeric batch job ID until DONE. Then request batch_job_results. Do not resubmit an uncertain job.',
            run:({jobId})=>execute(google('googleAds.search',{query:'SELECT batch_job.id, batch_job.status, batch_job.metadata.operation_count, batch_job.metadata.executed_operation_count FROM batch_job WHERE batch_job.id = '+jobId}))}),
        defineTool({name:'batch_job_results',permission:'ads.read',effect:'read',fields:{jobId:id,pageToken:z.string().min(1).max(4096).optional()},
            description:'Read ten per-operation batch outcomes. Follow nextPageToken to inspect failures.',
            run:({jobId,pageToken})=>execute(google('batchJobs.listResults',{},{
                resourceName:root+'/batchJobs/'+jobId,pageSize:'10',...(pageToken?{pageToken}:{})}))}),
    ];
}
export function checkBatch(customer:string,operations:Row[]) {
    const ops=bulk.parse(operations);
    if(JSON.stringify(ops).length>240000) throw Error('oversize_batch');
    for(const op of ops) {
        for(const [,owner] of JSON.stringify(op).matchAll(/customers\/(\d+)\//g))
            if(owner!==customer) throw Error('foreign_customer');
        if(/\/-\d+["~]/.test(JSON.stringify(op))) throw Error('independent_operations_required');
    }
    return ops;
}
export async function runBatch(customer:string,operations:Row[],execute:Execute) {
    const ops=checkBatch(customer,operations);
    const created=await execute(google('batchJobs.mutate',{operation:{create:{}}}));
    const resourceName=(created.result as {result?:{resourceName?:string}})?.result?.resourceName;
    if(!resourceName || !new RegExp('^customers/'+customer+'/batchJobs/[1-9][0-9]*$').test(resourceName)) throw Error('invalid_job');
    const jobId=resourceName.split('/').pop();
    let sequenceToken:string|undefined, uploaded=0;
    try {
        for(let start=0;start<ops.length;start+=100){
            const mutateOperations=ops.slice(start,start+100);
            const page=await execute(google('batchJobs.addOperations',{mutateOperations,...(sequenceToken?{sequenceToken}:{})},{resourceName}));
            const result=page.result as {nextSequenceToken?:string;totalOperations?:string};
            if(Number(result.totalOperations)!==start+mutateOperations.length) throw Error('unconfirmed_chunk');
            uploaded+=mutateOperations.length;
            sequenceToken=result.nextSequenceToken;
            if(uploaded<ops.length && !sequenceToken)throw Error('missing_sequence');
        }
        const run=await execute(google('batchJobs.run',{},{resourceName}));
        const operation=run.result as {name?:string;error?:unknown};
        if(!operation.name || operation.error) throw Error('unconfirmed_run');
        return {jobId,operation:operation.name,uploaded,status:'SUBMITTED'};
    } catch {
        return {jobId,uploaded,status:'CHECK_JOB',message:'Submission incomplete or uncertain. Inspect this job before retrying.'};
    }
}
