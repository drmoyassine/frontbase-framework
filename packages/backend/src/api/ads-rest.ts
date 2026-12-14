import { defineIntegration, defineTool } from '@frontbase/agent/mcp-sdk';
import { z } from 'zod/v4';
import { methods, schemas, revision } from './ads-v26.js';
import { guardedExternalFetch, type ApiFetch } from './external-http.js';
import type { SavePlan, SearchPlan } from './search-campaigns.js';

import { campaignTools, google, type Guard, type Row } from './ads-campaigns.js';
import { jobTools, runBatch, checkBatch } from './ads-jobs.js';
import { simulate, type Simulation } from './ads-simulation.js';

const fields = {
    method: z.string().max(180),
    parameters: z.record(z.string(), z.string().max(4096)).default({}),
    body: z.record(z.string(), z.unknown()).default({}),
};
const request = z.strictObject(fields);
type Args = z.output<typeof request>;
const read = (id: string) => methods[id]?.verb === 'GET' ||
    ['googleads.customers.googleAds.search','googleads.customers.googleAds.searchStream',
     'googleads.googleAdsFields.search','googleads.customers.generateKeywordIdeas',
     'googleads.customers.generateKeywordHistoricalMetrics'].includes(id);

export function resolveAds(customer: string, input: Args, upload = false) {
    const { method, body, parameters } = request.parse(input);
    if (!/^\d{10}$/.test(customer) || !Object.hasOwn(methods, method)) throw Error('unknown_method');
    const spec = methods[method]!;
    let path = spec.path;
    const query = new URLSearchParams();
    for (const key of Object.keys(parameters))
        if (!Object.hasOwn(spec.parameters, key)) throw Error('unknown_parameter');
    for (const [key, p] of Object.entries(spec.parameters)) {
        const value = key === 'customerId' ? customer : parameters[key];
        if (key === 'customerId' && parameters[key] !== undefined && parameters[key] !== customer) throw Error('account');
        if (value === undefined && !p.required && p.location === 'query') continue;
        if (!value || (p.pattern && !new RegExp(p.pattern).test(value))) throw Error('parameter');
        if (p.location === 'query') query.set(key, value);
        else {
            if (!value.split('/').every(s => /^[\w.~-]+$/.test(s) && s !== '.' && s !== '..') ||
                (value.startsWith('customers/') && value.split('/')[1] !== customer)) throw Error('resource');
            path = path.replace('{+' + key + '}', value);
        }
    }
    if (path.includes('{')) throw Error('unresolved_path');
    const props = spec.request ? schemas[spec.request] : undefined;
    for (const key of Object.keys(body))
        if (!props || !Object.hasOwn(props, key) || spec.parameters[key]?.location === 'path') throw Error('unknown_field');
    if (JSON.stringify(input).length > (upload ? 8_000_000 : 262144)) throw Error('size');
    return { verb: spec.verb, path: path + (query.size ? '?' + query : ''), ...(spec.request && { body }) };
}

export function adsRest(customer: string, token: string | undefined, fetcher: ApiFetch, save: SavePlan, state:Simulation={}) {
    const simulated = token === undefined;
    async function execute(input: Args,upload=false):Promise<Row> {
        const resolved = resolveAds(customer, input,upload);
        if (simulated) return { simulated: true, method: input.method, ...(!upload && {request:resolved}), result:simulate(state,customer,input) };
        const response = await guardedExternalFetch(fetcher, 'https://googleads.googleapis.com/' + resolved.path, {
            method: resolved.verb, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
            ...(resolved.body && { body: JSON.stringify(resolved.body) }),
        });
        if (!response.ok) throw Error('ads_request_failed');
        return { simulated: false, result: response.status === 204 ? {} : await response.json() };
    }
    async function stage(args:Args,guard?:Guard) {
        const resolved=resolveAds(customer,args);
        if(read(args.method)) throw Error('use_read');
        const id=crypto.randomUUID(),expires=Date.now()+900000;
        await save({id,expires,customer,currency:simulated?'Simulation':'Live',action:args.method,operations:[args],guard});
        return {simulated,id,expires,approvalRequired:true,verb:resolved.verb,method:args.method};
    }
    async function batch(operations:Row[]){
        const id=crypto.randomUUID(),expires=Date.now()+900000;
        await save({id,expires,customer,currency:simulated?'Simulation':'Live',action:'Submit asynchronous batch',operations:checkBatch(customer,operations)});
        return {simulated,id,expires,approvalRequired:true,operations:operations.length};
    }
    return {
        async apply(plan: SearchPlan) {
            if(plan.customer!==customer || plan.expires<=Date.now() || plan.currency!==(simulated?'Simulation':'Live')) throw Error('invalid_plan');
            if(plan.action==='Submit asynchronous batch') return {simulated,...await runBatch(customer,plan.operations,execute)};
            if(plan.guard){
                const guard=plan.guard;
                if(!/^[1-9]\d{0,18}$/.test(guard.campaignId))throw Error('campaign');
                const data=await execute(google('googleAds.search',{query:'SELECT campaign.id, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros FROM campaign WHERE campaign.id = '+guard.campaignId}));
                const row=(data.result as {results?:{campaign?:Row;campaignBudget?:Row}[]}).results?.[0];
                if(row?.campaign?.id!==guard.campaignId || row.campaign.status!=='PAUSED' ||
                    row.campaign.advertisingChannelType!==guard.channel || row.campaignBudget?.amountMicros!==guard.expectedBudgetMicros)
                    throw Error('stale_budget');
            }
            if (plan.customer !== customer || plan.expires <= Date.now() || plan.operations.length !== 1 ||
                plan.currency !== (simulated ? 'Simulation' : 'Live') || plan.action !== plan.operations[0]?.method)
                throw Error('invalid_proposal');
            return execute(request.parse(plan.operations[0]),Boolean(plan.upload));
        },
        integration: defineIntegration({ id:'frontbase.google-ads-rest', version:'0.1.0', title:'Google Ads REST v26' }, [
            ...campaignTools(customer,stage,execute),
            ...jobTools(customer,batch,execute),
            defineTool({
                name:'ads_catalog', permission:'ads.catalog', effect:'read',
                description:'Find Google Ads v26 methods by filter or describe an exact method or schema. Follow named schema references with schema.',
                fields:{ filter:z.string().max(180).default(''), method:z.string().max(180).optional(), schema:z.string().max(200).optional() },
                async run({filter, method, schema}) {
                    if (schema && Object.hasOwn(schemas,schema)) return { schema, fields: schemas[schema] };
                    if (method && Object.hasOwn(methods,method)) {
                        const m = methods[method]!;
                        return { method, ...m, fields:m.request && schemas[m.request], tool:read(method)?'ads_read':'ads_propose' };
                    }
                    return { revision, simulated, methods:Object.keys(methods).filter(k=>k.toLowerCase().includes(filter.toLowerCase())) };
                },
            }),
            defineTool({
                name:'ads_read', permission:'ads.read', effect:'read', fields,
                description:'Call an ads_catalog read method. Pass method, string parameters and JSON body. Customer ID is bound to this installation.',
                async run(args) {
                    if (!read(args.method)) throw Error('approval_required');
                    return execute(args);
                },
            }),
            defineTool({
                name:'ads_propose', permission:'ads.propose', effect:'write', fields,
                description:'Stage one Google Ads REST request by method, string parameters and JSON body for separate administrator review. No provider call.',
                run:args=>stage(args),
            }),
        ]),
    };
}
