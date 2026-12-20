// Disposable SQLite with production migrations, published profiles and actual page routes.
// The principal is local to this fixture. No model or browser receives a credential.
import assert from 'node:assert/strict';
import {createApiApp} from '../../../packages/backend/dist/api/app.js';
import {migrateUp} from '../../../packages/backend/dist/db/migrations.js';
import {sqliteRunner} from '../../../packages/backend/node_modules/@frontbase/edge-infra/dist/index.js';
import {KeyValueStore} from '../../../packages/backend/dist/api/store.js';

export const endpoint='/api/edge-workspace-models/profile';
export async function workspace(seed=0){
    const db=sqliteRunner(':memory:');
    await migrateUp(db);
    const owner='workspace-qa',tenant='_root';
    const app=await createApiApp({makeRunner:async()=>db,sessionSecret:crypto.randomUUID(),
        resolvePrincipal:async()=>({user:{id:owner,role:'owner'},tenant})});
    const origin='http://localhost';
    const request=(url,body,method='POST',headers={})=>new Request(origin+url,{
        headers:{origin,'content-type':'application/json',...headers},method:body?method:'GET',body:body?JSON.stringify(body):undefined});
    const call=async(...args)=>{
        const res=await app.fetch(request(...args));
        assert(res.ok,args[0]+' '+res.status);
        return res.status===204?null:res.json();
    };
    const {defaultPrompt,tools}=await call(endpoint+'?catalogue=1');
    const publish=async(names=tools.map(t=>t.name),changes={})=>{
        await call(endpoint,{name:'Workspace Agent',systemPrompt:defaultPrompt,skills:[],tools:names,...changes},'PUT');
        return call(endpoint);
    };
    const registry=await publish();
    const labels='Garnet Orchard Timber Atlas Breeze Lake Reed Maple Cloud Harbor Juniper Frost Ember Hazel Moss Linden Canyon Fawn Flint Copper'.split(' ');
    const nouns='Handbook Directory Catalog Archive Guide Studio Ledger Checklist Gallery Calendar Portal Schedule Report Handbook Inventory Studio Review Calendar Archive Map'.split(' ');
    for(let i=0;i<20;i++){
        const name=labels[(i+seed)%20],title=name+' '+nouns[(i*3+seed)%20];
        await call('/api/pages/',{name,title,slug:title.toLowerCase().replace(' ','-')});
    }
    const op=body=>call(endpoint+'/tool',body);
    const {data:pages}=JSON.parse((await op({name:'pages_list',args:{}})).result);
    assert.equal(pages.length,20);
    return {app,db,request,call,publish,registry,pages,op,owner,tenant,store:new KeyValueStore(db,tenant)};
}
