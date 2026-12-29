import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHmac } from 'node:crypto';
import worker from '../dist/worker.mjs';

const origin = 'https://fresh-admin.example';
const email = 'owner@example.com';
const password = 'Fresh-owner-password-1';
const database = new DatabaseSync(':memory:');
const db = {
    prepare(sql) {
        const statement = database.prepare(sql);
        let params = [];
        return {
            bind(...values) { params = values; return this; },
            async all() { return {results:statement.all(...params)}; },
            execute() { return {meta:{changes:Number(statement.run(...params).changes)}}; },
            async run() { return this.execute(); },
        };
    },
    async batch(statements) {
        database.exec('BEGIN');
        try { const results = statements.map(statement=>statement.execute()); database.exec('COMMIT'); return results; }
        catch (error) { database.exec('ROLLBACK'); throw error; }
    },
};
const env = {DB:db,FRONTBASE_PUBLIC_ORIGIN:origin,SESSION_SECRET:'fixture-admin-setup-key',
    ADMIN_EMAIL:email,ADMIN_PASSWORD:password};
const mail = process.argv.includes('--mail');
const messages = [];
if (mail) {
    env.FRONTBASE_EMAIL = {async send(message) { messages.push(message); }};
    env.FRONTBASE_MAIL_FROM = 'frontbase@example.com';
}
const ctx = {waitUntil(promise) { void promise.catch(()=>{}); },passThroughOnException() {}};
const call = (path,body,cookie) => worker.fetch(new Request(origin+path,{
    ...(body ? {method:'POST',body:JSON.stringify(body)} : {}),
    headers:{origin,'content-type':'application/json',...(cookie ? {cookie} : {})},
}),env,ctx);
try {
    const first = await call('/api/auth/login',{email,password});
    assert.equal(first.status,200);
    const session = first.headers.get('Set-Cookie').split(';')[0];
    const status = await call('/api/account/authenticator/',undefined,session);
    assert.deepEqual(await status.json(),{enrolled:false,required:true,mailAvailable:mail,available:true});
    assert.equal((await call('/api/pages/',undefined,session)).status,401);
    assert.equal((await call('/api/auth/me',undefined,session)).status,200);
    if (mail) {
        assert.equal((await call('/api/account/authenticator/mail/',{},session)).status,200);
        assert.equal(messages.length,1);
        assert.equal(messages[0].to,email);
        assert.equal((await call('/api/pages/',undefined,session)).status,401,'mail acceptance is insufficient');
        assert.equal((await call('/api/account/authenticator/mail/confirm/',{code:'0'.repeat(32)},session)).status,400);
        const code = messages[0].text.split('\n').at(-1);
        assert.equal((await call('/api/account/authenticator/mail/confirm/',{code},session)).status,200);
        assert.equal((await call('/api/pages/',undefined,session)).status,200);
        console.log('Built Worker fresh install: mailbox confirmation unlock passed');
    } else {
        assert.equal((await call('/api/account/authenticator/mail/',{},session)).status,503);
        const options = await call('/api/account/authenticator/options/',{password},session);
        const {secret,ticket} = await options.json();
        function otp(step, key=secret) {
            const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
            const bits = [...key].map(symbol=>alphabet.indexOf(symbol).toString(2).padStart(5,'0')).join('');
            const counter = Buffer.alloc(8);
            counter.writeBigUInt64BE(BigInt(step));
            const mac = createHmac('sha1',Buffer.from(bits.match(/.{8}/g).map(value=>parseInt(value,2)))).update(counter).digest();
            return String((mac.readUInt32BE(mac[19]&15)&0x7fffffff)%1_000_000).padStart(6,'0');
        }
        const step = Math.floor(Date.now()/30_000);
        const enrolled = await call('/api/account/authenticator/confirm/',{code:otp(step),saved:true,ticket},session);
        assert.equal(enrolled.status,200);
        assert.equal((await call('/api/auth/me',undefined,session)).status,401);
        const signedIn = await call('/api/auth/login',{email,password,authenticator_code:otp(step+1)});
        assert.equal(signedIn.status,200);
        const privatePages = await call('/api/pages/',undefined,signedIn.headers.get('Set-Cookie').split(';')[0]);
        assert.equal(privatePages.status,200);
        const owner=signedIn.headers.get('Set-Cookie').split(';')[0];
        const member='colleague@example.invalid';
        const credentials={email:member,password:crypto.randomUUID()+'A1!'};
        const invite=await call('/api/team/invite',{email:member,role:'team_contributor',method:'link'},owner);
        assert.equal(invite.status,201);
        const {code}=await invite.json();
        const activate=()=>call('/api/team/activate',{...credentials,code});
        assert.equal((await activate()).status,201);
        assert.equal((await activate()).status,400);
        const login=await call('/api/auth/login',credentials);
        assert.equal(login.status,200);
        const before=login.headers.get('Set-Cookie').split(';')[0];
        assert.equal((await call('/api/team/access',undefined,before)).status,401);
        const factor=await call('/api/account/authenticator/options/',{password:credentials.password},before);
        assert.equal(factor.status,200);
        const enrollment=await factor.json();
        const memberStep=Math.floor(Date.now()/30000);
        const confirm=await call('/api/account/authenticator/confirm/',{
            code:otp(memberStep,enrollment.secret),saved:true,ticket:enrollment.ticket},before);
        assert.equal(confirm.status,200);
        assert.equal((await call('/api/auth/login',credentials)).status,403);
        const after=await call('/api/auth/login',{...credentials,authenticator_code:otp(memberStep+1,enrollment.secret)});
        assert.equal(after.status,200);
        const teamCookie=after.headers.get('Set-Cookie').split(';')[0];
        assert.deepEqual(await (await call('/api/team/access',undefined,teamCookie)).json(),{grants:'rw'});
        const draft=await call('/api/team/pages',{name:'Draft',slug:'draft-check'},teamCookie);
        assert.equal(draft.status,201);
        const {id}=await draft.json();
        const editor=await call('/builder/edit/'+id,undefined,teamCookie);
        assert.equal(editor.status,200);
        for (const path of ['/api/visitors/report','/api/admin/tenants/','/api/team','/api/project/live-layout/','/api/pages/'])
            assert.ok([401,403].includes((await call(path,undefined,teamCookie)).status),path);
        const listing=await (await call('/api/team',undefined,owner)).json();
        const entry=listing.members.find(u=>u.email===member);
        assert.equal((await call('/api/team/member',{id:entry.id,role:null},owner)).status,200);
        assert.equal((await call('/api/team/access',undefined,teamCookie)).status,401);
        assert.equal((await call('/api/auth/login',credentials)).status,401);
        assert.equal(messages.length,0);
        console.log('Built Worker disposable team activation, MFA, Builder, route denials, removal and zero mail passed');
        console.log('Built Worker fresh install: no-email enrollment gate and password plus authenticator unlock passed');
    }
} finally { database.close(); }
