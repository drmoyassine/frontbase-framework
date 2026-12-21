// Runs in the benchmark tab. The only executor is FrontAgent's safe integer
// primitive. No eval, code generation, answer key, or application data.
export function execute(text, question, arithmetic) {
    const rows=question.split('\n').slice(1);
    const letters=rows.length>0;
    const line=text.trim().replace(/^(?:FINAL|Expression)\s*:\s*/i,'').replace(/[×÷]/g,c=>c==='×'?'*':'/').trim();
    const source=letters ? line.match(/^([AB])(?:\s*[:=]|\s)\s*/i) : null;
    const id=source?.[1].toUpperCase() ?? '';
    const error=issue=>({id,issue});
    if(letters&&!source)return error('Provide the requested row letter before the expression.');
    const body=line.slice(source?.[0].length ?? 0).trim();
    const context=letters?rows.find(x=>x.startsWith(id+' ')):question;
    if(!context)return error('Choose an available row.');
    if(/^UNKNOWN$/i.test(body))return {id,answer:null};
    const tokens=body.match(/\d+|[()+*/-]/g);
    if(!tokens||tokens.length>31||tokens.join('')!==body.replace(/[ \t]/g,''))return error('Use only a short arithmetic expression or UNKNOWN.');
    const available=context.match(/\d+/g)??[];
    const used=tokens.filter(t=>/^\d+$/.test(t));
    if(used.some(t=>!available.includes(t)))return error('Use only original input numbers. If information is missing use UNKNOWN.');
    let pos=0;
    function expression(min){
        let v=tokens[pos++];
        if(v==='('){
            v=expression(0);
            if(tokens[pos++]!==')')throw Error();
        }else if(!/^\d{1,9}$/.test(v))throw Error();
        while(pos<tokens.length){
            const op=tokens[pos];
            const priority=['+','-'].includes(op)?1:['*','/'].includes(op)?2:0;
            if(!priority||priority<min)break;
            pos++;
            const right=expression(priority+1);
            v=arithmetic('Calculate '+v+' '+op+' '+right);
            if(v===undefined)throw Error();
        }
        return v;
    }
    let value;
    try{value=expression(1)}catch{return error('Check the arithmetic syntax and use exact integer operations.')}
    if(pos!==tokens.length||used.length<2)return error('Provide one calculation, or UNKNOWN when a quantity is missing.');
    let issue;
    if(letters&&!question.split('\n')[0].includes(context.split(':')[0].slice(2)))issue='Check the requested name against the selected row.';
    else if(available.sort().join(',')!==used.sort().join(','))issue='Check every given quantity is used once.';
    return {id,answer:Number(value),issue};
}

// The output parser never takes an arbitrary last number from a draft.
export function answerLine(text,question){
    const last=text.trim().split('\n').at(-1).replace(/[*\x60]/g,'').trim();
    const part=last.replace(/^FINAL\s*:\s*/i,'');
    const found=part.match(/^(?:([AB])[\s:]+)?(-?\d+|UNKNOWN)(?:\s+([a-z]+))?\.?$/i);
    const id=found?.[1]?.toUpperCase()??'';
    if(!found||!!id!==question.includes('\n')||
        (found[3]&&(!/^FINAL\s*:/i.test(last)||!question.toLowerCase().split(/\W+/).includes(found[3].toLowerCase()))))
        return {id,issue:'format'};
    return {id,answer:/^UNKNOWN$/i.test(found[2])?null:Number(found[2]),unit:!!found[3]};
}

export function chooseMath(text,menu,question,arithmetic){
    const match=text.trim().match(/^(?:[Ll]etter|[Aa]nswer|[Oo]ption)?\s*[:(]?\s*([A-Z])[).:]?$/i);
    const key=match?.[1].toUpperCase();
    if(!key||!Object.hasOwn(menu,key))return {issue:'Select one valid letter.'};
    if(key==='U')return {answer:null,id:''};
    return {...execute(menu[key],question,arithmetic),selected:key};
}

// Secondary diagnostic only. Recognize a single explicit result even if
// wrapped in math typography. Never treat a number in the body as a result.
export function explicitResult(text,question){
    const strict=answerLine(text,question);
    if(!strict.issue)return strict;
    const end=text.trim().split('\n').at(-1).replace(/[*\x60]/g,'').trim();
    const token=end.match(/\\boxed\{(-?\d+)\}(?:\\[)\]]|[.! ])*$/i)
        ??end.match(/^(?:[([]?\s*(?:the )?(?:final|answer|result|total)(?: answer)?(?: is|:)\s*)(-?\d+|UNKNOWN)(?: [a-z]+){0,4}[.)]?$/i)
        ??end.match(/=\s*(-?\d+)(?: [a-z]+){0,3}[.]?$/i);
    if(!token||question.includes('\n'))return strict;
    return answerLine(token[1],question);
}
