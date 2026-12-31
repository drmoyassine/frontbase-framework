import type {ApiFetch} from './external-http.js';

export function servingWork() {
    return {
        directoryQueries:0, directoryReuses:0, settingsBatches:0,
        translationBatches:0, translationUnitsReused:0,
        choiceReads:0, choiceReuses:0, schemaReads:0, ticketAttempts:0,
    };
}

export type ServingWork=ReturnType<typeof servingWork>;

/** Anonymous document samples only. Fetch attempts count calls through the
 * injected adapter, excluding host bindings, analytics and unrelated work.
 * Provider CPU and total subrequests cannot be inferred from these fields. */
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
            settingsHint,elapsedMs:{...elapsedMs},fetchAttempts,work:{...work},
        };
        try{void Promise.resolve(observe(sample)).catch(()=>{});}catch{/* Optional telemetry cannot fail serving. */}
    }};
}
