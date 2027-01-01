import type {Hono} from 'hono';
import {bodyLimit} from 'hono/body-limit';
import {hashPassword,type DbRunner} from '@frontbase/edge-infra';
import {z} from 'zod';
import type {ConsoleAuthVars} from '../../mw/auth.js';
import {UserStore} from '../../db/users.js';
import {PagesStore} from '../pages-store.js';
import {SiteConfigurationStore} from '../site-configuration-store.js';
import {privatePagesBlocked,type PlanLimits} from '../plans/gates.js';
import {teamActivationUrl,type TeamMail} from '../email/transactional.js';
import {teamGrants} from '../team-policy.js';

type App=Hono<{Variables:ConsoleAuthVars}>;
const email=z.string().trim().email().max(254).transform(s=>s.toLowerCase());
const role=z.string().max(24).refine(r=>r==='admin'||!!teamGrants(r));
const invite=z.object({email,role,method:z.enum(['link','code','email'])}).strict();
const activation=z.object({email,code:z.string().regex(/^[rd][a-f0-9]{32}$/),password:z.string().min(12).max(128)}).strict();
const member=z.object({id:z.string().regex(/^tm-[a-f0-9-]{36}$/),role:role.nullable()}).strict();
const pending=z.object({...invite.shape,id:member.shape.id,expiresAt:z.string().datetime(),digest:z.string().length(64)}).strict();
const prefix='team:invite:';
const hex=(bytes:Uint8Array)=>Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
const digest=async(value:string)=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
const managed=(u:{id:string;role:string})=>member.shape.id.safeParse(u.id).success && role.safeParse(u.role).success;
const bad={detail:'The activation details are invalid or expired.'};
const conflict={detail:'This address already has access or a pending invitation.'};
const keyFor=async(address:string)=>prefix+await digest(address);

export function publicActivation(app:App,db:DbRunner,now:()=>string,teamOrigin?:string,adminOrigin?:string) {
    // Keep outstanding links on the original dashboard host redeemable.
    const allowed=[teamOrigin,adminOrigin].map(teamActivationUrl).filter(Boolean);
    app.use('/api/team/*',bodyLimit({maxSize:4096,onError:c=>c.json({detail:'Request too large.'},413)}));
    app.use('/api/team/*',async(c,next)=>{
        c.header('Cache-Control','private, no-store');
        if(c.req.method!=='GET'&&(c.req.header('origin')!==new URL(c.req.url).origin ||
            c.req.header('sec-fetch-site')==='cross-site'||c.req.header('content-type')?.split(';')[0]!=='application/json'))
            return c.json({detail:'Use the dashboard on this site.'},403);
        await next();
    });
    // A link is a bearer credential. Only a matching, live reservation can
    // disclose an address. Manual codes still require the owner-supplied email.
    app.post('/api/team/invitation',async c=>{
        if((teamOrigin!==undefined||adminOrigin!==undefined)&&
            !allowed.includes(new URL(c.req.url).origin+'/frontbase-admin/activate-team'))
            return c.json(bad,403);
        const input=activation.pick({code:true}).strict().safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return c.json(bad,400);
        const {code}=input.data;
        const tenant=code.startsWith('r')?'_root':'_default';
        const proof=await digest(code);
        const [row]=await db.query('SELECT key,value FROM settings WHERE tenant_slug=? AND key LIKE ? AND value LIKE ? LIMIT 1',
            [tenant,prefix+'%','%'+proof+'%']);
        if(!row)return c.json(bad,400);
        const item=pending.parse(JSON.parse(String(row.value)));
        if(item.digest!==proof||item.method==='code'||row.key!==await keyFor(item.email))return c.json(bad,400);
        if(Date.parse(item.expiresAt)<=Date.parse(now()))return c.json(bad,410);
        if((await db.query('SELECT id FROM users WHERE LOWER(email)=?',[item.email])).length)return c.json(bad,400);
        return c.json({email:item.email,expiresAt:item.expiresAt});
    });
    app.post('/api/team/activate',async c=>{
        if((teamOrigin!==undefined||adminOrigin!==undefined)&&
            !allowed.includes(new URL(c.req.url).origin+'/frontbase-admin/activate-team'))
            return c.json({detail:'Use the activation address from your invitation.'},403);
        const input=activation.safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return c.json(bad,400);
        const {email:address,code,password}=input.data;
        const tenant=code.startsWith('r')?'_root':'_default';
        const key=await keyFor(address);
        const [row]=await db.query('SELECT value FROM settings WHERE tenant_slug=? AND key=?',[tenant,key]);
        const proof=await digest(code);
        if(!row)return c.json(bad,400);
        const item=pending.parse(JSON.parse(String(row.value)));
        if(item.email!==address||item.digest!==proof||Date.parse(item.expiresAt)<=Date.parse(now()))return c.json(bad,400);
        const passwordHash=await hashPassword(password);
        const stamp=now();
        if(Date.parse(item.expiresAt)<=Date.parse(stamp))return c.json(bad,400);
        // Recheck the exact reservation at insert time. Revocation, replacement and
        // simultaneous redemption cannot turn the same invitation into two users.
        const changed=await db.exec(
            'INSERT INTO users (id,email,password_hash,role,tenant_slug,created_at) '+
            'SELECT ?,?,?,?,?,? FROM settings WHERE tenant_slug=? AND key=? AND value=? '+
            'AND NOT EXISTS (SELECT 1 FROM users WHERE LOWER(email)=?) ON CONFLICT DO NOTHING',
            [item.id,address,passwordHash,item.role,tenant,stamp,tenant,key,row.value,address]);
        if(changed!==1)return c.json(bad,400);
        await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key=? AND value=?',[tenant,key,row.value]);
        return c.json({success:true},201);
    });
}

export function registerLocalTeam(app:App,db:DbRunner,now:()=>string,limits:(tenant:string)=>Promise<PlanLimits|null>,
    teamOrigin?:string, transport?:TeamMail){
    const activationUrl=teamActivationUrl(teamOrigin);
    const mail={
        provider:transport?.provider??'none',
        state:transport?.status==='configured'?(activationUrl&&transport.send?'ready':'invalid'):transport?.status??'unconfigured'
    };
    const reservations=async(tenant:string)=>{
        const rows=await db.query('SELECT key,value FROM settings WHERE tenant_slug=? AND key LIKE ?',[tenant,prefix+'%']);
        return rows.map(row=>({row,item:pending.parse(JSON.parse(String(row.value)))}));
    };
    app.get('/api/team/access',c=>c.json({grants:teamGrants((c.get('principal').user as {role?:string}).role)}));
    app.get('/api/team/pages',async c=>{
        const tenant=c.get('tenant');
        const pages=await new PagesStore(db,tenant).list();
        const config=await new SiteConfigurationStore(db,tenant).get();
        return c.json({pages:pages.map(({id,name,slug})=>({id,name,slug})),revision:config?.revision??null});
    });
    app.post('/api/team/pages',async c=>{
        const tenant=c.get('tenant');
        const input=z.object({name:z.string().trim().min(1).max(120),slug:z.string().regex(/^[a-z0-9][a-z0-9-]{0,99}$/)}).strict()
            .safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return c.json({detail:'Enter a name and a lowercase slug.'},422);
        if(privatePagesBlocked(await limits(tenant)))return c.json({detail:'Private drafts are unavailable.'},403);
        const store=new PagesStore(db,tenant);
        if(await store.getBySlug(input.data.slug))return c.json({detail:'This slug is taken.'},409);
        const page=await store.create({...input.data,isPublic:false},crypto.randomUUID(),now());
        return c.json({id:page.id},201);
    });
    app.use('/api/team',async(c,next)=>{c.header('Cache-Control','private, no-store');await next();});
    const owner=(tenant:string,user:unknown)=>['_root','_default'].includes(tenant) &&
        ['master_admin','owner'].includes((user as {role?:string})?.role??'');
    app.get('/api/team',async c=>{
        const tenant=c.get('tenant');
        if(!owner(tenant,c.get('principal').user))return c.json({detail:'Owner access required.'},403);
        const members=await new UserStore(db,tenant).listUsers();
        const items=await reservations(tenant);
        return c.json({activationUrl:teamOrigin===undefined?undefined:activationUrl??'',mail,members:members.map(u=>({...u,managed:managed(u)})),
            pending:items.filter(({item})=>Date.parse(item.expiresAt)>Date.parse(now())).map(({item:{id,email,role,method,expiresAt}})=>({id,email,role,method,expiresAt}))});
    });
    app.post('/api/team/invite',async c=>{
        const tenant=c.get('tenant');
        if(!owner(tenant,c.get('principal').user))return c.json({detail:'Owner access required.'},403);
        const input=invite.extend({replaceId:member.shape.id.optional()}).strict().safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return c.json({detail:'Choose a valid address and role.'},422);
        const stamp=now();
        if(teamOrigin!==undefined&&!activationUrl)
            return c.json({detail:'Check the configured HTTPS team origin before creating an invitation.'},503);
        const deliver=input.data.method==='email';
        if(deliver&&mail.state!=='ready')return c.json({detail:'Email invitations are unavailable. Use a private link or activation code.'},409);
        const key=await keyFor(input.data.email);
        const {replaceId,...details}=input.data;
        const existing=await reservations(tenant);
        const old=replaceId?existing.find(({item})=>item.id===replaceId):undefined;
        if(replaceId&&(!old||old.item.email!==details.email||old.item.role!==details.role||
            Date.parse(old.item.expiresAt)<=Date.parse(stamp)))return c.json({detail:'Invitation changed. Refresh the team list.'},409);
        for(const {row,item} of existing){
            if(Date.parse(item.expiresAt)<=Date.parse(stamp))
                await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key=? AND value=?',[tenant,row.key,row.value]);
        }
        const code=(tenant==='_root'?'r':'d')+hex(crypto.getRandomValues(new Uint8Array(16)));
        const expiresAt=new Date(Date.parse(stamp)+86400000).toISOString();
        const record={...details,id:'tm-'+crypto.randomUUID(),digest:await digest(code),expiresAt};
        const limit=(await limits(tenant))?.team_members;
        const cap=typeof limit==='number' && limit>=0?limit:2147483647;
        // A replacement consumes the same seat. A racing click, revocation or
        // completed activation must invalidate this comparison.
        const inserted=old?await db.exec('UPDATE settings SET value=?,updated_at=? WHERE tenant_slug=? AND key=? AND value=? '+
            'AND NOT EXISTS (SELECT 1 FROM users WHERE LOWER(email)=?)',
            [JSON.stringify(record),stamp,tenant,key,old.row.value,details.email]):
            await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) SELECT ?,?,?,? '+
            'WHERE NOT EXISTS (SELECT 1 FROM users WHERE LOWER(email)=?) AND '+
            '(SELECT COUNT(*) FROM users WHERE tenant_slug=?)+(SELECT COUNT(*) FROM settings WHERE tenant_slug=? AND key LIKE ?) < ? '+
            'ON CONFLICT DO NOTHING',[tenant,key,JSON.stringify(record),stamp,input.data.email,tenant,tenant,prefix+'%',cap]);
        if(inserted!==1)return c.json({...conflict,detail:conflict.detail+' Check the workspace seat limit.'},409);
        if(deliver){
            const link=activationUrl+'#'+code;
            try{
                await transport!.send!({
                    to:record.email,subject:'Invitation to join '+new URL(activationUrl!).hostname,
                    text:'You have been invited to a workspace. Set your password using this private link within 24 hours.\n'+link+
                        '\nIf you did not expect this invitation, ignore this message.',
                    html:'<p>You have been invited to a workspace.</p><p><a href="'+link+'">Activate your account</a> within 24 hours. Keep this link private.</p><p>If you did not expect this invitation, ignore this message.</p>'
                });
            }catch{
                // Remove only this reservation. An ambiguous provider timeout must not leave an unused live link.
                if(old)await db.exec('UPDATE settings SET value=?,updated_at=? WHERE tenant_slug=? AND key=? AND value=? AND NOT EXISTS (SELECT 1 FROM users WHERE LOWER(email)=?)',
                    [old.row.value,now(),tenant,key,JSON.stringify(record),details.email]);
                else await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key=? AND value=?',[tenant,key,JSON.stringify(record)]);
                return c.json({detail:'Email acceptance could not be confirmed. Check the member list before retrying.'},502);
            }
            return c.json({sent:true,expiresAt},201);
        }
        return c.json({code,expiresAt,activationUrl},201);
    });
    app.post('/api/team/revoke',async c=>{
        const tenant=c.get('tenant');
        if(!owner(tenant,c.get('principal').user))return c.json({detail:'Owner access required.'},403);
        const input=member.pick({id:true}).strict().safeParse(await c.req.json().catch(()=>null));
        const found=input.success&&(await reservations(tenant)).find(({item})=>item.id===input.data.id);
        // A redemption may have inserted the member before deleting its reservation.
        // Never report a successful revocation for an already activated account.
        if(!found||await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key=? AND value=? AND NOT EXISTS (SELECT 1 FROM users WHERE id=? AND tenant_slug=?)',
            [tenant,found.row.key,found.row.value,found.item.id,tenant])!==1)
            return c.json({detail:'Invitation no longer pending.'},409);
        return c.json({success:true});
    });
    app.post('/api/team/member',async c=>{
        const tenant=c.get('tenant');
        if(!owner(tenant,c.get('principal').user))return c.json({detail:'Owner access required.'},403);
        const input=member.safeParse(await c.req.json().catch(()=>null));
        if(!input.success)return c.json({detail:'Invalid member or role.'},422);
        const store=new UserStore(db,tenant);
        const user=await store.findById(input.data.id);
        if(!user||!managed(user))return c.json({detail:'Member unavailable.'},404);
        if(input.data.role===null){
            for(const {row,item} of await reservations(tenant)){
                if(item.id===user.id)await db.exec('DELETE FROM settings WHERE tenant_slug=? AND key=? AND value=?',[tenant,row.key,row.value]);
            }
            await store.deleteUser(user.id);
        }else await store.updateRole(user.id,input.data.role);
        return c.json({success:true});
    });
}
