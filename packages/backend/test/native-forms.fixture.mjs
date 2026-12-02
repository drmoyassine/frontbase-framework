import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {NATIVE_R2_PROVIDER_ID,sqliteRunner} from '@frontbase/edge-infra';
import {createApplicationForm,createConsultationForm,createInquiryForm,appointmentSlots,publicFormDraftSchema} from '@frontbase/edge-core';
import {bookingActionsRow,bookingContactTabs} from '../../edge-core/dist/directory/booking-actions.js';
import {createSecretCipher} from '../dist/db/secret-cipher.js';
import {migrateUp} from '../dist/db/migrations.js';
import {createCompatApp} from '../dist/compat/app.js';
import {SyncStore} from '../dist/compat/sync-store.js';
import {LiveLayoutPublicationStore} from '../dist/compat/live-layout-publication.js';
import {renderLiveLayoutPublication} from '../dist/compat/live-layout-serving.js';
import {inquiryTickets} from '../dist/compat/inquiries.js';
import {KeyValueStore} from '../dist/compat/store.js';

export async function verifyNativeForms({plan,options}) {
    const owner='native-forms', origin='https://live.example', secret='isolated-native-forms-fixture';
    const clock=Date.UTC(2026,11,1,0), now=()=>new Date(clock).toISOString();
    const db=sqliteRunner(':memory:'),cipher=await createSecretCipher(secret);
    await migrateUp(db);
    const translation={id:'translations',name:'Fixture translations',kind:'supabase',config:{url:'https://translations.example.test',serviceKey:'fixture-only'}};
    await db.exec('INSERT INTO settings(tenant_slug,key,value,updated_at) VALUES(?,?,?,?)',[
        owner,'translation_storage:v1',JSON.stringify({revision:1,projectId:owner,
            configuration:{version:1,datasourceId:translation.id,endpoint:'postgrest',namespace:'translations'}}),now(),
    ]);
    const published=structuredClone(plan);
    const application=createApplicationForm();
    Object.assign(application.fields[1].upload,{providerId:NATIVE_R2_PROVIDER_ID,bucket:'private'});
    const consultation=createConsultationForm();
    const schedule=consultation.fields[0].appointment;
    Object.assign(schedule,{
        timeZone:'Asia/Kuwait', notice:0, interval:15, duration:30, horizon:30,
        weekly:Array.from({length:7},()=>[{start:'09:00',end:'12:00'}]),
        overrides:[{from:'2026-12-02',to:'2026-12-02',hours:[]}],
    });
    assert.ok(publicFormDraftSchema.safeParse(consultation).success);
    assert.ok(publicFormDraftSchema.safeParse(application).success);
    const day=86400000;
    const expected=appointmentSlots(schedule,{start:clock,end:clock+2*day},clock);
    assert.equal(expected.length,11);
    assert.equal(expected[0].start,Date.UTC(2026,11,1,6));
    const spring={...schedule,timeZone:'America/New_York',horizon:7,weekly:Array.from({length:7},()=>[{start:'01:00',end:'04:00'}]),overrides:[]};
    const springDay=Date.UTC(2026,2,8);
    assert.ok(appointmentSlots(spring,{start:springDay,end:springDay+day},springDay).every(slot=>slot.start>=springDay+6*3600000));
    const fallDay=Date.UTC(2026,10,1);
    const fall=appointmentSlots(spring,{start:fallDay,end:fallDay+day},fallDay);
    assert.ok(fall.some(slot=>slot.start===fallDay+5*3600000) && fall.some(slot=>slot.start===fallDay+6*3600000));

    const program=published.templates.find(template=>template.role==='program');
    program.layout.content.push({id:'related-institution',type:'Container',props:{
        directoryQuery:{version:1,queryId:'directory.institution.detail',params:{path:'/first/'}},
    }});
    const tabs=bookingContactTabs('program',{id:'fixture-inquiry',type:'Form',props:{publicFormDraft:createInquiryForm()}});
    for(const [key,form] of [['application',application],['consultation',consultation]]){
        const panel=tabs.children.find(node=>node.props.tabKey===key);
        panel.children=[{id:'native-'+key,type:'Form',props:{publicFormDraft:form},
            ...(key==='application' && {stylesData:{stylingMode:'visual',values:{borderRadius:'17px'}}})}];
    }
    program.layout.content[0].children.push(bookingActionsRow('program'),tabs);
    const store=new LiveLayoutPublicationStore(db,owner);
    const receipt=await store.prepare(published,now());
    await store.publish(receipt,null,now());
    const datasource=await options.host.syncFor(owner).getDatasource(published.configuration.datasourceId);
    const sync=new SyncStore(db,owner,cipher);
    await sync.createDatasource({...datasource,name:'Fixture'},datasource.id,now());
    await sync.createDatasource(translation,translation.id,now());
    const objects=new Map();
    const verifiedTokens=new Set();
    let scanResult=204;
    const scanRequests=[];
    const externalFetch=async(input,init)=>{
        const request=new Request(input,init);
        const url=new URL(request.url);
        if(url.hostname==='scanner.example.test' || url.hostname==='bucket-scanner.example.test'){
            assert.equal(request.headers.get('Authorization'),'Bearer synthetic-scanner-access-token-only');
            const body=await request.text();
            assert.ok(body.length>0);
            if(!body.includes('Frontbase scanner connection check')){
                assert.ok([...objects.keys()].some(key=>key.startsWith('frontbase-quarantine/')));
                scanRequests.push(url.hostname);
            }
            return new Response(null,{status:scanResult});
        }
        if(url.hostname==='challenges.cloudflare.com'){
            assert.equal(url.pathname,'/turnstile/v0/siteverify');
            const {secret,response}=await request.json();
            assert.equal(secret,'synthetic-private-turnstile-fixture');
            const success=response.startsWith('approved-') && !verifiedTokens.has(response);
            verifiedTokens.add(response);
            return Response.json({success,hostname:response.startsWith('approved-browser-')?'127.0.0.1':'live.example',action:'frontbase_form'});
        }
        assert.equal(new URL(request.url).hostname,'translations.example.test');
        const operation=await request.json();
        assert.equal(operation.p_operation,'read-current-many');
        return Response.json([]);
    };
    const host={...options.host,syncFor:()=>sync,externalFetch};
    let tenant=owner,authenticated=false;
    const app=await createCompatApp({makeRunner:()=>db,sessionSecret:secret,now,
        requestTenant:async()=>tenant,resolvePrincipal:async()=>({tenant,user:authenticated?{role:'owner',id:'staff'}:null}),
        externalFetch,formSecurity:{scannerUrl:'https://scanner.example.test/scan',scannerToken:'synthetic-scanner-access-token-only'},
        storageProviderFor:()=>({
            async listBuckets(){return [{id:'private',public:false}];},
            async getBucket(){return {public:false};},
            async put({key,bytes}){objects.set(key,bytes);},
            async get(_bucket,key){return {bytes:objects.get(key)};},
            async delete(_bucket,key){objects.delete(key);},
        }),
    });
    const view=async(path='/program/')=>renderLiveLayoutPublication(db,owner,new Request(origin+path),{...options,host,inquiry:inquiryTickets(cipher,()=>clock)});
    const get=async(id,path)=>{
        const response=await view(path);
        assert.equal(response.status,200);
        assert.equal(response.headers.get('Cache-Control'),'no-store');
        const html=await response.text();
        const section=html.split('id="'+id+'"')[1]?.split('</form>')[0];
        const token=section?.match(/name="_ticket" value="([^"]+)"/)?.[1];
        assert.ok(token,id+' has a protected ticket');
        return {token,section};
    };
    const en=await get('native-application');
    assert.match(en.section,/^[^>]*style="border-radius:17px"/);
    assert.match(en.section,/Confirm program and intake/);
    assert.match(en.section,/Program one/);
    assert.match(en.section,/First title/);
    assert.match(en.section,/option value="Jan"/);
    assert.match(en.section,/International Passport/);
    assert.match(en.section,/<section data-form-step="1" hidden>/);
    assert.match(en.section,/<div [^>]+ data-form-submit hidden><button type="submit" disabled/);
    const ar=await get('native-application','/ar/program/');
    assert.match(ar.section,/يناير/);
    assert.match(ar.section,/نوع المستند/);
    const first=await get('native-consultation'),second=await get('native-consultation','/ar/program/');
    assert.match(first.section,/<div [^>]+ data-form-submit hidden><button type="submit" disabled/);
    const post=(path,body,type)=>app.request(origin+path,{method:'POST',body,
        headers:{Origin:origin,...(type && {'Content-Type':type})}});
    const availability=await post('/api/public/inquiries/availability',JSON.stringify({ticket:first.token,month:'2026-12',zone:'America/New_York'}),'application/json');
    assert.equal(availability.status,200,await availability.clone().text());
    const available=await availability.json();
    assert.equal(available.slots[0].start,expected[0].start);
    const values={first_name:'Test',last_name:'Visitor',email:'visitor@example.test'};
    const submit=(token,extras)=>post('/api/public/inquiries',new URLSearchParams({...values,_ticket:token,...extras}));
    assert.equal((await submit(en.token,{intake:'Unsupported'})).status,422);
    assert.equal((await submit(en.token,{intake:'Jan'})).status,200);
    assert.equal((await submit(en.token,{intake:'Jan'})).status,200);
    assert.equal((await db.query('SELECT id FROM applications')).length,1);
    const multipart=new FormData();
    for(const [key,value] of Object.entries({...values,_ticket:ar.token,intake:'Sep'}))multipart.set(key,value);
    multipart.append('documents',new File(['%PDF-1.4 passport fixture'],'a.pdf',{type:'application/pdf'}));
    multipart.append('documents',new File(['%PDF-1.4 transcript fixture'],'b.pdf',{type:'application/pdf'}));
    const meta=(type)=>JSON.stringify({field:'documents',details:[
        {document_type:'passport',notes:'First'}, {document_type:type,notes:'Second'},
    ]});
    multipart.set('_documents',meta('unknown'));
    assert.equal((await post('/api/public/inquiries',multipart)).status,422);
    assert.equal(objects.size,0);
    multipart.set('_documents',meta('bachelor_transcript'));
    scanResult=503;
    assert.equal((await post('/api/public/inquiries',multipart)).status,503);
    assert.equal(objects.size,0);
    assert.equal((await db.query('SELECT id FROM applications')).length,1);
    assert.equal((await db.query("SELECT id FROM public_inquiries WHERE workflow_status='awaiting_files'")).length,0);
    const policyPath='/api/storage/buckets/private/upload-security?provider_id='+encodeURIComponent(NATIVE_R2_PROVIDER_ID);
    const setPolicy=(scannerAccountId,requestOrigin=origin)=>app.request(origin+policyPath,{
        method:'PUT',headers:{Origin:requestOrigin,'Content-Type':'application/json'},
        body:JSON.stringify({scannerAccountId}),
    });
    assert.ok([401,403].includes((await app.request(origin+policyPath)).status));
    authenticated=true;
    assert.deepEqual(await (await app.request(origin+policyPath)).json(),{source:'deployment',canImport:true});
    assert.equal((await setPolicy('deployment','https://another.example')).status,403);
    assert.equal((await setPolicy('deployment')).status,422);
    scanResult=204;
    const imported=await setPolicy('deployment');
    assert.equal(imported.status,200,await imported.clone().text());
    let selected=await imported.json();
    assert.equal(selected.source,'bucket');
    assert.equal(selected.accountName,'Deployment malware scanner');
    assert.doesNotMatch(JSON.stringify(selected),/access_token|https:/);
    const createScanner=(api_url)=>post('/api/edge-providers/',JSON.stringify({
        name:'Bucket scanner',provider:'malware_scanner',config:{api_url,access_token:'synthetic-scanner-access-token-only'},
    }),'application/json');
    assert.equal((await createScanner('https://127.0.0.1/scan')).status,422);
    const created=await createScanner('https://bucket-scanner.example.test/scan');
    assert.ok(created.ok,await created.clone().text());
    const scanner=await created.json();
    assert.equal((await setPolicy(scanner.id)).status,200);
    assert.equal((await app.request(origin+'/api/edge-providers/'+scanner.id,{method:'DELETE'})).status,409);
    assert.equal((await app.request(origin+policyPath.replace('/private/','/public/'))).status,404);
    selected=await (await app.request(origin+policyPath)).json();
    assert.equal(selected.accountId,scanner.id);
    assert.equal(selected.accountName,'Bucket scanner');
    authenticated=false;
    scanResult=422;
    assert.equal((await post('/api/public/inquiries',multipart)).status,422);
    assert.equal(objects.size,0);
    assert.equal((await db.query('SELECT id FROM applications')).length,1);
    assert.equal((await db.query("SELECT id FROM public_inquiries WHERE workflow_status='awaiting_files'")).length,0);
    scanResult=204;
    assert.equal((await post('/api/public/inquiries',multipart)).status,200);
    assert.equal((await post('/api/public/inquiries',multipart)).status,200);
    assert.equal(objects.size,2);
    assert.equal(scanRequests[0],'scanner.example.test');
    assert.ok(scanRequests.slice(1).every(hostname=>hostname==='bucket-scanner.example.test'));
    const { publicationUploadIssues }=await import('../dist/compat/publication-binding-diagnostics.js');
    const pages=[{pageId:'program',layout:program.layout}];
    assert.deepEqual(await publicationUploadIssues(pages,async()=>selected),[]);
    assert.deepEqual((await publicationUploadIssues(pages,async()=>({source:'unavailable'}))).map(issue=>issue.code),['form_scanner_required']);
    const settings=new KeyValueStore(db,owner);
    const bot={enabled:true,provider:'cloudflare',site_key:'synthetic-site-key',protect_public_forms:true};
    await settings.setJson('auth_security_bot',bot,now());
    assert.equal((await app.request(origin+'/api/public/inquiries/protection')).status,503);
    await settings.setJson('auth_security_bot_secret',await cipher.encrypt('synthetic-private-turnstile-fixture'),now());
    assert.deepEqual(await (await app.request(origin+'/api/public/inquiries/protection')).json(),{siteKey:'synthetic-site-key'});
    const protectedForm=await get('native-application');
    assert.equal((await submit(protectedForm.token,{intake:'Jan'})).status,422);
    assert.equal((await submit(protectedForm.token,{intake:'Jan','cf-turnstile-response':'forged'})).status,422);
    assert.equal((await submit(protectedForm.token,{intake:'Jan','cf-turnstile-response':'approved-test'})).status,200);
    assert.equal((await submit(protectedForm.token,{intake:'Jan','cf-turnstile-response':'approved-test'})).status,422);
    assert.equal((await submit(protectedForm.token,{intake:'Jan','cf-turnstile-response':'approved-retry'})).status,200);
    await settings.setJson('auth_security_bot',{...bot,enabled:false},now());
    const slot={appointment:new Date(expected[0].start).toISOString(),_zone:'America/New_York'};
    const overlap={appointment:new Date(expected[1].start).toISOString(),_zone:'Asia/Kuwait'};
    const responses=await Promise.all([submit(first.token,slot),submit(second.token,overlap)]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
    assert.equal((await db.query("SELECT id FROM appointments WHERE status='confirmed'")).length,1);
    const winner=responses[0].ok?[first.token,slot]:[second.token,overlap];
    assert.equal((await submit(...winner)).status,200);
    assert.equal((await db.query("SELECT id FROM appointments WHERE status='confirmed'")).length,1);
    tenant='other';
    assert.equal((await submit(first.token,slot)).status,409);
    tenant=owner;
    assert.ok([401,403].includes((await app.request(origin+'/api/project/appointments/')).status));
    authenticated=true;
    const stored=await (await app.request(origin+'/api/project/appointments/')).json();
    assert.equal(stored.appointments.length,1);
    assert.equal(stored.appointments[0].booking.source.collection,'programs');
    assert.equal(stored.appointments[0].booking.fields.email,values.email);
    const active=stored.appointments[0];
    const block=(start,end)=>post('/api/project/appointments/block/',JSON.stringify({
        resource:schedule.resource,start:new Date(start).toISOString(),end:new Date(end).toISOString(),
    }),'application/json');
    assert.equal((await block(Number(active.starts_at),Number(active.ends_at))).status,409);
    const blocked=await block(clock+86400000+6*3600000,clock+86400000+7*3600000);
    assert.equal(blocked.status,201);
    const move=(start)=>post('/api/project/appointments/'+active.id+'/reschedule/',JSON.stringify({
        expected:new Date(Number(active.starts_at)).toISOString(),start:new Date(start).toISOString(),
    }),'application/json');
    assert.equal((await move(clock+86400000+6*3600000)).status,409);
    assert.equal((await move(clock+6*3600000+90*60000)).status,200);
    const records=await (await app.request(origin+'/api/project/applications/')).json();
    const withDocs=records.applications.find(row=>row.application.documents?.length);
    assert.deepEqual(withDocs.application.documents.map(file=>file.details.notes),['First','Second']);
    const download=await app.request(origin+'/api/project/applications/'+withDocs.id+'/documents/1/');
    assert.equal(await download.text(),'%PDF-1.4 transcript fixture');
    authenticated=false;
    assert.ok([401,403].includes((await app.request(origin+'/api/project/applications/'+withDocs.id+'/documents/1/')).status));
    console.log('PASS native application and appointment forms, localized live intake, retry and overlap guard');
    if(process.env.FRONTBASE_TEST_CHROME){
        await settings.setJson('auth_security_bot',bot,now());
        await verifyBrowser({view,app,clock});
        assert.equal([...verifiedTokens].filter(token=>token.startsWith('approved-browser-')).length,8);
    }
}

async function verifyBrowser({view,app,clock}) {
    const {chromium}=await import('../../../examples/cf-full/node_modules/@playwright/test/index.mjs');
    const hydrate=await readFile(new URL('../../hydrate/dist/hydrate.js',import.meta.url));
    const server=createServer(async(req,res)=>{
        try{
            const url=new URL(req.url,'http://'+req.headers.host);
            if(url.pathname.endsWith('/hydrate.js')){
                res.writeHead(200,{'Content-Type':'text/javascript'});res.end(hydrate);return;
            }
            let response;
            if(url.pathname.startsWith('/api/')){
                const bytes=[];for await(const chunk of req)bytes.push(chunk);
                response=await app.request(url,{method:req.method,headers:req.headers,...(bytes.length?{body:Buffer.concat(bytes)}:{})});
            }else if(['/program/','/ar/program/'].includes(url.pathname)){
                response=await view(url.pathname);
            }else response=new Response(null,{status:404});
            res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
        }catch{res.writeHead(500);res.end();}
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    const browser=await chromium.launch({executablePath:process.env.FRONTBASE_TEST_CHROME});
    try {
        for(const locale of ['en','ar'])for(const width of [390,1280]){
            const context=await browser.newContext({locale,timezoneId:'America/New_York',viewport:{width,height:900}});
            try{
                await context.addInitScript(at=>{Date.now=()=>at;},clock+12*3600000);
                const page=await context.newPage();
                await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',route=>route.fulfill({
                    contentType:'text/javascript',
                    body:`window.turnstile={
                        render(container,options){
                            if(options.action!=='frontbase_form' || options.language!==document.documentElement.lang)throw Error('widget config');
                            setTimeout(()=>options.callback('approved-browser-'+crypto.randomUUID()),0);
                            return 'fixture-widget';
                        },remove(){}};`,
                }));
                const path=(locale==='ar'?'/ar':'')+'/program/';
                let availabilityRequests=0;
                page.on('request',request=>{if(request.url().endsWith('/availability'))availabilityRequests++;});
                assert.equal((await page.goto(origin+path)).status(),200);
                const badge=page.locator('[data-fb-page-badge]').filter({has:page.locator('a')});
                assert.equal(await badge.evaluate(e=>getComputedStyle(e).position),width<640?'static':'fixed');
                const application=page.locator('#native-application');
                await page.waitForFunction(()=>document.querySelector('#native-application')?.dataset.formStepsReady==='true');
                assert.equal(availabilityRequests,0);
                await page.locator('#bfx-program-actions-application').click();
                await application.locator('[data-form-progress]').waitFor({state:'visible'});
                assert.match(await application.locator('[data-form-progress]').innerText(),locale==='ar'?/الخطوة/:/Step 1 of 3/);
                assert.equal(await application.locator('[data-form-progress]').evaluate(e=>getComputedStyle(e).textAlign),'center');
                assert.equal(await application.locator('[data-form-next]').evaluate(e=>e.getBoundingClientRect().height>=48),true);
                assert.equal(await application.locator('.fb-form-facts').evaluate(e=>getComputedStyle(e).backgroundColor==='rgba(0, 0, 0, 0)'),false);
                const appSubmit=application.locator('[data-form-submit] button');
                assert.equal(await appSubmit.isVisible(),false);
                assert.equal(await appSubmit.isDisabled(),true);
                assert.equal(await page.locator('html').getAttribute('dir'),locale==='ar'?'rtl':'ltr');
                await application.locator('[name="intake"]').selectOption('Jan');
                await application.locator('[data-form-next]').click();
                assert.equal(await appSubmit.isVisible(),false);
                assert.equal(await application.locator('[data-form-navigation]').evaluate(e=>{
                    const {left,right}=e.getBoundingClientRect();
                    return e.querySelector('[data-form-back]').getBoundingClientRect().left===left &&
                        e.querySelector('[data-form-next]').getBoundingClientRect().right===right;
                }),true);
                const dropzone=application.locator('[data-document-dropzone]');
                assert.equal(await dropzone.evaluate(e=>getComputedStyle(e).borderRadius),'12px');
                const count=application.locator('[data-document-count]');
                assert.equal(await count.innerText(),'0/6');
                async function drop(name, mimeType) {
                    const data=await page.evaluateHandle(({name,mimeType})=>{
                        const transfer=new DataTransfer();
                        transfer.items.add(new File(['%PDF-1.4 dropped document'],name,{type:mimeType}));
                        return transfer;
                    },{name,mimeType});
                    await dropzone.dispatchEvent('dragover',{dataTransfer:data});
                    assert.equal(await dropzone.getAttribute('data-drag-over'),'');
                    await dropzone.dispatchEvent('drop',{dataTransfer:data});
                    await data.dispose();
                    assert.equal(await dropzone.getAttribute('data-drag-over'),null);
                }
                await drop('bad.exe','application/octet-stream');
                assert.equal(await count.innerText(),'0/6');
                assert.notEqual(await application.locator('[data-document-status]').innerText(),'');
                await drop('drop.pdf','application/pdf');
                assert.equal(await count.innerText(),'1/6');
                const rows=application.locator('[data-document-rows] tr');
                assert.equal(await rows.locator('[data-document-name]').innerText(),'drop.pdf');
                await rows.locator('[data-remove-document]').click();
                assert.equal(await count.innerText(),'0/6');
                assert.equal(await application.locator('[data-document-table]').isVisible(),false);
                await application.locator('[name="documents"]').setInputFiles(['one','two'].map(name=>({
                    name:name+'.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 sample '+name),
                })));
                assert.equal(await rows.count(),2);
                assert.equal(await count.innerText(),'2/6');
                assert.equal(await application.locator('[data-document-table]').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
                await rows.nth(0).locator('select').selectOption('passport');
                await rows.nth(1).locator('select').selectOption('bachelor_transcript');
                await rows.nth(1).locator('textarea').fill('Fixture note');
                await application.locator('[data-form-next]').click();
                assert.equal(await appSubmit.isVisible(),true);
                await application.locator('[name="first_name"]').fill('Test');
                await application.locator('[data-form-back]').click();
                assert.equal(await appSubmit.isVisible(),false);
                assert.equal(await rows.nth(1).locator('textarea').inputValue(),'Fixture note');
                await application.locator('[data-form-next]').click();
                assert.equal(await application.locator('[name="first_name"]').inputValue(),'Test');
                await application.locator('[name="last_name"]').fill('Applicant');
                await application.locator('[name="email"]').fill('applicant-'+locale+'-'+width+'@example.test');
                const applicationResponse=page.waitForResponse(response=>response.url().endsWith('/inquiries') && response.request().method()==='POST');
                await application.locator('button[type="submit"]').click();
                assert.equal((await applicationResponse).status(),200);
                await application.locator('[data-form-status]').filter({hasText:locale==='ar'?'تم استلام طلبك':'Your application has been received'}).waitFor();
                assert.equal(availabilityRequests,0);
                await page.locator('#bfx-program-actions-consultation').click();
                const consultation=page.locator('#native-consultation');
                assert.equal(await consultation.locator('.fb-appointment-picker').evaluate(e=>
                    e.scrollWidth<=e.clientWidth+1 && getComputedStyle(e.firstElementChild).borderRadius==='10px'),true);
                const calendar=consultation.locator('[data-appointment-days]');
                await calendar.locator('button[data-day]:not(:disabled)').first().waitFor();
                const zone=consultation.locator('[data-visitor-zone]');
                const bookingSubmit=consultation.locator('[data-form-submit] button');
                assert.equal(await bookingSubmit.isVisible(),false);
                assert.equal((await consultation.locator('.fb-appointment-month').innerText()).replace(/\s/g,''),locale==='ar'?'›‹':'‹›');
                assert.equal(await zone.evaluate(e=>e.tagName),'SELECT');
                assert.equal(await zone.inputValue(),'America/New_York');
                await calendar.locator('button[data-day]:not(:disabled)').first().click();
                const options=consultation.locator('[name="appointment"] option:not([value=""])');
                const instant=await options.first().getAttribute('value');
                const newYork=await options.first().innerText();
                await consultation.locator('[name="appointment"]').selectOption(instant);
                await zone.selectOption('Asia/Kuwait');
                await page.waitForFunction(expected=>document.querySelector('#native-consultation [name="appointment"]').value===expected,instant);
                const kuwait=await consultation.locator('[name="appointment"] option:checked').innerText();
                assert.notEqual(kuwait,newYork);
                assert.equal(await consultation.locator('[name="appointment"]').inputValue(),instant);
                await consultation.locator('[data-form-next]').click();
                assert.equal(await bookingSubmit.isVisible(),true);
                assert.match(await consultation.innerText(),/Asia\/Kuwait/);
                await consultation.locator('[name="first_name"]').fill('Test');
                await consultation.locator('[name="last_name"]').fill('Visitor');
                await consultation.locator('[name="email"]').fill('consultation-'+locale+'-'+width+'@example.test');
                const [bookingResponse]=await Promise.all([
                    page.waitForResponse(response=>response.url().endsWith('/inquiries') && response.request().method()==='POST',{timeout:14000}),
                    bookingSubmit.click({timeout:10000}),
                ])
                    .catch(async cause=>{
                        const formState=await consultation.evaluate(form=>({
                            invalid:Array.from(form.elements).filter(element=>element.validity?.valid===false).map(element=>element.name),
                            progress:form.querySelector('[data-form-progress]').textContent,
                            status:form.querySelector('[data-form-status]').textContent,
                        }));
                        throw new Error('Consultation '+locale+' at '+width+'px: '+JSON.stringify(formState),{cause});
                    });
                assert.equal(bookingResponse.status(),200);
                await consultation.locator('[data-form-status]').filter({hasText:locale==='ar'?'تم تأكيد موعدك':'Your appointment is confirmed'}).waitFor();
                assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page fits the viewport');
                console.log('PASS browser application and consultation',locale,width);
            } finally {await context.close();}
        }
    }finally{
        await browser.close();
        await new Promise(resolve=>server.close(resolve));
    }
}
