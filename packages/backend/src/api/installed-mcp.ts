import { keywordSeeds } from '@frontbase/agent/keyword-seeds';
import { defineIntegration, defineTool } from '@frontbase/agent/mcp-sdk';
import { z } from 'zod/v4';
import { guardedExternalFetch, type ApiFetch } from './external-http.js';
import { searchCampaigns, type SavePlan } from './search-campaigns.js';

import { adsRest } from './ads-rest.js';
const rest = /^frontbase:\/\/google-ads-rest\/0\.1\.0\/(?:mcc\/\d{10}\/)?(simulation|\d{10})$/;
const offline = 'frontbase://keyword-seeds/0.1.0';
const search = /^frontbase:\/\/google-ads-search\/0\.1\.0\/(?:mcc\/\d{10}\/)?(\d{10})$/;
const planner = /^frontbase:\/\/google-ads\/0\.1\.0\/(?:mcc\/\d{10}\/)?(\d{10})$/;
const accessToken = z.string().regex(/^[a-zA-Z0-9._~+\/-]+=*$/).max(8192);
const numeric = z.string().regex(/^\d{1,12}$/);

export const managerId=(url:string)=>/\/mcc\/(\d{10})\//.exec(url)?.[1];
export function adsTransport(url:string,fetcher:ApiFetch):ApiFetch {
    const manager=managerId(url);
    if(!manager)return fetcher;
    return (input,init,options)=>{
        if(new URL(input instanceof Request?input.url:String(input)).origin!=='https://googleads.googleapis.com')throw Error('invalid_ads_host');
        const headers=new Headers(init?.headers??(input instanceof Request?input.headers:undefined));
        headers.set('login-customer-id',manager);
        return fetcher(input,{...init,headers},options);
    };
}
export function installationType(url: string) {
    if (url === offline) return 'offline';
    if (url.startsWith('frontbase://google-ads') && managerId(url) && (url.endsWith('/simulation') || managerId(url)===url.split('/').pop())) return 'unsupported';
    if (rest.test(url)) return url.endsWith('/simulation') ? 'simulation' : 'rest';
    if (search.test(url)) return 'search';
    if (planner.test(url)) return 'planner';
    if (/^frontbase:/i.test(url.trim())) return 'unsupported';
    return 'remote';
}

export function validCredential(url: string, token: unknown) {
    switch (installationType(url)) {
        case 'unsupported': return false;
        case 'simulation':
        case 'offline': return token == null || token === '';
        case 'rest':
        case 'search':
        case 'planner': return accessToken.safeParse(token).success;
        case 'remote': return token == null || typeof token === 'string';
    }
}

// Keep Google's int64 values as strings, including bid amounts in account currency micros.
const metrics = z.object({
    avgMonthlySearches: z.string().optional(), competition: z.string().optional(),
    lowTopOfPageBidMicros: z.string().optional(), highTopOfPageBidMicros: z.string().optional(),
});
const ideas = z.object({ results: z.array(z.object({
    text: z.string(), keywordIdeaMetrics: metrics.optional(),
})).default([]) });

function keywordPlanner(customer: string, token: string, fetcher: ApiFetch) {
    return defineIntegration({
        id: 'frontbase.google-ads', version: '0.1.0', title: 'Google Ads Keyword Planner',
    }, [defineTool({
        name: 'generate_keyword_ideas', permission: 'keywords.research', effect: 'read',
        description: 'Find Google Search keyword ideas. Supply keywords (1–20 strings), languageId and locationIds (Google numeric IDs as strings). Returns monthly searches, competition and bid ranges in micros.',
        fields: {
            keywords: z.array(z.string().trim().min(1).max(80)).min(1).max(20),
            languageId: numeric, locationIds: z.array(numeric).min(1).max(10),
            limit: z.number().int().min(1).max(20).default(10),
        },
        async run({ keywords, languageId, locationIds, limit }, { signal }) {
            const response = await guardedExternalFetch(fetcher,
                'https://googleads.googleapis.com/v26/customers/' + customer + ':generateKeywordIdeas', {
                    method: 'POST', signal,
                    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
                    body: JSON.stringify({
                        keywordSeed: { keywords }, language: 'languageConstants/' + languageId,
                        geoTargetConstants: locationIds.map(id => 'geoTargetConstants/' + id),
                        keywordPlanNetwork: 'GOOGLE_SEARCH', pageSize: limit,
                    }),
                });
            if (!response.ok) throw Error('keyword_request_failed');
            const { results } = ideas.parse(await response.json());
            return { results: results.slice(0, limit) };
        },
    })]);
}

// This public listing owns no credentials and never loads workspace installations.
export function builtinCatalog() {
    const unavailable = async (): Promise<never> => { throw Error('catalog_only'); };
    return {
        version: 1, target: 'workspace-engine',
        packages: [
            keywordSeeds.manifest,
            adsRest('1234567890', undefined, unavailable, unavailable).integration.manifest,
            keywordPlanner('', '', unavailable).manifest,
            searchCampaigns('', '', unavailable, unavailable).manifest,
        ],
    };
}

/** Internal dispatch only, after the workspace route has resolved its grants and tenant. */
export async function installedRequest(url: string, token: unknown, tenant: string, id: string,
    method: string, params: Record<string, unknown>, fetcher: ApiFetch, save?: SavePlan, state?:import('./ads-simulation.js').Simulation) {
    fetcher=adsTransport(url,fetcher);
    if (!validCredential(url, token)) throw Error('invalid_installation');
    const match = planner.exec(url);
    const campaign = search.exec(url);
    const general = rest.exec(url);
    const integration = general && save ? adsRest(general[1] === 'simulation' ? '1234567890' : general[1]!,
        general[1] === 'simulation' ? undefined : String(token), fetcher, save, state).integration : url === offline ? keywordSeeds :
        campaign && typeof token === 'string' && save ? searchCampaigns(campaign[1]!, token, fetcher, save) :
        match && typeof token === 'string' ? keywordPlanner(match[1]!, token, fetcher) : null;
    if (!integration) throw Error('unknown_installation');
    const handler = integration.handler({
        // Only the local proposal can be saved here. Google mutation is a separate admin action.
        approve: general ? async ({tool}) => integration.manifest.tools.some(t=>t.name===tool && t.permission==='ads.propose' && t.effect==='write') : campaign ? async ({ tool }) => ['propose_search_campaign', 'propose_campaign_edit', 'propose_search_ad_edit'].includes(tool) : undefined,
        tenant, authenticate: async () => ({
            tenant, subject: id,
            permissions: integration.manifest.tools.filter(t => t.effect === 'read' || (general && t.permission === 'ads.propose') || (campaign && t.permission === 'campaigns.propose')).map(t => t.permission),
        }),
    });
    return handler(new Request('https://internal.invalid/mcp', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: crypto.randomUUID(), method, params }),
    }));
}
