import { openStorage } from './browser-storage.js';
import { tables } from './store';

export async function openDatabase(scope:string){
    const {PGliteWorker}=await import('@electric-sql/pglite/worker');
    const base=location.pathname.startsWith('/admin/')?'/admin/':'/frontbase-admin/';
    const path=base+'frontagent/offline-db/db-worker.js';
    return openStorage({Client:PGliteWorker,scope,path,name:'Frontbase offline data',schema:tables});
}
