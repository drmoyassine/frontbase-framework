import type {PreparedPolicy} from './published-request-plan.js';
import type {TemplatePatch,TemplatePolicy} from '@frontbase/edge-core/template-policy';
import {documentStructuredData} from './document-structured-data.js';

export function publicImage(value:unknown,canonical:string):string|undefined {
    if (typeof value !== 'string' || !/^(https?:\/\/|\/(?!\/))/i.test(value) || /[\\\x00-\x20]/.test(value)) return;
    const url = URL.parse(value, canonical);
    if (url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) return url.href;
}

/** Undefined means the other locale would require a full localized rule evaluation.
 * The sitemap can do that. A page request must not guess or recursively render siblings. */
export function staticIndexability(policy:TemplatePolicy,identity:string,locale:string,plan?:PreparedPolicy['indexing']):boolean|undefined {
    const indexing=(group:TemplatePolicy['defaults']|undefined)=>group?.locales?.[locale]?.indexing??group?.values.indexing;
    const override=indexing(policy.overrides[identity]);
    if(override)return override==='index';
    if(plan && Object.hasOwn(plan.defaults,locale))return plan.defaults[locale]??undefined;
    if(policy.rules.some(rule=>indexing(rule.settings)!==undefined))return undefined;
    return indexing(policy.defaults)!=='noindex';
}

export function liveAlternates(policy:TemplatePolicy,identity:string,locales:readonly string[],source:string,path:string,origin:string,plan?:PreparedPolicy['indexing']) {
    if(locales.length<2)return;
    const links=locales.filter(code=>staticIndexability(policy,identity,code,plan)===true)
        .map(language=>({language,href:new URL(language===source?path:'/'+language+path,origin).href}));
    return links.length>1?links:undefined;
}

function defaultEntity(collection:unknown):TemplatePatch['entityType'] {
    switch(collection){
        case 'articles': return 'Article';
        case 'institutions': return 'CollegeOrUniversity';
        case 'programs': return 'EducationalOccupationalProgram';
        default: return 'WebPage';
    }
}

/** All inputs are from the rendered page's authorized projection. */
export function resolveLiveDocumentSeo(values:TemplatePatch,record:Record<string,unknown>,
    fallback:{title:string;description?:string},canonical:string,locale:string,siteImage?:string,collection?:unknown,siteName?:string) {
    const title=values.title||String(record.title??fallback.title);
    // Only semantic, approved text belongs in metadata. Never serialize body documents or raw columns.
    const summary=[record.summary,record.tagline,record.excerpt,fallback.description].find((v):v is string=>typeof v==='string'&&!!v.trim());
    const description=values.description?.trim()||summary?.trim()||
        (siteName && siteName!==title ? title+' · '+siteName : title);
    const override=publicImage(values.image,canonical);
    const cover=publicImage(record.cover,canonical);
    const image=override??cover??publicImage(siteImage,canonical);
    return {title,description,canonical,locale,structuredData:documentStructuredData(values.entityType ? values : {...values,entityType:defaultEntity(collection)},{title,description,canonical,locale,image}),socialTitle:values.socialTitle||title,
        socialDescription:values.socialDescription||description,image:image??'',
        imageAlt:!override&&cover&&typeof record.coverAlt==='string'?record.coverAlt:undefined};
}
