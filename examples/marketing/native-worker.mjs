import {renderResolvedPageDocument,renderPage} from '@frontbase/edge-core';
import { publishedPaths, readDeployment } from '../project-engine/reader.mjs';
import {css,demo,script,logo,publicPage} from './site.mjs';
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const theme=css.replace(/(?<![.\w-])nav(?=[,{])/g,'.site-nav').replaceAll('footer','.site-foot')
  .replaceAll('header{','.site-head{').replaceAll('article','.article').replaceAll('.more p','.more .prose')
  .replaceAll('.intro>p:not(.eyebrow)','.intro>.prose').replaceAll('.article p','.article .prose')+`
.wrap.fb-layout{width:min(1200px,90%)!important}
.site-nav{display:flex;gap:26px;align-items:center;margin-inline:auto!important}
.nav{display:flex;align-items:center;justify-content:space-between;min-height:86px;gap:28px}.actions{display:flex;flex-wrap:wrap;gap:12px}
.site-foot{display:flex;flex-wrap:wrap;gap:22px;justify-content:space-between}
@media(max-width:990px){.nav{flex-wrap:wrap;gap:18px;padding-block:16px}.hero{row-gap:32px}}
@media(max-width:390px){.nav{gap:12px}.nav .btn{padding-inline:12px}.site-nav{gap:10px!important;font-size:13px!important}.actions .btn{padding-inline:11px!important;font-size:13px!important}}.nav,.actions,.site-foot,.site-nav,.brand{width:auto!important;flex-direction:row!important}
.site-nav a,.site-foot a,.actions a{flex:none}.brand{display:inline-flex;align-items:center}.brand:before{content:'';width:34px;height:34px;background:url('/frontbase-mark.svg') center/contain no-repeat}
.hero>.fb-embed{min-width:0}.fb-embed iframe{width:100%;border:0}.hero>.intro>.eyebrow{font-size:14px!important;color:#5041cd!important;font-weight:650!important}
h1.fb-heading{font-size:clamp(50px,5.65vw,82px);letter-spacing:-.066em;line-height:1.02;margin-block:24px;color:#5444ea!important}
h1.fb-heading:first-line{color:#151832}.prose,.note,.n{display:block}.prose{font-size:clamp(17px,1.45vw,20px)!important;line-height:1.58!important;color:#565b73!important}
.note{font-size:13px!important;color:#62677d!important}.n{color:#5d4dde!important;font:600 13px monospace!important}
.more .prose{font-size:16px!important}.wordmark{font-weight:700!important}.site-foot{margin-block-start:0!important}
.actions{margin-block:30px 20px!important;margin-inline:0!important}.article h1{font-size:54px}.sign-in{background:#171831}
@media(max-width:990px){.site-nav{order:3;flex-basis:100%;flex-wrap:wrap;gap:14px}.hero>.fb-embed{max-width:680px}}
@media(max-width:540px){.site-nav{font-size:14px}.hero>.fb-embed{height:397px!important}h1.fb-heading{font-size:clamp(37px,11vw,52px)}}
`;
function send(req,html,policy) {
  return new Response(req.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8',
    'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin',
    'Content-Security-Policy':policy}});
}
const deny=()=>new Response('Not found',{status:404});
export async function website(req,env,assets) {
  const url=new URL(req.url), identity=JSON.parse(env.FRONTBASE_SITE_IDENTITY);
  if(!['GET','HEAD'].includes(req.method)) return deny();
  if(url.hostname==='www.'+identity.host) return Response.redirect('https://'+identity.host+url.pathname+url.search,308);
  if(url.hostname!==identity.host && !url.hostname.endsWith('-'+identity.worker+'.frontbase.workers.dev'))return deny();
  // The static site publishes no UI event bindings. Never ask a privileged
  // service for defaults or reuse actions cached by a previous deployment.
  if(url.pathname==='/api/public/ui-events')return new Response(req.method==='HEAD'?null:'{"triggers":[]}',{
    headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  if(url.pathname==='/frontbase-mark.svg')return new Response(logo.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" '),{headers:{'Content-Type':'image/svg+xml'}});
  if(url.pathname==='/example-preview')return send(req,'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Interactive example</title><style>'+css+'body{background:transparent}.demo{margin:5px auto;max-width:620px}</style>'+demo+'<script>'+script+'</script></html>',
    "default-src 'none'; frame-ancestors 'self' https://app.frontbase.dev; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
  if(/^\/static\/react\/[a-zA-Z0-9_.-]+\.(?:js|css)$/.test(url.pathname)){
    url.pathname=url.pathname.slice('/static'.length);
    const asset=await assets(new Request(url,req));
    if(!asset.ok)return deny();
    const headers=new Headers(asset.headers);
    headers.set('Cache-Control','no-cache, must-revalidate');
    return new Response(asset.body,{status:asset.status,headers});
  }
  if(/^\/(?:static|assets|react)\//.test(url.pathname)) return assets(req);
  if(url.pathname==='/sitemap.xml'){
    const paths=await publishedPaths(env.DB,identity);
    const body='<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+
      paths.map(path=>'<url><loc>'+escape('https://'+identity.host+encodeURI(path))+'</loc></url>').join('')+'</urlset>';
    return new Response(req.method==='HEAD'?null:body,{headers:{'Content-Type':'application/xml; charset=utf-8','Cache-Control':'no-store'}});
  }
  let path;
  try {path=decodeURIComponent(url.pathname).replace(/\/+$/,'')||'/'}catch{return deny()}
  if(path!=='/'&&!['/pricing','/privacy','/terms'].includes(path)){
    const resource=publicPage(req);
    if(resource)return resource;
  }
  const page=await readDeployment(env.DB,identity,path);
  if(!page)return deny();
  const canonical='https://'+identity.host+path;
  if(!page.layout.content.some(n=>n.props?.className==='site-head')){
    const html=await renderResolvedPageDocument(page,req,{manifest:{version:page.hash},environment:'edge',hideBranding:async()=>true,document:{canonicalUrl:canonical}});
    return new Response(req.method==='HEAD'?null:html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
  }
  const body=await renderPage(page.layout,{page:{id:page.slug,title:page.title,slug:page.slug,url:path},user:null,records:[],url:{},visitor:{},local:{},system:{env:'edge'},app:{environment:'edge'},session:{},cookies:{}},undefined,undefined,undefined,undefined,undefined,true);
  const title=escape(page.title||page.name);
  return send(req,`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><meta name="description" content="${escape(page.description)}"><link rel="canonical" href="${escape(canonical)}"><meta property="og:title" content="${title}"><meta property="og:type" content="website"><meta property="og:image" content="https://frontbase.dev/frontbase-card.svg"><meta property="og:url" content="${escape(canonical)}"><style>${theme}</style></head><body>${body.replace(/<div ([^>]*class="fb-layout fb-container (?:site-head|site-nav|wrap site-main|wrap site-foot)"[^>]*)>/g,(_,attrs)=>'<div role="'+(attrs.includes('site-head')?'banner':attrs.includes('site-nav')?'navigation':attrs.includes('site-main')?'main':'contentinfo')+'" '+attrs+'>')}</body></html>`,
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; img-src 'self' data:; style-src 'unsafe-inline'; frame-src 'self' https://frontbase.dev");
}
export default {fetch: (req,env)=>website(req,env,asset=>env.ASSETS.fetch(asset))};
