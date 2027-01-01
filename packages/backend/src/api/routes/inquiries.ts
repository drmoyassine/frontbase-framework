import {attributeReceipt} from '../visitor-traffic.js';
import {prepareAttachments,storeAttachments,downloadAttachment,type AttachmentStorage,type AttachmentScannerFor} from '../inquiry-attachments.js';
import type { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { appointmentSlots, isAppointmentZone, readInquiryFields, formWorkflowFields, type AppointmentSlot, type PublicFormDraft, type FormChoiceOptions, type FormValues } from '@frontbase/edge-core';
import { appointmentConflicts, blockAppointment, bookAppointment, canBookAppointments, cancelAppointment, moveAppointment } from '../appointments.js';
import { executeWorkflow } from '@frontbase/edge-core/workflow';
import type { DbRunner } from '@frontbase/edge-infra';
import type { ConsoleAuthVars } from '../../mw/auth.js';
import { requireRole } from '../../auth/roles.js';
import type { SecretCipher } from '../../db/secret-cipher.js';
import type { Phase2Store } from '../../db/phase2-store.js';
import type { ApiFetch } from '../external-http.js';
import { allowFormRequest, verifyFormTurnstile, type FormBotProtection } from '../form-protection.js';
import { openInquiryTicket, type InquiryContext, type PublishedInquiryIssuer } from '../inquiries.js';
import { sameAppOrigin } from './app-users.js';
import { publicationHash } from '../publication-hash.js';
import { authoringExecutors, authoringGraph, formSubmittedTrigger, workflowVersion } from '../workflow-authoring.js';

type App = Hono<{Variables:ConsoleAuthVars}>;
type Workflow = NonNullable<NonNullable<PublicFormDraft['submission']>['workflow']>;
export type PublicFollowUpType = 'inquiry.submitted'|'application.submitted'|'appointment.booked';
export type InquiryEvent = {
    type: PublicFollowUpType|'record.saved'; submissionId: string; source: InquiryContext;
    fields: FormValues; fieldDefinitions: PublicFormDraft['fields']; workflow?: Workflow;
    recordTarget?: PublicFormDraft['recordTarget'];
    documents?: {field:string; hash:string; details:Record<string,string>}[];
    appointment?: {start:number;end:number;zone:string;resource:string};
};
export interface InquiryActions {
    canWriteRecord?(owner:string,request:Request):Promise<boolean>;
    writeRecord?(target:NonNullable<PublicFormDraft['recordTarget']>,fields:FormValues,context:InquiryContext,id:string,hash:string):Promise<void>;
    record(owner:string, datasourceId:string, event:InquiryEvent):Promise<boolean>;
    confirm?(email:string, submissionId:string, locale:string, type:PublicFollowUpType, appointment:InquiryEvent['appointment']):Promise<void>;
}
interface FormProtection {
    secret: string;
    visitor?: (request: Request) => string | undefined;
    bot: (owner: string) => Promise<FormBotProtection | null | false>;
    scanFor?: AttachmentScannerFor;
    verify?: typeof verifyFormTurnstile;
}
export async function deliverInquiry(store: Phase2Store, event: InquiryEvent, externalFetch: ApiFetch, actions?:InquiryActions, reconcile=false) {
    const selected = event.workflow!;
    const [workflow, version] = await Promise.all([store.getWorkflow(selected.id), workflowVersion(store, selected.id, selected.versionId)]);
    if (!workflow?.is_active || !workflow.is_published || !version) return 'needs_review';
    const graph = { id:selected.id, name:String(version.name), nodes:JSON.stringify(version.nodes), edges:JSON.stringify(version.edges) };
    const {nodes,edges} = authoringGraph(graph);
    // Visitor values can enter a workflow only through a trigger. An HTTP or agent
    // node at the root would otherwise inherit visitor parameters directly.
    const roots = nodes.filter(node => !edges.some(edge => edge.target === node.id));
    if (roots.length !== 1 || !['trigger','manual_trigger',formSubmittedTrigger].includes(roots[0]!.type)) return 'needs_review';
    // A submission may populate an HTTP body. Its destination and credentials
    // must come from the workflow author, including after a transform node.
    const httpNodes = new Set(nodes.filter(node=>node.type === 'http_request').map(node=>node.id));
    if(roots[0]!.type===formSubmittedTrigger){
        for(const edge of edges.filter(edge=>edge.source===roots[0]!.id)){
            if(edge.sourceOutput==='output')edge.sourceOutput='payload';
            if(httpNodes.has(edge.target) && edge.targetInput==='input')edge.targetInput='body';
            if(nodes.some(node=>node.id===edge.target && node.type==='inquiry_crm') && edge.targetInput==='input')edge.targetInput='inquiry';
        }
    }
    if (edges.some(edge=>httpNodes.has(edge.target) && edge.targetInput !== 'body')) return 'needs_review';
    const crm = nodes.filter(node=>node.type === 'inquiry_crm');
    const mail = nodes.filter(node=>node.type === 'inquiry_confirmation');
    // Only the transaction-backed preset is safe to reconcile. The existing
    // receipt prevents a second email even if the previous send was uncertain.
    const type=event.type;
    if ((crm.length || mail.length) && (type==='record.saved' ||
        (type!=='inquiry.submitted' && roots[0]!.type!==formSubmittedTrigger))) return 'needs_review';
    const repeatableHttp=event.type==='record.saved' && selected.idempotentHttp===true && httpNodes.size===1;
    if (reconcile && (event.type==='record.saved'
        ? nodes.some(node=>!(repeatableHttp && node.type==='http_request') && !['trigger','manual_trigger',formSubmittedTrigger,'transform','condition','output','log'].includes(node.type))
        : nodes.length!==3 || edges.length!==2 || crm.length!==1 || mail.length!==1)) return 'needs_review';
    // The canvas also serializes unnamed single handles as output -> input.
    for(const edge of edges) {
        if(edge.sourceOutput!=='output' || edge.targetInput!=='input')continue;
        if(crm[0] && edge.source===roots[0]!.id && edge.target===crm[0].id) {
            edge.sourceOutput='payload'; edge.targetInput='inquiry';
        } else if(crm[0] && mail[0] && edge.source===crm[0].id && edge.target===mail[0].id) {
            edge.sourceOutput='receipt'; edge.targetInput='receipt';
        }
    }
    graph.edges=JSON.stringify(edges);
    // Privileged actions accept only the original recorded event. Require explicit
    // wiring and one confirmation downstream of the committed CRM transaction.
    const wired = (target:string,source:string,output:string,input:string) => {
        const incoming=edges.filter(edge=>edge.target===target);
        return incoming.length===1 && incoming[0]?.source===source && incoming[0].sourceOutput===output && incoming[0].targetInput===input;
    };
    if (crm.length>1 || mail.length>1 ||
        (crm[0] && (!actions || !wired(crm[0].id,roots[0]!.id,'payload','inquiry'))) ||
        (mail[0] && (!crm[0] || !wired(mail[0].id,crm[0].id,'receipt','receipt')))) return 'needs_review';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
        const executors=authoringExecutors(async(input,init)=>{
                const headers=new Headers(init?.headers);
                if(repeatableHttp)headers.set('Idempotency-Key',event.submissionId);
                const response=await externalFetch(input,repeatableHttp?{...init,headers}:init);
                if (!response.ok) throw Error('inquiry_destination_failed');
                return response;
            }, controller);
        if (actions && crm[0]) {
            const node=crm[0];
            const datasource=(node.data?.inputs??node.inputs??[]).find(input=>input.name==='dataSource')?.value;
            executors.register({types:['inquiry_crm'],async execute(){
                if(typeof datasource!=='string'||!datasource)throw Error('inquiry_datasource_missing');
                const fresh=await actions.record(event.source.owner,datasource,event).catch(()=>{
                    console.warn('[frontbase] form_follow_up_failed', {stage:'crm',type});
                    throw Error('form_crm_failed');
                });
                return {receipt:fresh ? event.submissionId : null};
            }});
            executors.register({types:['inquiry_confirmation'],async execute(_node,input){
                const email=event.fields.email;
                // An unconfigured sender must leave the committed CRM record available for staff.
                if(!actions.confirm || type==='record.saved' || input.receipt!==event.submissionId || typeof email!=='string' ||
                    !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(email) || email.length>254 ||
                    (type==='inquiry.submitted' && event.fields.consent!==true))
                    throw Error('inquiry_confirmation_unavailable');
                await actions.confirm(email,event.submissionId,event.source.locale,type,event.appointment).catch(()=>{
                    console.warn('[frontbase] form_follow_up_failed', {stage:'confirmation',type});
                    throw Error('form_confirmation_failed');
                });
                return {accepted:true};
            }});
        }
        const source=event.source;
        const {appointment,documents,submissionId}=event;
        const fields=Object.fromEntries(formWorkflowFields(event.fieldDefinitions).flatMap(({name})=>Object.hasOwn(event.fields,name)?[[name,event.fields[name]]]:[]));
        const submission={type:event.type,submissionId,formId:source.formId,path:source.path,locale:source.locale,
            recordId:source.recordId??null,fields,appointment:appointment??null,
            documents:documents?.map(({field,details})=>({field,details}))??[]};
        // The typed executor closes over the recorded event. Manual runs never register it.
        executors.register({types:[formSubmittedTrigger],async execute(){
            return {...submission,payload:submission};
        }});
        const triggerInput = roots[0]!.type===formSubmittedTrigger?{}:
            event.type==='record.saved'?{record:event}:event.type==='application.submitted'?{application:event}:
                event.type==='appointment.booked'?{appointment:event}:{inquiry:event};
        const result = await executeWorkflow(event.submissionId, graph, triggerInput, {
            tenantSlug:event.source.owner, executors,
            settings:{log_level:'none',execution_timeout_ms:21000},
        });
        return result.status === 'completed' ? 'completed' : 'needs_review';
    } finally { clearTimeout(timer); controller.abort(); }
}
export function registerInquiryRoute(app:App, db:DbRunner, cipher:SecretCipher, now:()=>string,
    ownerFor:(request:Request)=>Promise<string|undefined>, phase2For:(owner:string)=>Phase2Store, externalFetch:ApiFetch,
    renderPublished:(owner:string,request:Request,inspect:PublishedInquiryIssuer)=>Promise<Response|null>, protection:FormProtection,
    actions?:InquiryActions, attachmentStorage?:AttachmentStorage) {
    const allowed=(request:Request,owner:string,operation:'submit'|'availability')=>
        allowFormRequest(db,owner,operation,Date.parse(now()),protection.visitor?.(request),protection.secret);
    app.use('/api/public/inquiries',async(c,next)=>{
        c.header('Cache-Control','no-store'); c.header('X-Robots-Tag','noindex');
        c.header('Referrer-Policy','no-referrer'); return next();
    });
    app.get('/api/public/inquiries/protection',async c=>{
        c.header('Cache-Control','no-store');
        const owner=await ownerFor(c.req.raw);
        if(!owner)return c.notFound();
        const bot=await protection.bot(owner);
        if(bot===null)return c.json({error:'verification_unavailable'},503);
        return c.json(bot?{siteKey:bot.siteKey}:{siteKey:null});
    });
    app.post('/api/public/inquiries/availability',bodyLimit({maxSize:12_000}),async c=>{
        c.header('Cache-Control','no-store');
        if(!sameAppOrigin(c.req.raw) || !canBookAppointments(db))return c.notFound();
        const owner=await ownerFor(c.req.raw);
        if(!owner)return c.notFound();
        if(!await allowed(c.req.raw,owner,'availability')){
            c.header('Retry-After','60');
            return c.json({error:'rate_limited'},429);
        }
        const value=await c.req.json().catch(()=>null);
        if(typeof value?.ticket!=='string' || typeof value.month!=='string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(value.month) ||
            typeof value.zone!=='string' || value.zone.length>80 || !isAppointmentZone(value.zone))
            return c.json({error:'invalid_calendar_view'},422);
        const time=Date.parse(now());
        const ticket=await openInquiryTicket(cipher,value.ticket,owner,time);
        if(!ticket)return c.notFound();
        const target=new URL(ticket.context.path,c.req.url);
        target.search=ticket.context.search;
        const expected=await publicationHash(ticket.context);
        let schedule:NonNullable<PublicFormDraft['fields'][number]['appointment']>|undefined;
        const page=await renderPublished(owner,new Request(target,{headers:{cookie:c.req.header('Cookie')??''}}),async(context,form)=>{
            if(form.submission?.kind==='appointment' && context.formId===ticket.context.formId &&
                await publicationHash(context)===expected && await publicationHash(form)===ticket.formHash)
                schedule=form.fields.find(field=>field.included!==false && field.appointment)?.appointment;
            return undefined;
        });
        if(!page?.ok || !schedule)return c.notFound();
        const [year,month]=value.month.split('-').map(Number);
        const start=Date.UTC(year,month-1,-1),end=Date.UTC(year,month,3);
        const edge=24*60*60_000;
        if(end<time || start>time+(schedule.horizon+2)*edge)return c.json({slots:[]});
        const busy=await appointmentConflicts(db,owner,schedule.resource,start-edge,end+edge);
        return c.json({slots:appointmentSlots(schedule,{start,end},time,busy).map(slot=>({start:slot.start,end:slot.end}))});
    });
    app.post('/api/public/inquiries',async(c,next)=>{
        if (!sameAppOrigin(c.req.raw)) return c.text('Submit from the original form.',403);
        const owner=await ownerFor(c.req.raw);
        if(!owner)return c.text('Form unavailable.',404);
        if(!await allowed(c.req.raw,owner,'submit')){
            c.header('Retry-After','60');
            return c.text('Please try again in a minute.',429);
        }
        c.set('publicFormOwner',owner);
        return next();
    },bodyLimit({maxSize:8*1024*1024}),async c=>{
        const encoding = c.req.header('content-type')?.split(';')[0];
        if (encoding !== 'application/x-www-form-urlencoded' && encoding !== 'multipart/form-data') return c.text('Unsupported form encoding.',415);
        const owner=c.get('publicFormOwner')!;
        const body = new URLSearchParams();
        const files = new Map<string,File[]>();
        let bytes=0;
        try {
            if (encoding === 'multipart/form-data') {
                for (const [key,value] of (await c.req.formData()).entries()) {
                    if (typeof value === 'string') body.append(key,value);
                    else if (value.name || value.size) {
                        bytes+=value.size;
                        const group=files.get(key)??[];
                        if(group.length>=12 || files.size>=24 && !files.has(key))return c.text('Too many documents.',422);
                        group.push(value as File);files.set(key,group);
                    }
                }
            } else {
                const text = await c.req.text();
                if(new TextEncoder().encode(text).length>48000)return c.text('Form too large.',413);
                new URLSearchParams(text).forEach((v,k)=>body.append(k,v));
            }
            if (body.toString().length>48000) return c.text('Form too large.',413);
        } catch { return c.text('Invalid form data.',400); }
        const tokens = body.getAll('_ticket');
        const at = now();
        const ticket = tokens.length === 1 && await openInquiryTicket(cipher,tokens[0]!,owner,Date.parse(at));
        if (!ticket) return c.text('Reopen the form and try again.',409);
        body.delete('_ticket');
        const ar=ticket.context.locale.startsWith('ar');
        const challenge=body.getAll('cf-turnstile-response');
        body.delete('cf-turnstile-response');
        const bot=await protection.bot(owner);
        const verify=protection.verify??verifyFormTurnstile;
        const verdict=bot===null?'unavailable':bot?await verify(bot.secret,challenge.length===1?challenge[0]!:'',new URL(c.req.url).hostname):'valid';
        if(verdict==='unavailable')return c.text(ar?'التحقق الأمني غير متاح مؤقتًا.':'Security verification is temporarily unavailable.',503);
        if(verdict!=='valid')return c.text(ar?'أعد التحقق الأمني ثم حاول الإرسال مجددًا.':'Complete the security check and try again.',422);
        const target = new URL(ticket.context.path,c.req.url);
        if (target.origin !== new URL(c.req.url).origin || target.search || target.hash) return c.text('Form unavailable.',404);
        target.search=ticket.context.search;
        let matched:PublicFormDraft | undefined;
        let options:FormChoiceOptions | undefined;
        const expected = await publicationHash(ticket.context);
        const headers=new Headers();
        const cookie=c.req.header('Cookie');
        if (cookie) headers.set('Cookie',cookie);
        const page = await renderPublished(owner,new Request(target,{headers}),async(context,form,choices)=>{
            if (context.formId === ticket.context.formId && await publicationHash(context) === expected && await publicationHash(form) === ticket.formHash) { matched=form; options=choices; }
            return undefined;
        });
        if (!page?.ok || !matched?.submission) return c.text('This form has changed. Reopen it and try again.',409);
        const kind=matched.submission.kind;
        if(kind==='inquiry' && bytes>1024*1024)return c.text('Form too large.',413);
        if(kind==='application' && (ticket.context.collection!=='programs' || !ticket.context.recordId))
            return c.text('Application program unavailable.',409);
        const zones=body.getAll('_zone');body.delete('_zone');
        if(zones.length && (kind!=='appointment'||zones.length!==1||zones[0]!.length>80||!isAppointmentZone(zones[0]!)))
            return c.text('Invalid time zone.',422);
        if (matched.submission.spamTrap !== false) {
            if (body.getAll('_fb_optional').some(value=>value.trim())) return c.text('Form unavailable.',422);
            body.delete('_fb_optional');
        }
        const targetRecord=matched.recordTarget;
        if(targetRecord && (!actions?.writeRecord || !await actions.canWriteRecord?.(owner,c.req.raw)))return c.text('Sign in as an administrator to save this record.',403);
        let attachments:Awaited<ReturnType<typeof prepareAttachments>>;
        try { attachments=await prepareAttachments(matched,body,files,owner,ticket.id); }
        catch { return c.text(ticket.context.locale.startsWith('ar')?'تحقق من نوع الملف وحجمه.':'Check the attachment type and size.',422); }
        if(attachments.length && (!attachmentStorage || !protection.scanFor))return c.text(ar?'فحص المستندات غير متاح مؤقتًا.':'Document scanning is temporarily unavailable.',503);
        const changed=targetRecord?.mode==='edit'?new Set(body.getAll('_changed')):undefined;
        if(changed){
            body.delete('_changed');
            if(!changed.size || [...changed].some(name=>!matched!.fields.some(f=>f.included!==false && f.name===name)))
                return c.text('Choose a field to edit before saving.',422);
        }
        const fields = readInquiryFields(matched,body,options);
        if (!fields) return c.text(ar?'تحقق من الحقول وحاول مرة أخرى.':'Check the form fields and try again.',422);
        if(changed){
            for(const field of matched.fields)if(!changed.has(field.name)){
                delete fields[field.name];
                if(field.other)delete fields[field.name+'_other'];
            }
            if(!Object.keys(fields).length || attachments.some(file=>!changed.has(file.field.name)))return c.text('No changed fields.',422);
        }
        const bookingField=matched.fields.find(field=>field.included!==false && field.appointment);
        const schedule=bookingField?.appointment;
        let slot:AppointmentSlot|undefined;
        const visitorZone=zones[0]??schedule?.timeZone??'UTC';
        const unavailable=()=>{
            c.header('X-Frontbase-Booking','slot_unavailable');
            return c.text(ar?'هذا الموعد لم يعد متاحًا. اختر وقتًا آخر.':'That time is no longer available. Choose another time.',409);
        };
        if(schedule && bookingField){
            if(!canBookAppointments(db) || attachments.length)return c.text('Booking unavailable.',503);
            const start=Date.parse(String(fields[bookingField.name]));
            const [existing]=await db.query('SELECT starts_at,ends_at,busy_start,busy_end,resource_key FROM appointments WHERE tenant_slug=? AND id=?',[owner,ticket.id]);
            if(existing && (Number(existing.starts_at)!==start || existing.resource_key!==schedule.resource))
                return c.text('This form was already submitted with different values.',409);
            slot=existing?{start,end:Number(existing.ends_at),busyStart:Number(existing.busy_start),busyEnd:Number(existing.busy_end)}:
                appointmentSlots(schedule,{start,end:start+1},Date.parse(at))[0];
            if(!slot)return unavailable();
        }
        const documents=attachments.flatMap(file=>file.details?[{field:file.field.name,hash:file.hash,details:file.details}]:[]);
        const event:InquiryEvent = {type:targetRecord?'record.saved':kind==='application'?'application.submitted':
            kind==='appointment'?'appointment.booked':'inquiry.submitted',submissionId:ticket.id,source:ticket.context,fields,
            fieldDefinitions:matched.fields,workflow:matched.submission.workflow,...(targetRecord && {recordTarget:targetRecord}),
            ...(documents.length && {documents}),
            ...(slot && schedule && {appointment:{start:slot.start,end:slot.end,zone:visitorZone,resource:schedule.resource}})};
        const encrypted = await cipher.encrypt(JSON.stringify(event));
        if (!cipher.isEncrypted(encrypted)) return c.text('Form unavailable.',503);
        const digest = await publicationHash([ticket.id,fields,...(documents.length?[documents]:[]),...(event.appointment?[event.appointment]:[])]);
        const expires = new Date(Date.parse(at)+30*86400000).toISOString();
        await db.exec('DELETE FROM public_inquiries WHERE tenant_slug=? AND expires_at <= ?',[owner,at]);
        const ready=event.workflow?'pending':'recorded';
        const afterFiles=targetRecord?'awaiting_record':kind==='application'?'awaiting_application':ready;
        const findReceipt=async()=>(await db.query('SELECT payload_hash,workflow_status FROM public_inquiries WHERE tenant_slug=? AND id=?',[owner,ticket.id]))[0];
        const saveReceipt=async()=>{
            await db.exec(`INSERT INTO public_inquiries (tenant_slug,id,form_id,payload_hash,encrypted_payload,workflow_status,created_at,expires_at)
                VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(tenant_slug,id) DO NOTHING`,
                [owner,ticket.id,ticket.context.formId,digest,encrypted,attachments.length?'awaiting_files':afterFiles,at,expires]);
            return findReceipt();
        };
        const changedSubmission=()=>c.text('This form was already submitted with different values.',409);
        let receipt:Awaited<ReturnType<typeof findReceipt>>;
        if(slot && schedule){
            const booked=await bookAppointment(db,{owner,id:ticket.id,formId:ticket.context.formId,schedule,slot,zone:visitorZone,
                digest,encrypted,status:ready,at,expires});
            if(booked==='slot_unavailable')return unavailable();
            if(booked==='submission_changed')return changedSubmission();
            receipt=await findReceipt();
        } else receipt=attachments.length?await findReceipt():await saveReceipt();
        if(receipt && receipt.payload_hash!==digest)return changedSubmission();
        if(attachments.length && (!receipt || receipt.workflow_status==='awaiting_files')){
            let released:boolean;
            try {
                released=await storeAttachments(attachments,owner,ticket.id,c.req.raw,attachmentStorage!,cipher,protection.scanFor!,async()=>{
                    receipt=await saveReceipt();
                    return receipt?.payload_hash===digest && receipt.workflow_status==='awaiting_files';
                });
            }
            catch(error) {
                if(error instanceof Error && error.message==='attachment_rejected')
                    return c.text(ar?'تعذّر قبول أحد المستندات. اختر ملفات أخرى.':'A document was rejected. Choose different files.',422);
                return c.text(ar?'تعذّر فحص المستندات. أعد محاولة الإرسال.':'Document scanning is temporarily unavailable. Retry the same submission.',503);
            }
            if(released)await db.exec("UPDATE public_inquiries SET workflow_status=? WHERE tenant_slug=? AND id=? AND workflow_status='awaiting_files'",[afterFiles,owner,ticket.id]);
        }
        if(receipt?.payload_hash!==digest)return changedSubmission();
        if(targetRecord && (receipt.workflow_status==='awaiting_record' || receipt.workflow_status==='awaiting_files')) {
            try { await actions!.writeRecord!(targetRecord,fields,ticket.context,ticket.id,digest); }
            catch { return c.text('Record save unconfirmed. Retry the same form or check its record mapping and unique key.',409); }
            await db.exec("UPDATE public_inquiries SET workflow_status=? WHERE tenant_slug=? AND id=? AND workflow_status='awaiting_record'",[ready,owner,ticket.id]);
        }
        if(kind==='application' && (receipt.workflow_status==='awaiting_application' || receipt.workflow_status==='awaiting_files')){
            await db.exec(`INSERT INTO applications (tenant_slug,id,form_id,encrypted_payload,created_at)
                VALUES (?,?,?,?,?) ON CONFLICT(tenant_slug,id) DO NOTHING`,[owner,ticket.id,ticket.context.formId,encrypted,at]);
            await db.exec("UPDATE public_inquiries SET workflow_status=? WHERE tenant_slug=? AND id=? AND workflow_status='awaiting_application'",[ready,owner,ticket.id]);
        }
        // A lost response or a second concurrent request cannot dispatch a second time.
        const lease=targetRecord?'processing:'+at:'processing';
        if (event.workflow && await db.exec("UPDATE public_inquiries SET workflow_status=? WHERE tenant_slug=? AND id=? AND workflow_status='pending'",[lease,owner,ticket.id]) === 1) {
            const workflow=event.workflow;
            const dispatch = async () => {
                const status = await deliverInquiry(phase2For(owner),event,externalFetch,actions).catch(()=>'needs_review');
                await db.exec('UPDATE public_inquiries SET workflow_status=? WHERE tenant_slug=? AND id=? AND workflow_status=?',[status,owner,ticket.id,lease]);
                // Terminal history cannot be replayed by the general workflow recovery runner.
                await db.exec(`INSERT INTO workflow_executions
                    (id,tenant_slug,workflow_id,status,trigger,input,result,error,started_at,ended_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?)`,[ticket.id,owner,workflow.id,status==='completed'?'completed':'error',
                    event.type,JSON.stringify({submissionId:ticket.id,versionId:workflow.versionId}),null,
                    status==='completed'?null:'inquiry_follow_up_needs_review',at,now()]).catch(()=>{
                        console.warn('[frontbase] inquiry workflow history unavailable');
                    });
            };
            // Workers extend the request lifetime. Hosts without this facility
            // finish follow-up before returning, so a serverless exit cannot drop it.
            let ctx: {waitUntil(promise:Promise<unknown>):void} | undefined;
            try { ctx=c.executionCtx; } catch { /* Node request without execution context */ }
            if (ctx?.waitUntil) ctx.waitUntil(dispatch()); else await dispatch();
        }
        const message=matched.submission.receiptMessage ?? (targetRecord?'Record saved.':kind==='application'
            ?(ar?'تم استلام طلبك.':'Your application has been received.')
            :kind==='appointment'?(ar?'تم تأكيد موعدك.':'Your appointment is confirmed.'):'Thank you. Your inquiry has been received.');
        // A successful durable receipt can be counted once by the consented
        // client. No claim about CRM delivery, and no signal for record edits.
        if(!targetRecord){
            const result=kind==='appointment'?'booking_confirmed':'generate_lead';
            await attributeReceipt(db,owner,c.req.raw,protection.secret,ticket.id,kind,at).catch(()=>console.warn('Attribution unavailable'));
            c.header('X-Frontbase-Outcome',result+'.'+await publicationHash(['outcome-v1',owner,ticket.id]));
        }
        return c.text(kind==='inquiry'?message:message+' · '+ticket.id,200);
    });
}
export function registerInquiryInbox(app:App,db:DbRunner,cipher:SecretCipher,now:()=>string,
    reconcile?:(owner:string,event:InquiryEvent,replay:boolean)=>Promise<string>, attachmentStorage?:AttachmentStorage,writeRecord?:InquiryActions['writeRecord'],scanFor?:AttachmentScannerFor) {
    const admin=requireRole('owner','admin','tenant_admin','master_admin','master_admin_root');
    app.get('/api/project/appointments/',admin,async c=>{
        c.header('Cache-Control','no-store');
        const owner=c.get('tenant');
        const from=c.req.query('from')?Date.parse(c.req.query('from')!):Date.parse(now());
        if(!Number.isFinite(from))return c.json({error:'invalid_date'},422);
        const resource=c.req.query('resource');
        const rows=await db.query(`SELECT id,resource_key,starts_at,ends_at,visitor_zone,schedule_zone,status,encrypted_payload
            FROM appointments WHERE tenant_slug=? AND ends_at>?`+(resource?' AND resource_key=?':'')+' ORDER BY starts_at LIMIT 100',
            resource?[owner,from,resource]:[owner,from]);
        return c.json({appointments:await Promise.all(rows.map(async ({encrypted_payload,...row})=>({
            ...row, ...(encrypted_payload ? {booking:JSON.parse(await cipher.decrypt(String(encrypted_payload)))} : {}),
        })))});
    });
    app.post('/api/project/appointments/block/',admin,bodyLimit({maxSize:4096}),async c=>{
        if(!sameAppOrigin(c.req.raw) || !canBookAppointments(db))return c.notFound();
        const data=await c.req.json().catch(()=>null);
        const start=Date.parse(data?.start??''),end=Date.parse(data?.end??'');
        if(typeof data?.resource!=='string' || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(data.resource) ||
            !Number.isFinite(start+end) || start>=end || end-start>31*86400000)
            return c.json({error:'invalid_block'},422);
        const id=await blockAppointment(db,c.get('tenant'),data.resource,{start,end},now());
        return id?c.json({id},201):c.json({error:'block_conflicts_with_appointment'},409);
    });
    app.post('/api/project/appointments/:id/cancel/',admin,async c=>{
        if(!sameAppOrigin(c.req.raw) || !canBookAppointments(db))return c.notFound();
        return await cancelAppointment(db,c.get('tenant'),c.req.param('id'))?c.json({status:'cancelled'}):c.notFound();
    });
    app.post('/api/project/appointments/:id/reschedule/',admin,bodyLimit({maxSize:4096}),async c=>{
        if(!sameAppOrigin(c.req.raw) || !canBookAppointments(db))return c.notFound();
        const data=await c.req.json().catch(()=>null);
        const start=Date.parse(data?.start??''),expected=Date.parse(data?.expected??'');
        if(!Number.isFinite(start+expected)||start<Date.parse(now())||start===expected)return c.json({error:'invalid_time'},422);
        const result=await moveAppointment(db,c.get('tenant'),c.req.param('id'),start,expected);
        return result==='moved'?c.json({status:'confirmed'}):result==='missing'?c.notFound():c.json({error:'appointment_changed_or_conflict'},409);
    });
    app.get('/api/project/applications/',admin,async c=>{
        c.header('Cache-Control','no-store');
        const owner=c.get('tenant'), form=c.req.query('form');
        const rows=await db.query('SELECT id,created_at,encrypted_payload FROM applications WHERE tenant_slug=?'+
            (form?' AND form_id=?':'')+' ORDER BY created_at DESC,id DESC LIMIT 50',form?[owner,form]:[owner]);
        return c.json({applications:await Promise.all(rows.map(async row=>({
            id:row.id,createdAt:row.created_at,application:JSON.parse(await cipher.decrypt(String(row.encrypted_payload))),
        })))});
    });
    if(attachmentStorage) app.get('/api/project/applications/:id/documents/:index/',admin,async c=>{
        const owner=c.get('tenant'),id=c.req.param('id'),index=c.req.param('index');
        if(!/^\d{1,3}$/.test(index))return c.notFound();
        const [row]=await db.query('SELECT encrypted_payload FROM applications WHERE tenant_slug=? AND id=?',[owner,id]);
        try{
            if(!row)return c.notFound();
            const event:InquiryEvent=JSON.parse(await cipher.decrypt(String(row.encrypted_payload)));
            const document=event.documents?.[Number(index)];
            const field=event.fieldDefinitions.find(item=>item.name===document?.field && item.upload);
            if(!field || !document || event.source.owner!==owner || event.submissionId!==id)return c.notFound();
            return await downloadAttachment(field,document.hash,owner,id,c.req.raw,attachmentStorage,cipher,scanFor);
        }catch{return c.notFound();}
    });
    if(attachmentStorage) app.get('/api/inquiries/:id/attachments/:field',admin,async c=>{
        const owner=c.get('tenant'),id=c.req.param('id');
        const [row]=await db.query("SELECT encrypted_payload FROM public_inquiries WHERE tenant_slug=? AND id=? AND expires_at>? AND workflow_status<>'awaiting_files'",[owner,id,now()]);
        try {
            if(!row)return c.notFound();
            const event:InquiryEvent=JSON.parse(await cipher.decrypt(String(row.encrypted_payload)));
            const field=event.fieldDefinitions.find(f=>f.name===c.req.param('field') && f.upload);
            if(!field || event.source.owner!==owner || event.submissionId!==id)return c.notFound();
            return await downloadAttachment(field,String(event.fields[field.name]),owner,id,c.req.raw,attachmentStorage,cipher,scanFor);
        } catch { return c.notFound(); }
    });
    if(reconcile)app.post('/api/inquiries/:id/reconcile',admin,async c=>{
        c.header('Cache-Control','no-store');
        if(!sameAppOrigin(c.req.raw))return c.json({error:'origin_required'},403);
        const owner=c.get('tenant'),id=c.req.param('id'),at=now();
        const [row]=await db.query("SELECT encrypted_payload,workflow_status,payload_hash FROM public_inquiries WHERE tenant_slug=? AND id=? AND expires_at>?",[owner,id,at]);
        if(!row)return c.json({error:'inquiry_unavailable'},404);
        const event=JSON.parse(await cipher.decrypt(String(row.encrypted_payload))) as InquiryEvent;
        if(event.source.owner!==owner||event.submissionId!==id)return c.json({error:'inquiry_unavailable'},409);
        let previous=String(row.workflow_status);
        if(previous==='awaiting_record' && event.type==='record.saved' && event.recordTarget && writeRecord){
            try{await writeRecord(event.recordTarget,event.fields,event.source,id,String(row.payload_hash));}
            catch{return c.json({error:'record_save_unconfirmed'},409);}
            previous=event.workflow?'pending':'recorded';
            const changed=await db.exec("UPDATE public_inquiries SET workflow_status=? WHERE tenant_slug=? AND id=? AND workflow_status='awaiting_record'",[previous,owner,id]);
            if(!changed)return c.json({error:'receipt_changed'},409);
            if(!event.workflow)return c.json({status:previous});
        }
        if(!event.workflow)return c.json({error:'follow_up_unavailable'},409);
        const expired=previous.startsWith('processing:') && Date.parse(at)-Date.parse(previous.slice(11))>60000;
        if(previous!=='needs_review' && !(event.type==='record.saved' && (previous==='pending' || expired)))return c.json({error:'follow_up_unavailable'},409);
        const lease=event.type==='record.saved'?'processing:'+at:'processing';
        const claimed=await db.exec("UPDATE public_inquiries SET workflow_status=? WHERE tenant_slug=? AND id=? AND workflow_status=? AND expires_at>?",[lease,owner,id,previous,at]);
        if(claimed!==1)return c.json({error:'inquiry_changed'},409);
        const status=await reconcile(owner,event,previous!=='pending').catch(()=>'needs_review');
        await db.exec('UPDATE public_inquiries SET workflow_status=? WHERE tenant_slug=? AND id=? AND workflow_status=?',[status,owner,id,lease]);
        if(status==='completed')await db.exec("UPDATE workflow_executions SET status='completed',error=null,ended_at=? WHERE tenant_slug=? AND id=? AND trigger=?",[now(),owner,id,event.type]);
        return c.json({status});
    });
    app.get('/api/inquiries',requireRole('owner','admin','tenant_admin','master_admin','master_admin_root'),async c=>{
        c.header('Cache-Control','no-store');
        const owner=c.get('tenant'), at=now();
        await db.exec('DELETE FROM public_inquiries WHERE tenant_slug=? AND expires_at<=?',[owner,at]);
        const formId=c.req.query('form');
        const rows=await db.query('SELECT id,encrypted_payload,workflow_status,created_at FROM public_inquiries WHERE tenant_slug=? AND expires_at>?'
            +(formId?' AND form_id=?':'')+' ORDER BY created_at DESC,id DESC LIMIT 50',formId?[owner,at,formId]:[owner,at]);
        return c.json({inquiries:await Promise.all(rows.map(async row=>({
            id:row.id,createdAt:row.created_at,status:row.workflow_status,inquiry:JSON.parse(await cipher.decrypt(String(row.encrypted_payload))),
        })))});
    });
}
