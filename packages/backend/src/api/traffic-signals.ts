// Reporting only. The enforcement and consent classifier in visitor-traffic
// deliberately retains its original matching and precedence.
export type Purpose='training'|'search'|'retrieval'|'mixed';
export type Signal=
    | {segment:'bots';claim:string;purpose:Purpose}
    | {segment:'automation'|'diagnostics'|'human'|'unclassified'};

// Published primary purposes, not proof of the operator or downstream use.
// https://developers.openai.com/api/docs/bots
// https://support.claude.com/en/articles/8896518
// https://docs.perplexity.ai/docs/resources/perplexity-crawlers
// https://developers.google.com/search/docs/crawling-indexing/googlebot
// https://www.bing.com/webmasters/help/how-to-report-an-issue-with-bingbot-25c19802
const registry=new Map<string,{claim:string;purpose:Purpose}>();
function register(purpose:Purpose,...names:string[]){
    for(const claim of names)registry.set(claim.toLowerCase(),{claim,purpose});
}
register('training','GPTBot','ClaudeBot');
register('search','OAI-SearchBot','Claude-SearchBot','PerplexityBot','Googlebot','Bingbot');
register('retrieval','ChatGPT-User','Claude-User','Perplexity-User');
register('mixed','ShapBot','Applebot','Amazonbot','DuckDuckBot','YandexBot','Baiduspider',
    'PetalBot','Bytespider','CCBot','AhrefsBot','SemrushBot','MJ12bot','DotBot','facebookexternalhit',
    'meta-externalagent','meta-externalfetcher','Twitterbot','LinkedInBot','Slackbot','Discordbot');

const diagnostic=/^(?:Chrome-Lighthouse|Lighthouse|PageSpeedInsights|Google-InspectionTool|Pingdom(?:\.com)?|UptimeRobot|StatusCake|HealthCheck|ELB-HealthChecker|kube-probe|GTmetrix|WebPageTest)$/i;
const automated=/^(?:curl|Wget|python-requests|python-httpx|aiohttp|Go-http-client|libwww-perl|node-fetch|undici|axios|HeadlessChrome|PhantomJS|Playwright|Puppeteer|Selenium|PostmanRuntime|Scrapy)$/i;
const browser=/^(?:Chrome|CriOS|Firefox|FxiOS|Edg|Safari)$/i;

export function classifyRequest(agent:string,headers?:Headers):Signal{
    // Only product tokens. Ignore versions, substrings of other names and URLs
    // such as +https://openai.com/bot in an actual ChatGPT-User string.
    let claim:string|undefined,purpose:Purpose='mixed';
    let audit=false,automation=false,interactive=false;
    for(const part of agent.split(/[\s();,]+/)){
        if(!part)continue;
        const slash=part.indexOf('/');
        const token=slash<0?part:part.slice(0,slash);
        const known=registry.get(token.toLowerCase());
        if(diagnostic.test(token))audit=true;
        else if(automated.test(token))automation=true;
        else if(browser.test(token)&&slash>0&&/^\d/.test(part[slash+1]??''))interactive=true;
        else if(known||/(?:bot|crawler|spider|slurp)(?:-[a-z]+)?$/i.test(token)){
            const name=known?.claim??'Other crawler';
            if(claim&&claim!==name)return {segment:'bots',claim:'Multiple claims',purpose:'mixed'};
            claim=name;
            purpose=known?.purpose??'mixed';
        }
    }
    if(claim)return {segment:'bots',claim,purpose};
    if(audit)return {segment:'diagnostics'};
    if(automation)return {segment:'automation'};
    if(interactive&&headers?.get('sec-fetch-mode')==='navigate'&&headers.get('sec-fetch-dest')==='document'
        &&headers.get('sec-fetch-user')==='?1')return {segment:'human'};
    return {segment:'unclassified'};
}
