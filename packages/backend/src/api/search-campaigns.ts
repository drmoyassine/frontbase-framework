import { defineIntegration, defineTool } from '@frontbase/agent/mcp-sdk';
import { z } from 'zod/v4';
import { guardedExternalFetch, type ApiFetch } from './external-http.js';
import { json } from '../provider-oauth.js';

type Operation = Record<string, unknown>;
export type SearchPlan = {
    id: string; expires: number; customer: string; currency: string; action: string;
    guidedSearch?: boolean; campaignId?: string; adId?: string; guard?:import('./ads-campaigns.js').Guard; upload?:{sha256:string;bytes:number;mime:string}; operations: Operation[];
};
export type SavePlan = (plan: SearchPlan) => Promise<void>;
const id = z.string().regex(/^[1-9]\d{0,18}$/);
const name = z.string().trim().min(1).max(100);
const budget = z.string().regex(/^[1-9]\d{0,14}$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const creative = {
    headlines: z.array(z.string().trim().min(1).max(30)).min(3).max(15),
    descriptions: z.array(z.string().trim().min(1).max(90)).min(2).max(4),
    finalUrl: z.string().url().max(2048).regex(/^https:\/\//),
};
function ad(input: { headlines: string[]; descriptions: string[]; finalUrl: string }) {
    const url = new URL(input.finalUrl);
    if (url.username || url.password) throw Error('invalid_url');
    const assets = (lines: string[]) => {
        if (new Set(lines.map(l => l.toLowerCase())).size !== lines.length) throw Error('duplicate_asset');
        return lines.map(text => ({ text }));
    };
    return { finalUrls: [input.finalUrl], responsiveSearchAd: {
        headlines: assets(input.headlines), descriptions: assets(input.descriptions),
    } };
}

export function searchClient(customer: string, token: string, fetcher: ApiFetch) {
    if (!/^\d{10}$/.test(customer)) throw Error('invalid_customer');
    const root = 'customers/' + customer;
    async function api(method: 'search' | 'mutate', payload: Operation) {
        return json(await guardedExternalFetch(fetcher, 'https://googleads.googleapis.com/v26/' + root + '/googleAds:' + method, {
            method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
            body: JSON.stringify(payload),
        }), 512 * 1024);
    }
    async function check(plan: SearchPlan) {
        if (plan.customer !== customer || plan.expires <= Date.now()) throw Error('expired_plan');
        const account = await api('search', { query: 'SELECT customer.currency_code FROM customer LIMIT 1' });
        if (account.results?.[0]?.customer?.currencyCode !== plan.currency) throw Error('currency_mismatch');
        if (plan.campaignId) {
            const cid = id.parse(plan.campaignId);
            const found = await api('search', { query: 'SELECT campaign.id, campaign.status, campaign.advertising_channel_type FROM campaign WHERE campaign.id = ' + cid });
            const campaign = found.results?.[0]?.campaign;
            if (campaign?.id !== cid || campaign.status !== 'PAUSED' || campaign.advertisingChannelType !== 'SEARCH')
                throw Error('paused_search_required');
            if (plan.adId) {
                const aid = id.parse(plan.adId);
                const links = await api('search', { query: 'SELECT campaign.id, ad_group_ad.ad.id, ad_group_ad.ad.type FROM ad_group_ad WHERE ad_group_ad.ad.id = ' + aid + ' LIMIT 2' });
                const row = links.results?.[0];
                if (links.results?.length !== 1 || links.nextPageToken || row?.campaign?.id !== cid ||
                    row.adGroupAd?.ad?.type !== 'RESPONSIVE_SEARCH_AD' || row.adGroupAd?.ad?.id !== aid)
                    throw Error('ad_not_exclusive');
            }
        }
    }
    const mutate = (plan: SearchPlan, validateOnly: boolean) => api('mutate', {
        mutateOperations: plan.operations, partialFailure: false, validateOnly,
    });
    return {
        async validate(plan: SearchPlan) {
            await check(plan);
            await mutate(plan, true);
        },
        async apply(plan: SearchPlan) {
            await check(plan);
            if (plan.expires <= Date.now()) throw Error('expired_plan');
            const result = await mutate(plan, false);
            if (result.partialFailureError || !Array.isArray(result.mutateOperationResponses) ||
                result.mutateOperationResponses.length !== plan.operations.length) throw Error('unverified_result');
            return result.mutateOperationResponses.flatMap((r: Record<string, { resourceName?: string }>) =>
                Object.values(r).map(v => v.resourceName).filter(Boolean));
        },
        async list() {
            const result = await api('search', { query: "SELECT campaign.id, campaign.name, campaign.status, campaign_budget.amount_micros, customer.currency_code FROM campaign WHERE campaign.advertising_channel_type = 'SEARCH' AND campaign.status != 'REMOVED' ORDER BY campaign.id DESC LIMIT 25" });
            return { campaigns: result.results ?? [] };
        },
    };
}

// Agents can only submit validated proposals. The authenticated review route owns execution.
export function searchCampaigns(customer: string, token: string, fetcher: ApiFetch, save: SavePlan, simulated = false) {
    const client = () => searchClient(customer, token, fetcher);
    const root = 'customers/' + customer;
    async function propose(input: Omit<SearchPlan, 'id' | 'expires' | 'customer'>) {
        const plan = { ...input, customer, id: crypto.randomUUID(), expires: Date.now() + 900000 };
        await client().validate(plan);
        await save(plan);
        return { simulated, proposalId: plan.id, expires: plan.expires, status: 'Awaiting review in MCP settings. No Google Ads change applied.' };
    }
    const newBudget = (amountMicros: string) => ({ campaignBudgetOperation: { create: {
        resourceName: root + '/campaignBudgets/-1', amountMicros, explicitlyShared: false, deliveryMethod: 'STANDARD',
    } } });
    return defineIntegration({ id: 'frontbase.google-ads-search', title: 'Google Ads Search', version: '0.1.0' }, [
        defineTool({
            name: 'list_search_campaigns', description: 'List up to 25 Search campaigns, status, currency and daily budgets in micros.',
            permission: 'campaigns.read', effect: 'read', fields: {}, run: async () => ({ simulated, ...await client().list() }),
        }),
        defineTool({
            name: 'propose_search_campaign', permission: 'campaigns.propose', effect: 'write',
            description: 'Validate a paused Search campaign, manual CPC group and responsive ad for admin review. Use currency and positive integer strings in micros. Requires an explicit non-EU-political declaration.',
            fields: { name, currency, dailyBudgetMicros: budget, cpcBidMicros: budget, groupName: name,
                locationId: id, languageId: id, keywords: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
                euPoliticalAdvertising: z.literal('DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING'), ...creative },
            run(input) {
                const campaign = root + '/campaigns/-2', adGroup = root + '/adGroups/-3';
                return propose({ action: 'Create paused Search campaign', currency: input.currency, operations: [
                    newBudget(input.dailyBudgetMicros),
                    { campaignOperation: { create: { resourceName: campaign, name: input.name,
                        status: 'PAUSED', advertisingChannelType: 'SEARCH', manualCpc: {},
                        containsEuPoliticalAdvertising: input.euPoliticalAdvertising,
                        campaignBudget: root + '/campaignBudgets/-1',
                        networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
                    } } },
                    { campaignCriterionOperation: { create: { campaign, location: { geoTargetConstant: 'geoTargetConstants/' + input.locationId } } } },
                    { campaignCriterionOperation: { create: { campaign, language: { languageConstant: 'languageConstants/' + input.languageId } } } },
                    { adGroupOperation: { create: { campaign, resourceName: adGroup, name: input.groupName,
                        type: 'SEARCH_STANDARD', status: 'PAUSED', cpcBidMicros: input.cpcBidMicros } } },
                    ...input.keywords.map(text => ({ adGroupCriterionOperation: { create: {
                        adGroup, status: 'ENABLED', keyword: { text, matchType: 'EXACT' },
                    } } })),
                    { adGroupAdOperation: { create: { adGroup, status: 'PAUSED', ad: ad(input) } } },
                ] });
            },
        }),
        defineTool({
            name: 'propose_campaign_edit', permission: 'campaigns.propose', effect: 'write',
            description: 'Propose renaming a paused Search campaign and/or assigning a new dedicated daily budget. Supply campaignId and currency. No activation.',
            fields: { campaignId: id, currency, name: name.optional(), dailyBudgetMicros: budget.optional() },
            run(input) {
                if (!input.name && !input.dailyBudgetMicros) throw Error('empty_update');
                const changes = {
                    ...(input.name && { name: input.name }),
                    ...(input.dailyBudgetMicros && { campaignBudget: root + '/campaignBudgets/-1' }),
                };
                return propose({ action: 'Edit paused campaign', currency: input.currency, campaignId: input.campaignId,
                    operations: [
                        ...(input.dailyBudgetMicros ? [newBudget(input.dailyBudgetMicros)] : []),
                        { campaignOperation: { update: { resourceName: root + '/campaigns/' + input.campaignId, ...changes },
                            updateMask: Object.keys(changes).join(',') } },
                    ] });
            },
        }),
        defineTool({
            name: 'propose_search_ad_edit', permission: 'campaigns.propose', effect: 'write',
            description: 'Replace all headlines, descriptions, pinning and final URLs of one responsive Search ad in a paused campaign. Provide complete replacement lists.',
            fields: { campaignId: id, adId: id, currency, ...creative },
            run(input) {
                return propose({ action: 'Replace responsive ad copy and destination', currency: input.currency,
                    campaignId: input.campaignId, adId: input.adId, operations: [{ adOperation: {
                        update: { resourceName: root + '/ads/' + input.adId, ...ad(input) },
                        updateMask: 'responsiveSearchAd.headlines,responsiveSearchAd.descriptions,finalUrls',
                    } }] });
            },
        }),
    ]);
}
