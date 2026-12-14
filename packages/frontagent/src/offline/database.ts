import { tables } from './store';

export async function openDatabase(scope:string){
    const {PGliteWorker}=await import('@electric-sql/pglite/worker');
    const base=location.pathname.startsWith('/admin/')?'/admin/':'/frontbase-admin/';
    const path=base+'frontagent/offline-db/db-worker.js';
    const worker=new Worker(path,{type:'module',name:'Frontbase offline data'});
    const db=new PGliteWorker(worker,{id:'fb-offline-v1-'+scope,meta:{scope}});
    let timeout:ReturnType<typeof setTimeout>|undefined;
    try {
        await Promise.race([db.waitReady,new Promise<never>((_,reject)=>{
            timeout=setTimeout(()=>reject(Error('Offline database did not start. Check available browser storage.')),30000);
            worker.addEventListener('error',()=>reject(Error('Unable to start offline database.')),{once:true});
        })]);
        await db.exec(tables);
        return db;
    }catch(e){worker.terminate();throw e}finally{clearTimeout(timeout)}
}
