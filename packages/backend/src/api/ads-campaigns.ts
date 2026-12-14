import { defineTool } from '@frontbase/agent/mcp-sdk';
import { z } from 'zod/v4';

export type Row = Record<string, unknown>;
export type Call = { method:string; parameters:Record<string,string>; body:Row };
export const google = (method:string,body:Row={},parameters:Record<string,string>={}):Call =>
    ({method:'googleads.customers.'+method,body,parameters});
const id = z.string().regex(/^[1-9]\d{0,18}$/);
const money = z.string().regex(/^[1-9]\d{0,14}$/);
const text = (length:number) => z.string().trim().min(1).max(length);
const name = text(100);
const base = { name, dailyBudgetMicros:money, locationId:id, languageId:id,
    euPoliticalAdvertising:z.literal('DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING') };
const creative = { businessName:text(25), finalUrl:z.url({protocol:/^https$/}).max(2048),
    headline:text(30), description:text(90) };
const images = { landscapeImageId:id, squareImageId:id, logoId:id };
const channel = z.enum(['PERFORMANCE_MAX','SHOPPING','DISPLAY','DEMAND_GEN','SEARCH']);
const period = z.enum(['LAST_7_DAYS','LAST_14_DAYS','LAST_30_DAYS']).default('LAST_30_DAYS');
const write = { permission:'ads.propose',effect:'write' } as const;
const read = { permission:'ads.read',effect:'read' } as const;
export type Guard = { campaignId:string; channel:string; expectedBudgetMicros:string };
type Stage = (args:Call,guard?:Guard)=>Promise<Row>;
type Execute = (args:Call)=>Promise<Row>;

export function campaignTools(customer:string, stage:Stage, execute:Execute) {
    const root='customers/'+customer, campaign=root+'/campaigns/-2', adGroup=root+'/adGroups/-3';
    const budget=(amountMicros:string)=>({campaignBudgetOperation:{create:{resourceName:root+'/campaignBudgets/-1',
        amountMicros,explicitlyShared:false,deliveryMethod:'STANDARD'}}});
    const asset=(value:string)=>root+'/assets/'+value;
    const image=(value:string)=>[{asset:asset(value)}];
    const mutate=(mutateOperations:Row[])=>google('googleAds.mutate',{mutateOperations,partialFailure:false});
    function create(input:z.output<z.ZodObject<typeof base>>,type:string,settings:Row,extra:Row[]){
        return stage(mutate([budget(input.dailyBudgetMicros),{campaignOperation:{create:{
            resourceName:campaign,name:input.name,status:'PAUSED',advertisingChannelType:type,
            containsEuPoliticalAdvertising:input.euPoliticalAdvertising,campaignBudget:root+'/campaignBudgets/-1',...settings}}},
            {campaignCriterionOperation:{create:{campaign,location:{geoTargetConstant:'geoTargetConstants/'+input.locationId}}}},
            ...(type==='SHOPPING'?[]:[{campaignCriterionOperation:{create:{campaign,language:{languageConstant:'languageConstants/'+input.languageId}}}}]),
            ...extra]));
    }
    const group=(input:{name:string},settings:Row,ad:Row)=>[
        {adGroupOperation:{create:{resourceName:adGroup,campaign,name:input.name,status:'PAUSED',...settings}}},
        {adGroupAdOperation:{create:{adGroup,status:'PAUSED',ad}}}];
    const report=(type:string,days:string,cid?:string)=>execute(google('googleAds.search',{query:
        'SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros, customer.currency_code, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM campaign WHERE campaign.advertising_channel_type = \''+type+
        '\' AND campaign.status != \'REMOVED\' AND segments.date DURING '+days+(cid?' AND campaign.id = '+cid:'')+' ORDER BY metrics.cost_micros DESC LIMIT 10'}));
    return [
        defineTool({...write,name:'propose_performance_max',
            description:'Prepare a paused Performance Max campaign and asset group using existing customer asset IDs, including brand assets. Supply at least 3 headline and 2 description text assets.',
            fields:{...base,...images,finalUrl:creative.finalUrl,businessNameId:id,headlineIds:z.array(id).min(3).max(15),
                longHeadlineId:id,descriptionIds:z.array(id).min(2).max(5),videoId:id.optional()},
            run(i){
                const assetGroup=root+'/assetGroups/-3';
                const link=(fieldType:string,value:string)=>({assetGroupAssetOperation:{create:{assetGroup,asset:asset(value),fieldType}}});
                const brand=(fieldType:string,value:string)=>({campaignAssetOperation:{create:{campaign,asset:asset(value),fieldType}}});
                if(new Set(i.headlineIds).size!==i.headlineIds.length || new Set(i.descriptionIds).size!==i.descriptionIds.length) throw Error('duplicate_asset');
                return create(i,'PERFORMANCE_MAX',{maximizeConversions:{},brandGuidelinesEnabled:true},[
                    brand('BUSINESS_NAME',i.businessNameId),brand('LOGO',i.logoId),
                    {assetGroupOperation:{create:{resourceName:assetGroup,campaign,name:i.name,status:'PAUSED',finalUrls:[i.finalUrl]}}},
                    ...i.headlineIds.map(x=>link('HEADLINE',x)),link('LONG_HEADLINE',i.longHeadlineId),
                    ...i.descriptionIds.map(x=>link('DESCRIPTION',x)),link('MARKETING_IMAGE',i.landscapeImageId),
                    link('SQUARE_MARKETING_IMAGE',i.squareImageId),...(i.videoId?[link('YOUTUBE_VIDEO',i.videoId)]:[])]);
            }}),
        defineTool({...write,name:'propose_display_campaign',description:'Prepare a paused Display campaign, group and responsive display ad with existing image assets.',
            fields:{...base,...creative,...images,longHeadline:text(90),cpcBidMicros:money},
            run:i=>create(i,'DISPLAY',{manualCpc:{}},group(i,{type:'DISPLAY_STANDARD',cpcBidMicros:i.cpcBidMicros},{
                finalUrls:[i.finalUrl],responsiveDisplayAd:{businessName:i.businessName,headlines:[{text:i.headline}],
                    longHeadline:{text:i.longHeadline},descriptions:[{text:i.description}],marketingImages:image(i.landscapeImageId),
                    squareMarketingImages:image(i.squareImageId),squareLogoImages:image(i.logoId)}}))}),
        defineTool({...write,name:'propose_shopping_campaign',description:'Prepare paused Standard Shopping using a linked Merchant Center account, feed label and all-products bid. Location targeting only.',
            fields:{name,dailyBudgetMicros:money,locationId:id,euPoliticalAdvertising:base.euPoliticalAdvertising,
                merchantId:id,feedLabel:z.string().regex(/^[A-Z0-9_-]{1,20}$/),cpcBidMicros:money},
            run:i=>create({...i,languageId:''},'SHOPPING',{manualCpc:{},shoppingSetting:{merchantId:i.merchantId,feedLabel:i.feedLabel,campaignPriority:0}},[
                ...group(i,{type:'SHOPPING_PRODUCT_ADS',cpcBidMicros:i.cpcBidMicros},{shoppingProductAd:{}}),
                {adGroupCriterionOperation:{create:{adGroup,status:'ENABLED',listingGroup:{type:'UNIT'},cpcBidMicros:i.cpcBidMicros}}}])}),
        defineTool({...write,name:'propose_demand_gen',description:'Prepare a paused Demand Gen campaign and multi-asset image ad with existing assets.',
            fields:{...base,...creative,...images},run:i=>create(i,'DEMAND_GEN',{maximizeConversions:{}},group(i,{},{
                finalUrls:[i.finalUrl],demandGenMultiAssetAd:{businessName:i.businessName,headlines:[{text:i.headline}],
                    descriptions:[{text:i.description}],marketingImages:image(i.landscapeImageId),squareMarketingImages:image(i.squareImageId),
                    logoImages:image(i.logoId)}}))}),
        defineTool({...write,name:'propose_demand_gen_video',description:'Prepare a paused Demand Gen video ad using a YouTube video asset ID and logo asset ID. Standard Video campaigns are read only.',
            fields:{...base,...creative,logoId:id,videoAssetId:id,longHeadline:text(90)},
            run:i=>create(i,'DEMAND_GEN',{maximizeConversions:{}},group(i,{},{
                finalUrls:[i.finalUrl],demandGenVideoResponsiveAd:{businessName:{text:i.businessName},headlines:[{text:i.headline}],
                    descriptions:[{text:i.description}],longHeadlines:[{text:i.longHeadline}],videos:image(i.videoAssetId),logoImages:image(i.logoId)}}))}),
        defineTool({...read,name:'video_campaign_report',description:'Read standard Video campaign spend, impressions, clicks and conversions.',
            fields:{period,campaignId:id.optional()},run:i=>report('VIDEO',i.period,i.campaignId)}),
        defineTool({...read,name:'campaign_performance',description:'Report up to ten campaigns by cost for a channel. Compare conversion value, cost micros and daily budget before proposing changes.',
            fields:{channel,period,campaignId:id.optional()},run:i=>report(i.channel,i.period,i.campaignId)}),
        defineTool({...write,name:'propose_budget_optimization',description:'Propose a dedicated replacement budget for one paused campaign. Supply the observed daily budget. Approval rechecks the channel, status and old budget.',
            fields:{channel,campaignId:id,expectedBudgetMicros:money,dailyBudgetMicros:money},
            run({dailyBudgetMicros,...guard}){
                if(dailyBudgetMicros===guard.expectedBudgetMicros) throw Error('unchanged');
                return stage(mutate([budget(dailyBudgetMicros),{campaignOperation:{update:{
                    resourceName:root+'/campaigns/'+guard.campaignId,campaignBudget:root+'/campaignBudgets/-1'},updateMask:'campaignBudget'}}]),guard);
            }}),
        defineTool({...read,name:'video_upload_status',description:'Check a YouTube upload by numeric upload ID. Use its video ID after processing.',
            fields:{uploadId:id},run:i=>execute(google('googleAds.search',{query:'SELECT you_tube_video_upload.video_upload_id, you_tube_video_upload.video_id, you_tube_video_upload.state FROM you_tube_video_upload WHERE you_tube_video_upload.video_upload_id = '+i.uploadId}))}),
        defineTool({...write,name:'propose_youtube_asset',description:'Link an existing YouTube video by its eleven-character YouTube ID as a customer video asset.',
            fields:{name,youtubeVideoId:z.string().regex(/^[\w-]{11}$/)},run:i=>stage(google('assets.mutate',{operations:[{create:{
                name:i.name,youtubeVideoAsset:{youtubeVideoId:i.youtubeVideoId}}}]}))}),
    ];
}
