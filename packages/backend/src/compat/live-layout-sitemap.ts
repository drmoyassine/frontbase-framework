import {publicationPathSchema} from '@frontbase/edge-core/directory/publication';
import {readTemplatePolicy,type TemplatePolicy} from '@frontbase/edge-core/template-policy';
import type {PageLayoutData} from '@frontbase/edge-core';
import type {LiveLayoutIndex,LoadLiveLayout} from './live-layout-publication.js';
import type {LivePageReader} from './live-layout-runtime.js';
import {inspectNamespacePath} from './route-namespace-audit.js';

type Entry = LiveLayoutIndex['staticPages'][number] | LiveLayoutIndex['templates'][number];
type Role = 'institution'|'program'|'article'|'page';
const collection = {institution:'institutions',program:'programs',article:'articles',page:'pages'} as const;
const xml=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]!));
const markdown=(value:string)=>value.replace(/\s+/g,' ').trim().replace(/[\\`*_{}\[\]()#+.!<>~|&]/g,'\\$&');

export async function liveLayoutSitemap(layout:LiveLayoutIndex,reader:LivePageReader,owner:string,request:Request,
    loadLayout:LoadLiveLayout|undefined,checkRenderedPolicy:(path:string)=>Promise<boolean>):Promise<Response|null>{
    const url=new URL(request.url),origin=layout.configuration.site.origin,source=layout.configuration.site.locale;
    const match=/^\/sitemap-(live|v2)-(static|institution|program|article|page)-(0|[1-9]\d*)\.xml$/.exec(url.pathname);
    const guideRequest=['/llms.txt','/llm.txt'].includes(url.pathname);
    if(!match && !guideRequest && !['/sitemap.xml','/robots.txt'].includes(url.pathname))return null;
    const guide=layout.configuration.discovery;
    if(guideRequest&&!guide?.guideEnabled)return null;
    const reply=(body:string,type:string,status=200)=>new Response(request.method==='HEAD'?null:body,{status,headers:{
        'Content-Type':type+'; charset=utf-8','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
    if(url.search)return reply('','text/plain',400);
    if(url.pathname==='/robots.txt'){
        const groups=new Map<string,string[]>([['*',[]]]);
        for(const rule of guide?.crawlerRules??[]){
            const rules=groups.get(rule.agent)??[];
            rules.push(rule.action+': '+rule.path);groups.set(rule.agent,rules);
        }
        const lines=[...groups].map(([agent,rules])=>['User-agent: '+agent,...(rules.length?rules:['Allow: /'])].join('\n'));
        return reply([...lines,'Sitemap: '+new URL('/sitemap.xml',origin).href].join('\n\n')+'\n','text/plain');
    }

    const staticPages = new Map<string,Entry>(layout.staticPages.map(page=>[page.originalPath,page]));
    const templates = new Map<Role,Entry>();
    for(const page of layout.templates){
        if(page.role==='directory')staticPages.set(layout.configuration.routes.directory,page);
        else if(page.role==='article-index')staticPages.set(layout.configuration.routes.blog,page);
        else if(page.role==='editorial')templates.set('page',page);
        else if(Object.hasOwn(collection,page.role))templates.set(page.role as Role,page);
    }
    const policies=new Map<string,Promise<TemplatePolicy>>();
    function policyFor(page:Entry){
        let policy=policies.get(page.pageId);
        if(!policy){
            policy=(async()=>{
                const authored='layout' in page?page.layout:await loadLayout?.(page).then(result=>result.layout);
                if(!authored)throw Error('missing_discovery_layout');
                return readTemplatePolicy((authored as PageLayoutData).root);
            })();
            policies.set(page.pageId,policy);
        }
        return policy;
    }
    const localized=(path:string,locale:string)=>locale===source?path:'/'+locale+path;
    const publicPath=(path:string)=>publicationPathSchema.safeParse(path).success && inspectNamespacePath(path)!=='reserved' &&
        !layout.redirects.some(rule=>rule.from===path) && !/^\/(?:llms?\.txt|sitemap-(?:live|v2)-[^/]+\.xml)\/?$/i.test(path);
    async function indexable(policy:TemplatePolicy,identity:string,locale:string,path:string){
        const indexing=(group:TemplatePolicy['defaults']|undefined)=>group?.locales?.[locale]?.indexing??group?.values.indexing;
        const override=indexing(policy.overrides[identity]);
        if(override)return override==='index';
        if(policy.rules.some(rule=>indexing(rule.settings)!==undefined))return checkRenderedPolicy(localized(path,locale));
        return indexing(policy.defaults)!=='noindex';
    }

    // New discovery endpoints yield to existing authored routes or redirects.
    if ((guideRequest || match?.[1] === 'v2') &&
        (staticPages.has(url.pathname) || layout.redirects.some(rule => rule.from === url.pathname) ||
            await reader.resolveRoute(url.pathname))) return null;
    if(guideRequest && guide){
        if(url.pathname==='/llm.txt')return new Response(null,{status:308,headers:{Location:'/llms.txt','Cache-Control':'no-store'}});
        const sections=new Map<string,string[]>(),seen=new Set<string>();
        for(const link of guide.links){
            const prefix=link.path.split('/')[1]??'',locale=layout.locales.includes(prefix)&&prefix!==source?prefix:source;
            const path=locale===source?link.path:link.path.slice(locale.length+1)||'/';
            if(!publicPath(path)||seen.has(link.path))continue;
            let page=staticPages.get(path),identity='';
            if(!page){
                const route=await reader.resolveRoute(path);
                if(!route)continue;
                const role=route.role==='editorial'?'page':route.role;
                page=templates.get(role);
                identity=collection[role]+':'+route.row.id;
            }
            if(!page||!await indexable(await policyFor(page),identity,locale,path))continue;
            const entries=sections.get(link.section)??[];
            const href=new URL(link.path,origin).href.replace(/[()]/g,char=>char==='('?'%28':'%29');
            entries.push('- ['+markdown(link.label)+']('+href+')');
            sections.set(link.section,entries);seen.add(link.path);
        }
        const parts=['# '+markdown(layout.configuration.site.name)];
        if(guide.description)parts.push('> '+markdown(guide.description));
        for(const [name,entries] of sections)parts.push('## '+markdown(name)+'\n\n'+entries.join('\n'));
        return reply(parts.join('\n\n')+'\n','text/plain');
    }
    const shardSize=Math.max(1,Math.min(128,Math.floor(1024/layout.locales.length**2)));
    async function recordShardSize(page:Entry){
        const policy=await policyFor(page);
        const conditional=policy.rules.some(rule=>rule.settings.values.indexing!==undefined||
            Object.values(rule.settings.locales??{}).some(value=>value.indexing!==undefined));
        return conditional?Math.max(1,Math.min(shardSize,Math.floor(4/layout.locales.length))):shardSize;
    }
    const head='<?xml version="1.0" encoding="UTF-8"?>';
    const ns='http://www.sitemaps.org/schemas/sitemap/0.9';
    if(!match){
        const groups:{role:Role|'static';total:number;size:number}[]=await Promise.all([...templates].map(async ([role,page])=>{
            const [counts,size]=await Promise.all([reader.queries['directory.'+role+'.count']!.execute({sitemap:true},{tenant:owner}),recordShardSize(page)]);
            return {role,total:Number(counts[0]?.total),size};
        }));
        groups.unshift({role:'static',total:staticPages.size,size:shardSize});
        if(groups.some(g=>!Number.isSafeInteger(g.total)||g.total<0)||groups.reduce((n,g)=>n+Math.ceil(g.total/g.size),0)>50000)
            throw Error('live_sitemap_capacity');
        const links=groups.flatMap(({role,total,size})=>Array.from({length:Math.ceil(total/size)},(_,i)=>
            '<sitemap><loc>'+xml(new URL('/sitemap-v2-'+role+'-'+i+'.xml',origin).href)+'</loc></sitemap>'));
        return reply(head+'<sitemapindex xmlns="'+ns+'">'+links.join('')+'</sitemapindex>','application/xml');
    }
    const legacy=match[1]==='live',role=match[2]!,pageNumber=Number(match[3]);
    const template=templates.get(role as Role);
    const limit=legacy?layout.configuration.browsing.pageSize:template?await recordShardSize(template):shardSize;
    const offset=pageNumber*limit;
    if(!Number.isSafeInteger(offset)||offset>(legacy?19999:6399999)||role==='static'&&legacy&&pageNumber!==0||
       role!=='static'&&!templates.has(role as Role))return reply('','application/xml',404);
    const rows:{path:string;page:Entry;identity:string}[]=[];
    if(role==='static'){
        const entries=[...staticPages];
        for(const [path,page] of legacy?entries:entries.slice(offset,offset+limit))rows.push({path,page,identity:''});
    }else{
        if(offset>0){
            const counts=await reader.queries['directory.'+role+'.count']!.execute(legacy?{}:{sitemap:true},{tenant:owner});
            const total=Number(counts[0]?.total);
            if(!Number.isSafeInteger(total)||total<0)throw Error('invalid_sitemap_count');
            if(offset>=total)return reply('','application/xml',404);
        }
        const data=await reader.queries['directory.'+role+'.routes']!.execute({offset,limit,...(!legacy&&{sitemap:true})},{tenant:owner});
        for(const row of data.slice(0,limit))if(typeof row.originalPath==='string'&&!staticPages.has(row.originalPath))
            rows.push({path:row.originalPath,page:templates.get(role as Role)!,identity:collection[role as Role]+':'+row.id});
    }
    if(!rows.length&&pageNumber>0)return reply('','application/xml',404);
    const entries:string[]=[],seen=new Set<string>();
    for(const row of rows){
        if(seen.has(row.path)||!publicPath(row.path))continue;
        seen.add(row.path);
        const policy=await policyFor(row.page),links:{locale:string;url:string}[]=[];
        for(const locale of layout.locales)if(await indexable(policy,row.identity,locale,row.path))
            links.push({locale,url:xml(new URL(localized(row.path,locale),origin).href)});
        const alternates=!legacy&&links.length>1?links.map(link=>'<xhtml:link rel="alternate" hreflang="'+xml(link.locale)+'" href="'+link.url+'"/>').join(''):'';
        for(const link of links)entries.push('<url><loc>'+link.url+'</loc>'+alternates+'</url>');
    }
    return reply(head+'<urlset xmlns="'+ns+'" xmlns:xhtml="http://www.w3.org/1999/xhtml">'+entries.join('')+'</urlset>','application/xml');
}
