// Synthetic local data. FRONTBASE_TEST_POSTGRES_URL must be a loopback test DB.
import assert from 'node:assert/strict';
import {migrateUp} from '../dist/db/migrations.js';
import {createAgentMemory} from '../dist/api/agent-memory.js';
import {offlineDatabase} from './offline-database.mjs';

const scope={tenant:'_root',workspace:'west',space:'finance',preset:'record',source:'crm',entity:'students',record:'xy1'};
export function member(id,access='read',context=scope){
    const actor={kind:'user',issuer:'local',id},agent={id:'agent-'+id,revision:'2'};
    const grant={scope:context,access,destinations:['browser','docker']};
    return {actor,agent,scope:context,actorGrant:{...grant,actor},agentGrant:{...grant,agent}};
}
export const user=member('client','write'),staff=member('staff');
export const make=(order,kind,field,text,time,extra={})=>({id:crypto.randomUUID(),order,kind,...(field?{field}:{}),text,time,...extra});
export async function setup(){
    const db=await offlineDatabase();
    try{
        await migrateUp(db.db);
        const secret=crypto.randomUUID();
        const create=runner=>createAgentMemory(runner,secret);
        const host=await create(db.db);
        const other=await create(await db.reconnect());
        const writer=await host.open(async()=>user),reader=await other.open(async()=>staff);
        return {db,host,other,writer,reader,create};
    }catch(error){await db.dispose();throw error;}
}
