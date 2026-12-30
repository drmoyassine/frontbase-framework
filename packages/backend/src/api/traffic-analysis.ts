// Derived exclusively from pre-segmented aggregates. There is no identity join.
type Counts=Record<string,[string,number][]>;
export function analyze(c:Counts,volume:number,errors:number){
    const count=(key:string,name:string)=>c[key]?.find(row=>row[0]===name)?.[1]??0;
    const findings:{code:string;title:string;evidence:string;action:string}[]=[];
    const push=(code:string,title:string,evidence:string,action:string)=>findings.push({code,title,evidence,action});
    if(errors)push('availability','Investigate application errors',errors+' HTTP 5xx responses','Compare failing templates with dependency timeouts and edge outcomes before changing traffic policy.');
    const missing=count('status','404');
    if(missing)push('missing','Review broken destinations',missing+' HTTP 404 responses','Check referring pages, published assets and sitemap destinations. Redirect only verified replacements.');
    const slow=(c.slow??[]).filter(([k])=>k!=='Missing'&&k!=='Other')[0];
    if(slow)push('latency','Profile '+slow[0],slow[1]+' renders took at least a second','Compare record and translation timings by language. Keep live forms and signed responses out of shared caches.');
    const crawled=(c.crawlerPages??[])[0];
    if(crawled)push('discovery','Check search and AI discovery',crawled[0]+' · '+crawled[1]+' requests','Check the visible answer, structured facts, canonical, language alternates and internal links. Compare search impressions separately from crawling.');
    const internal=count('channel','Internal');
    if(internal&&volume&&internal/volume>=.25)push('referrer','Separate internal navigation',internal+' of '+volume+' same-site referrals','Compare user-agent claims with the Exclude bots filter. A same-site referrer does not identify your team.');
    return findings;
}
