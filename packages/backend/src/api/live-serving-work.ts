import type {ApiFetch} from './external-http.js';

export function servingWork() {
    return {
        // Sum of waits per operation. Parallel waits overlap.
        waits:{source:0,account:0,views:0,policy:0,route:0,settings:0,storage:0,menu:0,identities:0,translations:0,directory:0},
        directoryStatements:0, translationUnits:0, directoryQueries:0, directoryReuses:0, settingsBatches:0,
        translationBatches:0, translationUnitsReused:0,
        choiceReads:0, choiceReuses:0, schemaReads:0, ticketAttempts:0,
    };
}

export type ServingWork=ReturnType<typeof servingWork>;

export function measureWait<T>(work:ServingWork|undefined,key:keyof ServingWork['waits'],pending:Promise<T>):Promise<T>{
    if(!work)return pending;
    const start=Date.now();
    return pending.finally(()=>{work.waits[key]+=Math.max(0,Date.now()-start);});
}

/** Anonymous samples. Adapter calls exclude host bindings and provider CPU. */
export interface LiveServingSample {
    template:string;
    locale:string;
    settingsHint:boolean;
    elapsedMs:Record<'publication'|'source'|'records'|'settings'|'locale'|'prepare'|'forms'|'render',number>;
    fetchAttempts:number;
    work:ServingWork;
}

export function servingObserver(fetch:ApiFetch, observe:(sample:LiveServingSample)=>void){
    const work=servingWork();
    let fetchAttempts=0;
    const externalFetch:ApiFetch=(...args)=>{
        fetchAttempts++;
        return fetch(...args);
    };
    return {externalFetch,work,report(template:string,locale:string,settingsHint:boolean,elapsedMs:LiveServingSample['elapsedMs']){
        // Constrain cardinality across publications. Never emit a page ID,
        // route, query, provider identity, visitor or raw request header.
        const language=locale.split('-')[0]!;
        const sample={
            template:['static','institution','program','article','editorial','directory','article-index'].includes(template)?template:'other',
            locale:/^[a-z]{2}$/.test(language)?language:'other',
            settingsHint,elapsedMs:{...elapsedMs},fetchAttempts,work:{...work,waits:{...work.waits}},
        };
        try{void Promise.resolve(observe(sample)).catch(()=>{});}catch{/* Optional telemetry cannot fail serving. */}
    }};
}
