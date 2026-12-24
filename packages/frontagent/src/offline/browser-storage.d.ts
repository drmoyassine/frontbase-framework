/** Only the operations used by the two browser stores. */
interface Statements {
    query<T=Record<string,unknown>>(sql:string,params?:unknown[]):Promise<{rows:T[]}>
    exec(sql:string):Promise<unknown>
}
export interface BrowserStorage extends Statements {
    transaction<T>(work:(tx:Statements)=>Promise<T>):Promise<T>
    close():Promise<void>
}
export function openStorage(options:{
    Client:typeof import('@electric-sql/pglite/worker').PGliteWorker
    scope:string
    path:string|URL
    name:string
    schema:string
}):Promise<BrowserStorage>
