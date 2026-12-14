import type { ApiFetch } from './external-http.js';
import { google, type Call } from './ads-campaigns.js';

// Guided Search uses the same simulated account as reports and REST tools.
export function simulatedSearch(state: Simulation, customer: string): ApiFetch {
    return async (input, init) => {
        const request = new Request(input, init);
        const body = await request.json() as Record<string, unknown>;
        const method = request.url.split(':').pop();
        if (method === 'search') {
            const query = String(body.query);
            if (query.includes('FROM customer ')) return Response.json({ results: [{ customer: { currencyCode: 'USD' } }] });
            if (query.includes('FROM ad_group_ad ')) {
                const id = /ad_group_ad\.ad\.id = (\d+)/.exec(query)?.[1];
                const campaign = state.campaigns?.find(c => c.adId && c.adId === id);
                return Response.json({ results: campaign ? [{ campaign, adGroupAd: { ad: { id, type: 'RESPONSIVE_SEARCH_AD' } } }] : [] });
            }
            return Response.json(simulate(state, customer, google('googleAds.search', body)));
        }
        if (method !== 'mutate' || !Array.isArray(body.mutateOperations)) throw Error('unsupported_simulation');
        if (body.validateOnly) return Response.json({});
        const operations = body.mutateOperations;
        const edit = operations[0]?.adOperation?.update;
        if (edit) {
            const campaign = state.campaigns?.find(c => c.adId === edit.resourceName.split('/').pop());
            if (!campaign) throw Error('missing_ad');
            campaign.ad = edit;
        } else {
            simulate(state, customer, google('googleAds.mutate', body));
        }
        return Response.json({ mutateOperationResponses: operations.map(() => ({})) });
    };
}

type Campaign={adId?:string;ad?:unknown;id:string;name:string;status:string;advertisingChannelType:string;amountMicros:string};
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
            const operations=body.mutateOperations as {campaignOperation?:{create?:Campaign;update?:{resourceName:string;name?:string}};adGroupAdOperation?:{create?:{ad?:unknown}};
                campaignBudgetOperation?:{create?:{amountMicros:string}}}[];
            const amountMicros=operations?.[0]?.campaignBudgetOperation?.create?.amountMicros;
            const op=operations?.[1]?.campaignOperation ?? operations?.[0]?.campaignOperation;
            if(!op || body.validateOnly || (!amountMicros && !op.update?.name)) return {results:[]};
            let id=op.update?.resourceName.split('/').pop();
            if(op.create) {
                if(campaigns.length>=100)throw Error('simulation_full');
                id=next();
                if (!amountMicros) throw Error('missing_budget');
                const ad = operations.find(o => o.adGroupAdOperation)?.adGroupAdOperation?.create?.ad;
                campaigns.push({id,...(ad && op.create.advertisingChannelType === 'SEARCH' ? {adId:next(), ad} : {}),name:op.create.name,status:op.create.status,advertisingChannelType:op.create.advertisingChannelType,amountMicros});
            } else {
                const current=campaigns.find(c=>c.id===id);
                if(!current)throw Error('missing_campaign');
                if (amountMicros) current.amountMicros=amountMicros;
                if (op.update?.name) current.name=op.update.name;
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
