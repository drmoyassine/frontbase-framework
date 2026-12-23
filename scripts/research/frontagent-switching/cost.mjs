// Sprint 3E. Apply a local timing guard AFTER 3D's permission and route checks.
// Never silently substitute a cheaper model or weaken the requested operation.
export function withLocalCost(plan,remainingMs,recent,readyMs=0){
    if(plan.via!=='bounded')return plan;
    const unavailable={via:'defer',why:'local-timing-unknown'};
    const valid=n=>Number.isSafeInteger(n)&&n>0;
    if(!Array.isArray(recent)||recent.length<2||!recent.every(valid)||!valid(remainingMs)
        ||(readyMs!==0&&!valid(readyMs)))return unavailable;
    const estimateMs=Math.max(...recent.slice(-8))+readyMs;
    if(!valid(estimateMs))return unavailable;
    if(estimateMs>remainingMs)return {via:'defer',why:'local-time-budget',estimateMs};
    return {...plan,estimateMs};
}
