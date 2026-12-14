import type { Call } from './ads-campaigns.js';

type Campaign={id:string;name:string;status:string;advertisingChannelType:string;amountMicros:string};
type Outcome={operationIndex:string;status:{code:number;message?:string}};
export type Simulation={campaigns?:Campaign[];jobs?:Record<string,Outcome[]>;next?:number};

// Only the guided workflows have stateful fixtures. Unknown REST calls still return request previews.
export function simulate(state:Simulation,customer:string,call:Call) {
    const root='customers/'+customer;
    const campaigns=state.campaigns??=[];
    const jobs=state.jobs??={};
    const next=()=>String(state.next=(state.next??1000)+1);
    const body=call.body;
    const job=call.parameters.resourceName?.split('/').pop()??'';
    switch(call.method.slice('googleads.customers.'.length)){
        case 'googleAds.search': {
            const query=String(body.query);
            const jobId=/batch_job\.id = (\d+)/.exec(query)?.[1];
            if(jobId) {
                const count=jobs[jobId]?.length;
                return {results:count?[{batchJob:{id:jobId,status:'DONE',metadata:{operationCount:String(count),executedOperationCount:String(count)}}}]:[]};
            }
            if(query.includes('FROM you_tube_video_upload '))return {results:query.endsWith(' = 100')?[{youTubeVideoUpload:{videoUploadId:'100',state:'PROCESSED',videoId:'demoVideo01'}}]:[]};
            if(!query.includes('FROM campaign '))return {results:[]};
            const channel=/campaign\.advertising_channel_type = '([A-Z_]+)'/.exec(query)?.[1];
            const id=/campaign\.id = (\d+)/.exec(query)?.[1];
            return {results:campaigns.filter(c=>(!channel||channel===c.advertisingChannelType)&&(!id||c.id===id))
                .slice(-10).reverse().map(({amountMicros,...campaign})=>({campaign,campaignBudget:{amountMicros},customer:{currencyCode:'USD'},
                    metrics:{impressions:'1000',clicks:'40',costMicros:'12000000',conversions:4,conversionsValue:80}}))};
        }
        case 'googleAds.mutate': {
            const operations=body.mutateOperations as {campaignOperation?:{create?:Campaign;update?:{resourceName:string}};
                campaignBudgetOperation?:{create?:{amountMicros:string}}}[];
            const amountMicros=operations?.[0]?.campaignBudgetOperation?.create?.amountMicros;
            const op=operations?.[1]?.campaignOperation;
            if(!amountMicros || !op || body.validateOnly) return {results:[]};
            let id=op.update?.resourceName.split('/').pop();
            if(op.create) {
                if(campaigns.length>=100)throw Error('simulation_full');
                id=next();
                campaigns.push({id,name:op.create.name,status:op.create.status,advertisingChannelType:op.create.advertisingChannelType,amountMicros});
            } else {
                const current=campaigns.find(c=>c.id===id);
                if(!current)throw Error('missing_campaign');
                current.amountMicros=amountMicros;
            }
            return {campaignId:id,resourceName:root+'/campaigns/'+id};
        }
        case 'assets.mutate': return {results:[{resourceName:root+'/assets/'+next()}]};
        case 'batchJobs.mutate': {
            const id=next();
            if(Object.keys(jobs).length>=10)delete jobs[Object.keys(jobs)[0]!];
            jobs[id]=[];
            return {result:{resourceName:root+'/batchJobs/'+id}};
        }
        case 'batchJobs.addOperations': {
            const results=jobs[job]!;
            const operations=body.mutateOperations as {campaignOperation?:{update?:{resourceName:string;status?:string}}}[];
            for(const op of operations) {
                const update=op.campaignOperation?.update;
                const found=campaigns.find(c=>root+'/campaigns/'+c.id===update?.resourceName);
                const supported=found && update?.status==='PAUSED';
                if(supported)found.status='PAUSED';
                results.push({operationIndex:String(results.length),status:supported?{code:0}:{code:3,message:'Missing campaign or unmodelled operation'}});
            }
            return {totalOperations:String(results.length),nextSequenceToken:String(results.length)};
        }
        case 'batchJobs.run':return {name:root+'/operations/'+job};
        case 'batchJobs.listResults':{
            const results=jobs[job]??[],start=Number(call.parameters.pageToken??0);
            return {results:results.slice(start,start+10),...(start+10<results.length?{nextPageToken:String(start+10)}:{})};
        }
        default:return {results:[]};
    }
}
