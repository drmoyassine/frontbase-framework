import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {buildAnalyticsHead} from '../../../packages/edge-core/dist/google-analytics.js';
const tag='G-ABCDEF1234',gtm='GTM-T098765';
assert.equal(buildAnalyticsHead({ga4MeasurementId:tag}),'');
assert.equal(buildAnalyticsHead({approvedGoogleTag:tag,gtmContainerId:gtm,ga4MeasurementId:tag}),'');
assert.equal(buildAnalyticsHead({approvedGoogleTag:'Bad',gtmContainerId:'Bad'}),'');
const browser=await chromium.launch({headless:true,args:['--disable-gpu']});
try{
for(const manager of [true,false]){
 const ctx=await browser.newContext();
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const path=manager?'https://store.test/ar/':'https://clinic.test/';
 let loads=0;
 const loader=buildAnalyticsHead({approvedGoogleTag:manager?gtm:tag,gtmContainerId:manager?gtm:'',ga4MeasurementId:tag});
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.hostname==='www.googletagmanager.com'){
   loads++;assert.equal(url.searchParams.get('id'),manager?gtm:tag);
   return route.fulfill({contentType:'application/javascript',body:'window.tagReady=true'});
  }
  assert.equal(url.origin,new URL(path).origin);
  return route.fulfill({contentType:'text/html',body:'<html lang="'+(manager?'ar':'en')+'"><head>'+loader+'</head><body><form><input value="sensitive"></form></body></html>'})
 });
 await page.goto(path+'?q=sensitive');
 assert.deepEqual(errors,[]);assert.equal(loads,0);
 await page.locator('aside button').last().click();await page.reload();assert.equal(loads,0);
 await page.locator('aside button').first().click();await page.locator('aside button').first().click();
 await page.waitForFunction(()=>window.tagReady);assert.equal(loads,1);
 const data=await page.evaluate(()=>{
  history.pushState({},'','/private-item/?token=sensitive');history.replaceState({},'','/private-item/');
  document.querySelector('input').focus();
  for(const type of ['search','view_item','agent_chat_started','purchase','booking_confirmed'])for(let i=0;i<2;i++)
    dispatchEvent(new CustomEvent('frontbase:analytics:v1',{detail:{actionId:'sensitive',type}}));
  for(let i=0;i<2;i++)dispatchEvent(new CustomEvent('frontbase:receipt:v1',{detail:'generate_lead.'+'a'.repeat(64)}));
  return window.dataLayer.map(d=>d.event?d:Array.from(d))
 });
 assert.doesNotMatch(JSON.stringify(data),/sensitive|private-item|a{64}/);
 const events=data.map(d=>d.event||d[0]==='event'&&d[1]).filter(e=>e&&e!=='gtm.js');
 assert.deepEqual(events,['page_view','page_view','form_start','search','view_item','agent_chat_started','generate_lead']);
 await page.locator('aside button').first().click();
 await Promise.all([page.waitForEvent('load'),page.locator('aside button').last().click()]);
 assert.equal(loads,1);assert.deepEqual(errors,[]);
 await page.addInitScript(()=>Object.defineProperty(navigator,'globalPrivacyControl',{value:true}));
 await page.goto(path);assert.equal(await page.locator('aside').count(),0);assert.equal(loads,1);
 await ctx.close();
}
console.log('PASS consent, revocation, GPC, GTM precedence, GA4, deduplication, private fields and false conversions')
}finally{await browser.close()}
