// Disposable application host for normal sign-in, live assignment and published-profile tests.
// No HTTP handler accepts an assignment, selects another user or trusts a client-side device ID.
import assert from 'node:assert/strict';
import { createResolvePrincipal, hashPassword } from '@frontbase/edge-infra';
import { createApiApp } from '../dist/api/app.js';
import { recordMemoryConnection, recordMemoryDevice } from '../dist/api/record-connection.js';
import { withSessionVersion } from '../dist/mw/auth.js';
import { UserStore } from '../dist/db/users.js';
import { migrateUp } from '../dist/db/migrations.js';

export const scenarios = [
    ['Equipment servicing', 'maintenance', 'machine', 'technician'],
    ['Order fulfillment', 'dispatch', 'shipment', 'courier'],
    ['Project delivery', 'projects', 'milestone', 'reviewer'],
];
export const base = '/api/edge-workspace-models/';
const tenant = '_root';
export async function recordApplication(db, binding, secret = crypto.randomUUID(), now, workspaceDiscovery) {
    await migrateUp(db);
    const users = slug => new UserStore(db, slug);
    const accounts = new Map();
    const grants = new Map();
    const devices = new Map();
    const requests = [];
    const resolvePrincipal = createResolvePrincipal({jwtSecret:secret, jwtCookie:'frontbase_session'});
    const authorize = withSessionVersion(resolvePrincipal, (slug, id) => users(slug).getSessionVersion(id));
    for (const id of ['primary', 'secondary', 'unrelated']) {
        const password = crypto.randomUUID() + 'Aa1!';
        const email = id + '@example.test';
        await users(tenant).createUser({ id, email, role: 'owner', passwordHash: await hashPassword(password),
            now: new Date().toISOString() });
        accounts.set(id, {email,password});
        devices.set(id, {id: crypto.randomUUID(), generation: 'one'});
    }
    const connection = recordMemoryConnection(async identity =>
        identity.tenant === tenant ? grants.get(identity.user) ?? null : null);
    connection.choices=async ({tenant:scope,user})=>scope===tenant&&user==='primary'
        ? [{name:'Current service job',policy:'Approved field',preset:{preset:'record',space:'work',source:'service',entity:'job'},privateKey:'not for client'},
           {name:'Forbidden ID',preset:{preset:'record',source:'service',entity:'job',space:'work',record:'private'}},
           {name:'My team',preset:{preset:'shared',space:'work',audience:'team'}}] : [];
    const app = await createApiApp({
        now, makeRunner:async () => db, userStoreFor:users, sessionSecret:secret, resolvePrincipal,
        workspaceMemory: connection, workspaceDiscovery,
        // Only capture real harness input. This deterministic stream is not an answer quality score.
        workspaceAI:binding ?? { model:'qwen3.5-0.8b', hosted:true, async run(_, payload) {
            requests.push(structuredClone(payload));
            return new Response('data: {"choices":[{"index":0,"delta":{"content":"captured"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n').body;
        }},
    });
    const request = (path, cookie, method='GET', body, signal) => new Request('https://app.example.test' + path, {
        method, signal, headers:{ origin:'https://app.example.test', 'content-type':'application/json', ...(cookie && {cookie}) },
        body:body && JSON.stringify(body),
    });
    const login = async id => {
        const response = await app.fetch(request('/api/auth/login', '', 'POST', accounts.get(id)));
        assert.equal(response.status, 200, 'normal login');
        return response.headers.get('set-cookie').split(';')[0];
    };
    const api = (cookie, path, method, body, signal) => app.fetch(request(base + path, cookie, method, body, signal));
    async function publish(cookie, preset, name, identifiers=false) {
        const current = await api(cookie, 'profile?catalogue=1');
        assert.equal(current.status, 200);
        const {revisions} = await current.json();
        const profile = {name, systemPrompt:identifiers
            ? 'Read the approved record. Treat identifiers as text. Copy the entire requested value from start to finish, preserving every digit in order. Return the value only. If absent, say unavailable.'
            : 'The answer is in the approved record. Extract the requested field verbatim. Preserve every digit. Do not invent a value. Return only the requested value.',
            generation:{temperature:0,topP:null,maxOutputTokens:512},tools:[],skills:[],
            context:{memory:preset, notes:false}};
        const saved = await api(cookie, 'profile/revisions','PUT',{version:revisions.version,profile});
        assert.equal(saved.status,200,'save draft');
        const draft = await saved.json();
        assert(draft.hasDraft);
        const active = await api(cookie, 'profile/revisions','POST',{version:draft.version, action:'publish'});
        assert.equal(active.status,200,'publish draft');
        const state = await active.json();
        assert.deepEqual(state.active.context.memory,preset);
        return String(state.activeRevision);
    }
    function assign(user, revision, preset, key, record='record-1') {
        const rights = () => ({access:'write',destinations:['browser','docker']});
        const row = {user,agent:{id:'workspace.'+user,revision},key,scope:{...preset,tenant,workspace:tenant,record},
            userGrant:rights(),agentGrant:rights()};
        grants.set(user,row);
        return row;
    }
    const device = cookie => recordMemoryDevice(db,secret,connection,
        () => authorize(request('/',cookie)), ({user}) => devices.get(user) ?? null);
    return {accounts, app, users, login, api, publish, assign, device, grants, devices, requests};
}
