// Optional independent check on a completed Horizon scalar. Deliberately narrow.
// Never use the answer bank or a model-supplied expression to invent operands.
export function checkShare(question,scalar,arithmetic,relation){
    if(!/^\d{1,9}$/.test(scalar))return {answer:'',check:'non-integer'};
    const unchanged={answer:scalar,check:'model-only'};
    if(!/^[A-Za-z0-9 ,.?]+$/.test(question)||/\d[.,]\d|\b(?:percent|not|never|approximately|about|half|twice|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(question))
        return unchanged;
    const amounts=question.match(/\b\d+\b/g)??[];
    const group=/\b(?:among|across|between|into)\s+(\d+)\s+[a-z]+/i.exec(question);
    if(amounts.length!==3 || !group || !/\b(?:split|divid\w*|shar\w*|distribut\w*)\b/i.test(question)
        || !/\b(?:each|evenly|equally|equal|per)\b/i.test(question))return unchanged;
    const [a,b,c]=amounts;
    if(c!==group[1]||Number(c)===0||amounts.some(t=>!(/^[1-9]\d{0,8}$/).test(t)))return unchanged;
    const hint=relation(question);
    const cut=/\b(?:reserve[ds]?|keep(?:ing)?|hold back|set aside)\s+(\d+)\b/i.exec(question);
    let numerator,formula;
    if(cut && /\b(?:rest|remainder|remaining)\b/i.test(question) && [a,b].includes(cut[1])){
        const rest=cut[1]===a?b:a;
        if(Number(rest)<=Number(cut[1]))return unchanged;
        formula=rest+' - '+cut[1];
    }else if(!cut && hint==='add then divide' && /\b(?:combin\w*|together|pool\w*)\b/i.test(question)){
        formula=a+' + '+b;
    }else return unchanged;
    numerator=arithmetic('Calculate '+formula);
    if(numerator===undefined)return unchanged;
    const product=arithmetic('Calculate '+scalar+' * '+c);
    if(product===numerator)return {answer:scalar,check:'balanced'};
    const corrected=arithmetic('Calculate '+numerator+' / '+c);
    if(corrected===undefined||arithmetic('Calculate '+corrected+' * '+c)!==numerator)
        return {answer:'',check:'unresolved'};
    return {answer:corrected,check:'recomputed'};
}
