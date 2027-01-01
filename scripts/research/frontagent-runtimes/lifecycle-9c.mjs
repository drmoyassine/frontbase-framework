// This function also runs inside the test tab. Use only synthetic labels
// owned by the fixture. Real authorization is tested in the separate harness.
export async function lifecycle({index,destination}){
    index??=(await window.loadEncoder()).knowledgeEmbeddings;
    const recipient={actor:{kind:'user',issuer:'fixture',id:'reader'},
        agent:{id:'audit',revision:'2'},
        scope:{tenant:'test',workspace:'one',space:'qa',preset:'shared',audience:'crew'}};
    const fresh=()=>index.turn(recipient,destination,AbortSignal.timeout(30000));
    const a={topic:'desk',revision:1,stamp:'approved1',appliesWhen:'collect a parcel'};
    const b={topic:'hall',revision:1,stamp:'approved2',appliesWhen:'rent a tennis court'};
    const q=a.appliesWhen;
    const results=[];
    async function run(stage,turn,text,labels,hits,requested,winner){
        const start=performance.now();
        const r=await turn(text,labels);
        if(r.hits!==hits || r.requested!==requested ||
            (winner===null ? r.status!=='unavailable' || r.scores!==undefined :
                r.status!=='ready' || r.scores.length!==labels.length || r.scores[winner]<0.9999 ||
                r.scores.some((v,i)=>!Number.isFinite(v) || (i!==winner && v>=r.scores[winner]))))
            throw Error('Unexpected embedding result at '+stage);
        results.push([stage,r.status,hits,requested,+(performance.now()-start).toFixed(2)]);
    }
    index.clear();
    try{
        const first=fresh();
        await run('cold',first,q,[a],0,2,0);
        await run('partial',first,q,[a,b],1,1,0);
        await run('reordered',first,q,[b,a],2,0,1);
        await run('next-turn',fresh(),q,[a,b],2,1,0);
        const changed={...b,revision:2,stamp:'approved3',appliesWhen:'using the swimming pool'};
        await run('edit',fresh(),q,[a,changed],1,2,0);
        index.clear();
        await run('regrant',fresh(),q,[a,b],0,3,0);
        // Both MiniLM implementations refuse overlong sequences rather than truncate.
        await run('unavailable',fresh(),'parcel '.repeat(150),[a,b],2,1,null);
        await run('recover',fresh(),q,[a,b],2,1,0);
        return results;
    }finally{index.clear();}
}
