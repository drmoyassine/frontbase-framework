// Shared by the bundled workspace client and the unbundled public records viewer.
// The caller owns identity, schema and lifetime. Never pool connections by origin.
export async function openStorage({Client,scope,path,name,schema}) {
    if(!/^[0-9a-f]{64}$/.test(scope))throw Error('Missing device partition.')
    const worker = new Worker(path,{type:'module',name})
    let timer
    try {
        const db=new Client(worker,{id:'fb-offline-v1-'+scope,meta:{scope}})
        await Promise.race([db.waitReady,new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(Error('Offline database did not start. Check available browser storage.')),30000)
            worker.addEventListener('error',()=>reject(Error('Unable to start offline database.')),{once:true})
        })])
        await db.exec(schema)
        return {
            query:db.query.bind(db),
            exec:db.exec.bind(db),
            transaction:db.transaction.bind(db),
            close:db.close.bind(db)
        }
    } catch(error) {
        worker.terminate()
        throw error
    } finally { clearTimeout(timer) }
}
