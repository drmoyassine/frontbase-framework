export const starter=[
  ['Heading','Build visually. Own the code.'],
  ['Text','Design a web app in Frontbase, connect your data and publish it to the edge. Start in the browser or run the open-source framework on your own infrastructure.'],
  ['Heading','Build in one canvas'],
  ['Text','Arrange components, connect records and preview your work in the visual Builder. Draft changes stay private until you publish.'],
  ['Heading','Put your data to work'],
  ['Text','Turn a collection into a directory or detail page. Choose the fields your visitors can see and keep the rest in your workspace.'],
  ['Heading','Choose where it runs'],
  ['Text','Try Cloud for a public page, or take the Apache 2.0 framework to Docker. Keep your source and decide when to upgrade.'],
];
const repo='https://github.com/drmoyassine/frontbase-framework';
const links={'/docs':repo+'/blob/main/docs/README.md','/roadmap':'https://app.frontbase.dev/admin/product-updates','/changelog':'https://app.frontbase.dev/admin/product-updates?view=changes','/support':'https://app.frontbase.dev/admin/product-updates?view=help','/self-host':repo+'/blob/main/docs/guides/getting-started.md','/source':repo};
export const info={
  '/pricing':['Pricing','Self-host for free','The Apache 2.0 framework has no license fee. Your hosting and provider costs depend on the services you choose.','Frontbase Cloud preview','Start on Free. The Cloud catalog lists Basic at $1.99 per month and Pro at $29 per month. Paid checkout is still being verified. Review current limits in your workspace before upgrading.'],
  '/privacy':['Privacy overview','This website','The sample project runs in this tab. Its edits stay in memory and disappear on reload. The hosting network receives ordinary HTTP request information.','Using Cloud','Registration sends your account details and workspace name to Frontbase Cloud. Supabase handles Cloud authentication. Published content is public. Keep personal information and secrets out of public pages.','Preview status','This overview covers the preview. Contact the maintainers before uploading sensitive information. Never post account details in a public issue.'],
  '/terms':['Preview terms','Open-source framework','The framework is available under the Apache License 2.0. Dependencies and optional models may have their own licenses. See the source repository for details.','Hosted preview','Cloud is under evaluation. Use sample data and retain your own copies. Features and availability can change. This preview does not include a production service-level commitment.'],
};
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export const logo='<svg viewBox="0 0 40 40" width="34" height="34" fill="none" aria-hidden="true"><path d="m2 26 18 10 18-10v5L20 41 2 31z" fill="#222062"/><path d="m2 16 18 10 18-10v6L20 32 2 22z" fill="#574def"/><path d="m2 11 18-10 18 10-18 10z" fill="#7062ff"/></svg>';
const vista=`<svg viewBox="0 0 566 310" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#a7cfde"/><stop offset=".7" stop-color="#f6e7c3"/></linearGradient><linearGradient id="lake" x2="0" y2="1"><stop stop-color="#83c1bc"/><stop offset="1" stop-color="#316f7a"/></linearGradient><path id="fir" d="M0 0l-6 18 4-1-7 13 5-2-9 18 10-2v8h6v-8l11 2-9-18 6 2-8-13 4 1Z"/></defs>
<rect width="566" height="310" fill="url(#sky)"/><circle cx="354" cy="82" r="46" fill="#ffefb6"/>
<path d="M0 69L78 130 115 98 184 143 259 72 304 125 324 113 362 156 415 89 446 105 533 50 566 74V215H0Z" fill="#7e9da2"/>
<path d="M101 110l14-12 32 21-26-7-5 6zm116 2 42-40 45 53-29-19-12 5-4-12-21 16 2-10zM387 124l28-35 31 16 87-55-27 32-19 2-44 32-29-15z" fill="#fff2d4"/>
<path d="M0 76l74 29 45 47 93 19 68 20 64-28 103-35 70-42 49-7v133H0Z" fill="#396877"/>
<path d="M0 117l66 21 46 31 136 27h83l98-39 84-17 53-29v107H0Z" fill="#225259"/>
<path d="M0 197h566v113H0Z" fill="url(#lake)"/><path fill="#ffeda6" d="M235 200h170l-53 3 31 2-70 2 18-3zm86 12h67l-60 2zm-42 7h68l-10 2zm42 9h22l-8 1zm50 10h49l-33 2z"/>
<path d="M0 177l100 27 68 20-114 12 170 36 92 38H0zm566-20-72 30-70 26 83-5-39 18 98-5Z" fill="#133f44"/>
<g fill="#12383b">${[0,21,38,61,77,98,115,126,453,476,491,512,530,554,565].map((x,i)=>'<use href="#fir" transform="translate('+x+' '+(207-((i*17)%45+Math.abs(115-(x>400?566-x:x))*.6))+') scale('+(((i*17)%45+Math.abs(115-(x>400?566-x:x))*.6)/42)+')"/>').join('')}</g>
<g fill="#072e32"><path d="M0 218l120 50 85 11 53 31H0zm566 10-48 19-42 37-91 26h181Z"/><use href="#fir" transform="translate(16 84) scale(4)"/><use href="#fir" transform="translate(68 156) scale(2.7)"/><use href="#fir" transform="translate(541 120) scale(3.6)"/><use href="#fir" transform="translate(490 187) scale(2.3)"/></g>
<path d="m267 247 45-1-9 5h-27z" fill="#ffb05a"/><path d="m292 245-1-13m-5 1 10 13" stroke="#132e38" stroke-width="3"/><circle cx="291" cy="232" r="3" fill="#132e38"/></svg>`;
export const css=`*{box-sizing:border-box}html{color:#151832;background:#fdfdfb;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}body,h1,h2,p{margin:0}a{color:inherit;text-decoration:none}button,input{font:inherit;color:inherit}button{cursor:pointer}a:hover{text-decoration:underline;text-underline-offset:4px}a:focus-visible,button:focus-visible,input:focus-visible{outline:3px solid #6551ee;outline-offset:4px}.wrap{inline-size:min(1200px,90%);margin-inline:auto}.nav,.brand,nav,.actions,footer,.toolbar,.tools{display:flex;align-items:center}.nav,footer,.toolbar{justify-content:space-between}.nav{min-height:86px;gap:32px}.brand{font-size:25px;font-weight:750;letter-spacing:-1.45px;gap:9px}nav,footer{gap:26px;font-size:15px;font-weight:500}header{border-bottom:1px solid #eae9f0}.btn{background:#171831;color:white;font-weight:600;padding:14px 20px;border-radius:10px;white-space:nowrap;font-size:15px;display:inline-flex;gap:12px;align-items:center;justify-content:center;border:1px solid transparent}.nav .btn{padding:10px 16px}.primary{background:#5444ea;box-shadow:0 3px 4px #372ccb20}.btn:hover{text-decoration:none;background:#3928c3}.secondary{background:white;color:#191d37;border-color:#d6d6e1}.secondary:hover{background:#efeffc}.hero{display:grid;grid-template-columns:0.94fr 1.16fr;align-items:center;gap:5%;padding-block:clamp(72px,8vw,130px)}.intro{min-inline-size:0}.eyebrow{color:#5041cd;font-size:14px;font-weight:650;display:flex;align-items:center;gap:9px}.eyebrow:before{content:"";width:9px;height:9px;border-radius:50%;background:#6054ec;box-shadow:0 0 0 4px #edebff;margin-inline-start:4px}h1{font-size:clamp(50px,5.65vw,82px);line-height:1.02;letter-spacing:-.066em;margin-block:24px;overflow-wrap:anywhere;text-wrap:balance;font-weight:710}h1 span{color:#5444ea}.intro>p:not(.eyebrow),article p,.more p{font-size:clamp(17px,1.45vw,20px);line-height:1.58;color:#565b73;max-width:50ch}.actions{gap:12px;flex-wrap:wrap;margin-block:30px 20px}.note{font-size:13px;color:#62677d}.demo{border-radius:26px;padding:6%;background:radial-gradient(ellipse at 30% 10%,#edeaff 0%,transparent 55%),repeating-linear-gradient(145deg,#ffffff18 0 1px,transparent 1px 18px),linear-gradient(145deg,#cec8ff,#aea4fb 63%,#e0d8ff);min-inline-size:0}.window{background:white;border:1px solid #ffffff9a;border-radius:14px;box-shadow:0 18px 35px #38275f30,0 3px 6px #23166813;overflow:hidden}.toolbar{padding:14px 18px;border-block-end:1px solid #ecebf0;gap:8px;font-weight:640;font-size:13px}.toolbar button,.tools button{border:none;border-radius:6px;padding:8px 12px;background:#5245d9;color:white;font-weight:600;font-size:13px}.toolbar b{color:#6551ee;font-size:17px}.canvas{padding:5%;background:#fff}.vista{aspect-ratio:566/268;overflow:hidden;border-radius:8px;background:#b6d8e2}.vista svg{display:block;width:100%;height:100%}.sample{font:600 clamp(24px,2.3vw,35px)/1.15 Georgia;color:#143f40;letter-spacing:-.04em;margin-block:16px 6px;overflow-wrap:anywhere}.sub{font-size:13px;color:#426363}.tools{padding:14px 5%;background:#fafaff;gap:10px;border-top:1px solid #e6e7ed;font-size:13px}.tools input{min-inline-size:0;flex:1;padding:8px;border:1px solid #c9c6f7;border-radius:5px;background:white}.tools button{color:#453bb7;background:#ecebff}.more{display:grid;gap:5%;grid-template-columns:repeat(3,1fr);padding-block:54px 80px;border-top:1px solid #dedee7}.more h2{margin-block:15px 12px;font-size:24px;letter-spacing:-1px}.more p{font-size:16px}.more section{overflow-wrap:anywhere}.n{font:600 13px monospace;color:#5d4dde}.more section:first-child{min-width:0}footer{flex-wrap:wrap;border-top:1px solid #dedee7;padding-block:36px;font-size:14px}article{padding-block:70px;max-width:720px;margin:auto}article h1{font-size:54px}article h2{margin-block:28px 10px}article p{max-width:none}nav a[aria-current]{text-decoration:underline;text-underline-offset:6px}
@media(max-width:990px){.hero{grid-template-columns:1fr;gap:44px;padding-block:60px}.intro{max-width:635px}.demo{max-width:680px}.more{grid-template-columns:1fr;gap:32px}.nav{flex-wrap:wrap;padding-block:18px;gap:20px}nav{order:3;flex-basis:100%;flex-wrap:wrap;gap:12px 22px}.more p{max-width:66ch}}
@media(max-width:540px){.brand{font-size:22px}.nav .btn{font-size:14px}.nav{gap:16px}nav{font-size:14px;gap:14px}.actions .btn{font-size:14px;padding:14px}.hero{padding-block:44px}.demo{padding:4%;border-radius:18px}.toolbar{padding:12px}.tools label{display:none}.tools{gap:6px}.tools input{font-size:16px}footer{gap:18px}article h1,h1{font-size:clamp(37px,11vw,52px)}.intro>p:not(.eyebrow){font-size:17px}}`;

export const demo=`<section class="demo" aria-label="Interactive example"><div class="window">
<div class="toolbar"><strong><b>◩</b> &nbsp; Trail guide</strong><button id="mode" type="button" aria-pressed="false">Preview ↗</button></div>
<div class="canvas"><div class="vista">${vista}</div><p class="sample" id="sample">A weekend at Cedar Lake</p><p class="sub">Pine Ridge &nbsp; · &nbsp; 8 km loop &nbsp; · &nbsp; Lakeside trail</p></div>
<div id="controls" class="tools"><label for="edit">Heading</label><input id="edit" aria-label="Edit example heading" value="A weekend at Cedar Lake" maxlength="70"><button type="button" id="reset">Reset</button></div>
</div></section>`;
export const script=`const edit=document.querySelector('#edit'),mode=document.querySelector('#mode');
edit.oninput=()=>document.querySelector('#sample').textContent=edit.value||'Untitled';
document.querySelector('#reset').onclick=()=>{edit.value=edit.defaultValue;edit.oninput()};
mode.onclick=()=>{const view=mode.getAttribute('aria-pressed')!=='true';mode.setAttribute('aria-pressed',String(view));mode.textContent=view?'Edit example':'Preview ↗';document.querySelector('#controls').style.display=view?'none':'flex'}`;
export function render(copy=starter,path='/'){
  const detail=info[path];
  const title=(detail?detail[0]+' · Frontbase':'Frontbase — Visual app builder and open-source framework');
  let sections='',n=0;
  for(const [type,raw] of copy.slice(2)){
    if(type==='Heading'||!n) sections+=(n?'</section>':'')+'<section><span class="n">0'+(++n)+'</span>';
    sections+=type==='Heading'?'<h2>'+escape(raw)+'</h2>':'<p>'+escape(raw)+'</p>';
  }
  const hero=copy[0][1]===starter[0][1]?'Build visually.<br><span>Own the code.</span>':escape(copy[0][1]);
  const contents=detail?'<article><h1>'+detail[0]+'</h1>'+detail.slice(1).map((s,i)=>i%2?'<p>'+s+'</p>':'<h2>'+s+'</h2>').join('')+'<a class="btn actions" href="/">Back to Frontbase</a></article>':
    `<div class="hero"><div class="intro"><p class="eyebrow">Open source · Developer preview</p><h1>${hero}</h1>
    <p>${escape(copy[1][1])}</p><div class="actions"><a class="btn primary" href="https://frontbase.app/signup">Try Frontbase Cloud <span>→</span></a><a class="btn secondary" href="/self-host">Self-host</a></div>
    <div class="note">Cloud preview &nbsp; · &nbsp; Apache 2.0 framework</div></div>${demo}</div>
    ${n?'<div class="more" id="features">'+sections+'</section></div>':''}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
  <meta name="description" content="${escape(detail?detail[2]:copy[1][1])}"><link rel="canonical" href="https://frontbase.dev${path}"><meta property="og:title" content="${title}"><meta property="og:image" content="https://frontbase.dev/frontbase-card.svg"><meta property="og:url" content="https://frontbase.dev${path}"><meta property="og:type" content="website"><style>${css}</style></head>
  <body><header><div class="wrap nav"><a class="brand" href="/">${logo}Frontbase</a>
  <nav aria-label="Main">${['Docs','Pricing','Roadmap','GitHub'].map(s=>{const url=s==='GitHub'?'/source':'/'+s.toLowerCase();return '<a href="'+url+'"'+(url===path?' aria-current="page"':'')+'>'+s+'</a>'}).join('')}</nav>
  <a class="btn" href="https://app.frontbase.dev/admin/login">Sign in <span aria-hidden="true">↗</span></a></div></header>
  <main class="wrap">${contents}</main>
  <footer class="wrap"><strong>Frontbase</strong><a href="/changelog">Changelog</a><a href="/support">Support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="${repo}/blob/main/LICENSE">License</a></footer>
  ${detail?'':'<script>'+script+'</script>'}</body></html>`;
}
export function publicPage(req,copy=starter) {
  const {pathname:p}=new URL(req.url);
  if (Object.hasOwn(links,p)) return Response.redirect(links[p],302);
  let body, mime='text/html';
  if(p==='/'||Object.hasOwn(info,p)) body=render(copy,p);
  else if(p==='/robots.txt'){body='User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /frontbase-admin/\nSitemap: https://frontbase.dev/sitemap.xml\n';mime='text/plain';}
  else if(p==='/sitemap.xml'){body='<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+['/','/pricing','/privacy','/terms','/enterprise'].map(x=>'<url><loc>https://frontbase.dev'+x+'</loc></url>').join('')+'</urlset>';mime='application/xml';}
  else if(p==='/frontbase-card.svg'){body='<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#edeaff"/><g font-family="sans-serif" font-weight="bold"><text x="90" y="155" font-size="55" fill="#5341ea">Frontbase</text><text x="90" y="330" font-size="106" fill="#151832">Build visually.</text><text x="90" y="465" font-size="106" fill="#5341ea">Own the code.</text></g></svg>';mime='image/svg+xml';}
  else return;
  return new Response(req.method==='HEAD'?null:body,{headers:{
    'content-type':mime+'; charset=utf-8','cache-control':'no-store','referrer-policy':'strict-origin-when-cross-origin',
    'x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
  }});
}
