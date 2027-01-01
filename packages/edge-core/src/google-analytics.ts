/** Shared by the compatibility shell and the live response middleware.
 * An ID by itself is never permission to install a tag. */
type Destination={gtmContainerId?:unknown;ga4MeasurementId?:unknown;approvedGoogleTag?:unknown};
export function googleDestination(c:Destination){
    const gtm=c.gtmContainerId,ga=c.ga4MeasurementId;
    if(gtm)return typeof gtm==='string'&&/^GTM-[A-Z0-9]{4,24}$/.test(gtm)?gtm:'';
    return typeof ga==='string'&&/^G-[A-Z0-9]{6,24}$/.test(ga)?ga:'';
}

export function buildAnalyticsHead(config:Destination):string{
    const id=googleDestination(config);
    if(!id||id!==config.approvedGoogleTag)return '';
    return `<script data-frontbase-analytics="1">(()=>{
const id='${id}', manager=id.startsWith('GTM-'), key='fb:google:v1:'+id;
if(window.__fbGoogle||location.protocol!=='https:'||/^\\/(?:api|auth|login|admin|frontbase-admin|frontbase-setup|builder|preview|console|static)(?:\\/|$)/i.test(location.pathname))return;
window.__fbGoogle=true;
const allowed=()=>navigator.onLine!==false&&navigator.doNotTrack!=='1'&&window.doNotTrack!=='1'&&!navigator.globalPrivacyControl;
let active=false,last='',serial=0;
const seen=new Set(),started=new WeakSet();
function tag(){window.dataLayer.push(arguments)}
function send(type,token){
 if(!active||!allowed()||!['page_view','search','view_item','form_start','file_download','agent_chat_started','generate_lead','booking_confirmed','purchase'].includes(type))return;
 if(!token||typeof token!=='string'||token.length>128||seen.has(type+':'+token)||seen.size>=500)return;
 seen.add(type+':'+token);
 const data={fb_schema:1,page_location:location.origin+'/',page_title:'Published page',page_referrer:'',language:document.documentElement.lang==='ar'?'ar':'en'};
 if(manager)window.dataLayer.push({event:type,...data});else tag('event',type,data)
}
function page(){
 if(!active||!allowed()||last===location.pathname)return;
 last=location.pathname;send('page_view',String(++serial))
}
function enable(){
 if(active||!allowed())return;
 active=true;window.dataLayer=window.dataLayer||[];
 tag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied'});
 tag('consent','update',{analytics_storage:'granted'});
 if(manager)window.dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});
 else {tag('js',new Date());tag('config',id,{send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,page_location:location.origin+'/',page_referrer:'',page_title:'Published page'})}
 const s=document.createElement('script');s.async=true;s.referrerPolicy='no-referrer';
 s.src='https://www.googletagmanager.com/'+(manager?'gtm.js':'gtag/js')+'?id='+id;
 document.head.append(s);page()
}
function disable(){
 if(!active)return;
 try{sessionStorage.removeItem(key+':outcomes')}catch{}
 active=false;window['ga-disable-'+id]=true;
 tag('consent','update',{analytics_storage:'denied'});
 location.reload()
}
function start(){
 if(!allowed())return;
 const ar=document.documentElement.lang==='ar';
 const box=document.createElement('aside');box.setAttribute('aria-label',ar?'خيارات الخصوصية':'Google analytics choices');
 box.style.cssText='padding:12px;text-align:center;background:#eef4ff;color:#172642;font:14px system-ui';
 function draw(choice){
  box.replaceChildren();
  function button(text,action){const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=action;b.style.margin='0 8px';box.append(b)}
  if(choice){button(ar?'خيارات تحليلات Google':'Google analytics choices',()=>draw(''));return}
  box.append(ar?'السماح بتحليلات Google وملفات تعريف الارتباط؟':'Allow optional Google analytics and cookies?');
  function pick(value){try{localStorage.setItem(key,value)}catch{}draw(value);if(value==='yes')enable();else disable()}
  button(ar?'السماح':'Allow analytics',()=>pick('yes'));button(ar?'رفض':'Decline analytics',()=>pick('no'))
 }
 let choice='';try{choice=localStorage.getItem(key)||''}catch{}
 document.body.append(box);draw(choice);if(choice==='yes')enable();
 window.addEventListener('storage',e=>{if((e.key===key||!e.key)&&e.newValue!=='yes')disable()});
 window.addEventListener('offline',()=>{if(active){active=false;window['ga-disable-'+id]=true}});
 window.addEventListener('popstate',page);
 for(const k of ['pushState','replaceState']){
  const fn=history[k];history[k]=function(){const out=fn.apply(this,arguments);page();return out}
 }
 document.addEventListener('focusin',e=>{const f=e.target.closest?.('form');if(active&&f&&!started.has(f)){started.add(f);send('form_start',String(++serial))}});
 document.addEventListener('click',e=>{if(e.target.closest?.('a[download]'))send('file_download',String(++serial))});
 document.addEventListener('submit',e=>{if(e.target.matches?.('form[role=search],form[data-fb-search]'))send('search',String(++serial))});
 window.addEventListener('frontbase:receipt:v1',e=>{
  if(!active||!allowed()||typeof e.detail!=='string'||!/^(generate_lead|booking_confirmed)[.][a-f0-9]{64}$/.test(e.detail))return;
  const [type,reference]=e.detail.split('.');
  try{
   const k=key+':outcomes',prior=JSON.parse(sessionStorage.getItem(k)||'[]');
   if(prior.includes(reference))return;
   sessionStorage.setItem(k,JSON.stringify([...prior.slice(-99),reference]))
  }catch{}
  send(type,reference)
 });
 window.addEventListener('frontbase:analytics:v1',e=>{const d=e.detail;if(d&&['agent_chat_started','view_item','search'].includes(d.type))send(d.type,d.actionId)})
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start()
})();</script>`;
}
