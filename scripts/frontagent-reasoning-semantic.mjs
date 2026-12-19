// Experimental operation retrieval. These general English descriptions are
// separate from the evaluation questions. No training, case IDs or answer keys.
export const operations = {
    'n+n':['Find the combined total of two amounts. How many altogether?', 'An initial quantity increases. How many are there now?'],
    'n-n':['How many are left after some were sold or removed?', 'Take away a quantity and find the remaining balance.'],
    'n*n':['How many in all if each group has the same number?', 'Calculate the total from units per group and number of groups.'],
    'n/n':['Split the total equally between groups. How many per group?', 'Divide the amount into equal portions. What is the size of each?'],
    'n*n+n':['Several groups of equal size and some extra items. Find the total.', 'Multiply the rate by duration and then add more.'],
    'n*n-n':['Find the total per group times group count and deduct a loss.', 'Out of equal batches some items have been lost. How many remain?'],
    '(n+n)*n':['Each group contains two different kinds. How many for all the groups?', 'Both quantities are included in each set. Find the total for several sets.'],
    '(n-n)/n':['Remove a few first and then share what is left equally. How many per group?', 'After holding some back, divide the remainder into equal shares.'],
    'n+n+n':['Find the sum of three different quantities.', 'Combine three separate groups into one total.'],
    'n*n*n':['Multiply all three dimensions to find volume.', 'How many units within each of several equal groups of groups?'],
    'n-n-n':['Two different quantities were deducted from the initial amount.', 'How many remain after two separate losses?'],
    '(n+n)/n':['Two amounts are combined and then split equally.', 'Add the quantities before distributing the total evenly.'],
    'UNKNOWN':['The required information is missing or unspecified.', 'The requested property cannot be inferred from the available facts.'],
};

export function scope(q){
    const [request,...rows]=q.split('\n');
    if(!rows.length)return {query:q};
    const matching=rows.filter(row=>request.split(/\W+/).includes(row.split(':')[0].slice(2)));
    if(matching.length!==1)throw Error('Inconclusive source match');
    return {query:request+' '+matching[0].slice(2),source:matching[0][0]};
}

// Bound by the same operand grammar used for the Nano expression control.
// The executor rejects non-integer operations. Use only a uniquely named row.
export function rank(q,menu,votes,execute,arithmetic){
    const {source}=scope(q);
    const out=[];
    for(const [key,expression] of Object.entries(menu)){
        const row=key==='U'?{id:'',answer:null}:execute(expression,q,arithmetic);
        if(row.issue||row.id&&source!==row.id)continue;
        const name=expression.replace(/^[AB] /,'').replace(/\d+/g,'n');
        if(!Number.isFinite(votes[name]))throw Error('Unknown operation');
        out.push({key,expression,row,score:votes[name]});
    }
    return out.sort((a,b)=>b.score-a.score);
}

// Lexical control uses the very same descriptions, row filter and calculator.
// Ties keep the input's shuffled order.
export function lexical(q){
    const tokens=s=>new Set(s.toLowerCase().match(/[a-z]{3,}/g)??[]);
    const query=tokens(scope(q).query);
    return Object.fromEntries(Object.entries(operations).map(([op,labels])=>[op,Math.max(...labels.map(label=>{
        const words=tokens(label);
        return [...words].filter(w=>query.has(w)).length/Math.sqrt(Math.max(1,words.size*query.size));
    }))]));
}

export async function rankBank(page,input,makeMenu,browserMiB,catalog=operations,normalize=x=>x){
    const labels=Object.entries(catalog).flatMap(([op,examples])=>examples.map(text=>({op,text})));
    // Encode only descriptions on cold start. Cache embeddings in this
    // disposable tab until the ranking pass ends.
    const cold=await page.evaluate(async labels=>{
        const then=performance.now();
        const rows=[];
        for(let start=0;start<labels.length;start+=64){
            const chunk=labels.slice(start,start+64);
            const result=await window.advise('Calculate a total',chunk.map(({text},i)=>({
                name:String(start+i),description:text,contentOnly:true,
            })),AbortSignal.timeout(45000),'private-index');
            const vectors=result?.persisted?.entries;
            if(vectors?.length!==chunk.length||!vectors.every(x=>x.length===384))throw Error('Missing MiniLM prototypes');
            rows.push(...vectors);
        }
        window.prototypes=rows.map((v,i)=>({op:labels[i].op,v}));
        return Math.round(performance.now()-then);
    },labels);
    console.log('MiniLM cold preparation ms',cold);
    const items=[];
    try{
        for(const [,q] of input){
            const {query}=scope(q);
            const item=await page.evaluate(async ({query,q,menu,lex})=>{
                const then=performance.now();
                const res=await window.advise(query,[],AbortSignal.timeout(15000),'private-index');
                const vector=res?.queryVector;
                if(vector?.length!==384)throw Error('Missing MiniLM query vector');
                const votes={};
                for(const {op,v} of window.prototypes){
                    const score=v.reduce((sum,value,i)=>sum+value*vector[i],0);
                    votes[op]=Math.max(votes[op]??-Infinity,score);
                }
                const ranked=window.rankMath(q,menu,votes,window.executeMath,window.arithmetic);
                const ms=performance.now()-then;
                const baseline=window.rankMath(q,menu,lex,window.executeMath,window.arithmetic)[0];
                return {ranked,ms,baseline};
            },{q,query:normalize(query),menu:makeMenu(q),lex:lexical(q)});
            items.push(item);
        }
        console.log('MiniLM private MiB',await browserMiB(page));
        return items;
    }finally{await page.evaluate(()=>{window.disposeMiniLM();delete window.prototypes})}
}
