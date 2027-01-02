import {kitName,modules,moduleAccess,staffMetrics} from './modules.js';
import {workspaceManager,resolveCloudProject} from '../../db/cloud-projects.js';
import {mountBoard,product,linkedUpdate} from './board.js';
import type {Context,Hono} from 'hono';
import {bodyLimit} from 'hono/body-limit';
import {z} from 'zod';
import type {ConsoleAuthVars} from '../../mw/auth.js';
import {sameAppOrigin} from '../routes/app-users.js';
import {publicationHash} from '../publication-hash.js';
import {allowFormRequest} from '../form-protection.js';
import {Records,Problem,getTicket,newTicket,changeTicket,projectTicket,states,requireStaff,missing,type Actor,type Ticket} from './records.js';

type Env={Variables:ConsoleAuthVars};
type App=Hono<Env>;
type C=Context<Env>;
const id=z.string().regex(/^[a-f0-9-]{20,64}$/);
const body=z.string().trim().min(1).max(4000);
const create=z.object({request:z.string().uuid(),title:z.string().trim().min(1).max(120),
    category:z.enum(['Bug','Feature','Account','Question']),source:z.enum(['Portal','Workspace Agent']),body,
    consent:z.literal(true),diagnostics:z.string().trim().max(8000).optional()}).strict();
const update=z.object({id,version:z.number().int().positive(),action:z.enum(['reply','note','route','reopen','notify','revoke']),
    body:body.optional(),state:z.enum(states).optional(),priority:z.enum(['Low','Normal','High','Urgent']).optional(),
    assignee:z.string().trim().max(80).optional(),tags:z.string().max(160).optional(),card:id.optional(),
    issue:z.number().int().positive().optional(),duplicate:id.optional()}).strict();
const message=z.object({kit:kitName.optional(),op:z.string().max(40),input:z.unknown().optional()}).strict();
type Pass={email:string;until:number;used:boolean};
async function guestIdentity(store:Records,c:C,op:string,input:unknown,secret:string){
    const time=Date.parse(store.now());
    if(op==='code'){
        if(!store.mail)throw new Problem('Email verification unavailable',503);
        const email=z.string().trim().email().max(254).parse(input).toLowerCase();
        if(!await allowFormRequest(store.db,'support-code','submit',time,email,secret))throw new Problem('Try again later',429);
        const code=crypto.randomUUID();
        await store.db.exec("DELETE FROM support_records WHERE tenant_slug=? AND kind IN ('proof','session') AND modified<?",
            [store.partition,new Date(time-1800000).toISOString()]);
        const key=await publicationHash([secret,'code',code]);
        await store.put('proof',{id:key,owner:key,version:0,data:{email,until:time+600000,used:false}});
        const text='Support verification code (10 minutes): '+code+'. Only enter this in the portal you opened.';
        await store.mail({to:email,subject:'Support verification',text,html:'<p>'+text+'</p>'});
        return {sent:true};
    }
    const verify=op==='verify';
    const token=z.string().uuid().parse(verify?input:c.req.header('X-Support-Session'));
    const key=await publicationHash([secret,verify?'code':'session',token]);
    const pass=await store.find<Pass>(verify?'proof':'session',key);
    if(!pass||pass.data.until<=time||pass.data.used)throw new Problem('Verify your email again',403);
    if(verify){
        pass.data.used=true;
        await store.put('proof',pass);
        const session=crypto.randomUUID();
        const next=await publicationHash([secret,'session',session]);
        await store.put('session',{id:next,owner:next,version:0,data:{email:pass.data.email,until:time+1800000,used:false}});
        return {session};
    }
    const email=pass.data.email;
    return {key:await publicationHash([secret,'guest',email]),email,scope:'guest',staff:false,guest:true};
}
async function identity(c:C,secret:string,cloud:boolean):Promise<Actor>{
    const p=c.get('principal'),scope=c.get('tenant');
    const u=p?.user as {id?:string;sub?:string;role?:string;email?:string;impersonated?:boolean}|undefined;
    const user=u?.id||u?.sub;
    if(!scope||!user||!p?.tenant||u?.impersonated)throw missing();
    const staff=scope==='_root'&&p.tenant==='_root'&&(u?.role==='master_admin'||(!cloud&&u?.role==='owner'));
    const email=z.string().email().safeParse(u?.email);
    return {key:await publicationHash([secret,'actor',scope,user]),scope,staff,email:email.success?email.data:undefined};
}
async function ticketRequest(store:Records,actor:Actor,op:string,input:unknown){
    const inbox=op.startsWith('staff.');
    if(inbox)requireStaff(actor);
    switch(op){
        case 'staff.metrics':case 'staff.export':return staffMetrics(store,actor,op==='staff.export');
        case 'new':return projectTicket(await newTicket(store,actor,create.parse(input)),false,store.now());
        case 'mine':case 'staff.list':{
            const offset=z.number().int().min(0).default(0).parse(input);
            const rows=await store.list<Ticket>('ticket',inbox?undefined:actor.key,50,offset);
            return {staff:actor.staff,me:actor.key.slice(0,10),tickets:rows.map(row=>{
                const {state,category,opened,title,assignee,tags,priority,firstReply,resolved}=row.data;
                return {id:row.id,state,category,opened,title,...(inbox?{assignee,tags,priority,firstReply,resolved}:{})};
            })};
        }
        case 'read':case 'staff.read':{
            const row=await getTicket(store,actor,id.parse(input),inbox);
            const ticket=projectTicket(row,inbox,store.now());
            if(inbox||!row.data.card)return ticket;
            return {...ticket,update:await linkedUpdate(store,row.data.card)};
        }
        case 'change':case 'staff.change':return projectTicket(await changeTicket(store,actor,update.parse(input),inbox),inbox,store.now());
        default:return product(store,actor,op,input);
    }
}
type Options={receiptKey?:string;secret:string;cloud:boolean;visitor?:(req:Request)=>string|undefined};
function handler(store:Records,options:Options,guest:boolean){
    return async(c:C)=>{
        c.header('Cache-Control','private, no-store');
        if(!sameAppOrigin(c.req.raw)||!c.req.header('content-type')?.startsWith('application/json'))return c.json({detail:'Invalid origin or content type'},403);
        try{
            const {op,input,kit}=message.parse(await c.req.json().catch(()=>null));
            if(guest&&!await allowFormRequest(store.db,'support-portal','submit',Date.parse(store.now()),options.visitor?.(c.req.raw),options.secret))
                throw new Problem('Try again later',429);
            const actor=guest?await guestIdentity(store,c,op,input,options.secret):await identity(c,options.secret,options.cloud);
            if(!actor.key)return c.json(actor);
            if(guest&& !['new','mine','read','change'].includes(op))throw missing();
            if(['new','comment','react'].includes(op)&&!await allowFormRequest(store.db,'support-new','submit',Date.parse(store.now()),actor.key,options.secret))
                throw new Problem('Try again later',429);
            const role=(c.get('principal')?.user as {role?:string}|undefined)?.role;
            let manager=!guest&&workspaceManager(role);
            if(!guest&&options.cloud&&(kit||op==='install'||op==='modules')){
                const project=await resolveCloudProject(store.db,c.get('principal'),c.req.header('X-Project-Id'));
                if(!project||project.namespace!==actor.scope)throw missing();
                manager=workspaceManager(project.role);
            }
            if(!guest&&(op==='install'||op==='modules'))return c.json(await modules(store,actor,manager,op,input));
            if(kit){
                if(guest)throw missing();
                const local=await moduleAccess(store,actor,manager,kit,op,input);
                return c.json(await ticketRequest(local,{...actor,staff:manager},op,input));
            }
            return c.json(await ticketRequest(store,actor,op,input));
        }catch(error){
            if(error instanceof Problem)return c.json({detail:error.message},error.status);
            if(error instanceof z.ZodError)return c.json({detail:'Check the submitted fields.'},400);
            return c.json({detail:'Support unavailable. Check your inbox before retrying.'},503);
        }
    };
}
export function registerGuestSupport(app:App,store:Records,options:Options){
    mountBoard(app,store,options.receiptKey);
    if(options.cloud)app.get('/api/public/support/status',c=>{
        c.header('Cache-Control','no-store');
        return c.json({email:!!store.mail});
    });
    if(options.cloud&&store.mail)app.post('/api/public/support/access',bodyLimit({maxSize:65536}),handler(store,options,true));
}
export function registerSupport(app:App,store:Records,options:Options){
    app.post('/api/support',bodyLimit({maxSize:65536}),handler(store,options,false));
}
