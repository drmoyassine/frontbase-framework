import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const {isolate}=await import(pathToFileURL(resolve('scripts/frontagent-selection-policy.mjs')));
const {integerArithmetic}=await import(pathToFileURL(resolve('packages/console/src/components/agent/system1Requests.ts')));
const ops=['+','-','*','/'];
const names=['add','subtract','multiply','divide'];
export const name=plan=>plan==='?'?'unknown':plan.length===2&&plan[0]===plan[1]?
    names[ops.indexOf(plan[0])]+' twice':[...plan].map(x=>names[ops.indexOf(x)]).join(' then ');

export function scope(text){
    if (text.length>1300||/\r|[+\-]?\d+\.\d+|[-+]\d|\d,\d|\w[a-z]\d/i.test(text))return null;
    const scoped=isolate(text);
    if(!scoped)return null;
    const numbers=scoped.query.match(/\d+/g)??[];
    if(!numbers.length||numbers.length>3||numbers.some(n=>n.length>9))return null;
    return {...scoped,numbers:numbers.map(Number)};
}

export function execute(text,plan){
    const record=scope(text);
    const declined={action:'clarify',value:null,steps:[],source:record?.id??''};
    if(!record||plan==='?'||typeof plan!=='string'||!(/^[+*/-]{1,2}$/).test(plan)||
       plan.length!==record.numbers.length-1)return declined;
    // Validate the complete program before evaluating any calculator step.
    const steps=[];
    let result=record.numbers[0];
    for(const [index,op] of [...plan].entries()){
        const right=record.numbers[index+1];
        const value=integerArithmetic('Calculate '+result+' '+op+' '+right);
        steps.push({left:result,op,right,value:value===undefined?null:Number(value)});
        if(value===undefined)return {...declined,steps};
        result=Number(value);
    }
    return {action:'calculate',value:result,steps,source:record.id};
}

const direct='Choose arithmetic operators in the order of the given numbers. Apply the first operation to the first two numbers, then combine the result with the third if present. Use + - * / only. If information is missing, output ? instead. Return only the operators.';
export function prompt(text,mode,ref){
    const record=scope(text);
    if(!record)return null;
    const {query,numbers}=record;
    const options=numbers.length===3?ops.flatMap(a=>ops.map(b=>a+b)):ops;
    if(mode==='typed'){
        if(numbers.length<2)return null;
        const menu=options.filter(plan=>integral(numbers,plan)).map(plan=>formula(numbers,plan)).concat('?');
        return {messages:[{role:'system',content:instructions+'\n'+examples},{role:'user',content:query+'\nFormula:'}],menu};
    }
    if(mode==='analog'){
        const letters=Array.from('ABC').slice(0,numbers.length);
        let i=0;
        const content=query.replace(/\d+/g,()=>letters[i++]);
        const encode=plan=>plan==='?'?'?':formula(letters,plan);
        return {messages:[
            {role:'system',content:'Write a formula using A, B, C in order. Use ? if facts are missing. Return only the formula.'},
            {role:'user',content:ref.query},
            {role:'assistant',content:encode(ref.plan)},
            {role:'user',content},
        ],menu:options.map(encode).concat('?')};
    }
    if(mode==='steps'){
        const content='Choose a plan for the calculator. First combine the first two quantities. If there is a third quantity, combine the result with it. If there is no way to tell, choose ask.\n'+recipes;
        return {messages:[{role:'system',content},{role:'user',content:query+'\nPlan:'}],menu:options.map(words).concat('ask')};
    }
    if(mode==='expression'||mode==='guided'){
        const menu=options.map(plan=>formula(numbers,plan)).concat('?');
        const content=mode==='guided'?instructions+'\n'+examples:instructions;
        return {messages:[{role:'system',content},{role:'user',content:query+'\nFormula:'}],menu};
    }
    if(mode!=='literal')throw Error(mode);
    return {messages:[{role:'system',content:direct},{role:'user',content:query}],menu:[...options,'?']};
}

const instructions='Translate each problem into one calculator formula. Use the numbers in order. Use parentheses for the first step. If a required fact is missing, answer ? instead. Do not solve the formula.';
const examples=[
    'Sold 13 on Monday and 8 on Tuesday. Total? 13+8',
    'From 32 cookies take away 9. How many left? 32-9',
    '6 racks of 7 hats. Hats in all? 6*7',
    'Share 45 fruit equally among 5 people. Each gets? 45/5',
    '3 rows of 12 seats and 7 extra seats. Total? (3*12)+7',
    '5 yards at 8 per yard, discounted by 9. Pay? (5*8)-9',
    '9 dark and 2 light pieces per set. Total in 3 sets? (9+2)*3',
    'Save some of 30 by keeping 6 and divide the rest by 4. Each? (30-6)/4',
    '2 cases of 4 trays of 9 eggs. Total? (2*4)*9',
    '8 tulips plus 5 roses plus 2 lilies. Total? (8+5)+2',
    '25 cookies. Eat 6 then give away 5. Left? (25-6)-5',
    'Pool 15 and 21 tokens. Split among 4. Each? (15+21)/4',
    'I buy 4 packs of 8 cards. Price paid? ?',
    '18 doors have handles. How many are red? ?',
].join('\n');

function formula([a,b,c],plan){
    const first=String(a)+plan[0]+(b??'x');
    return plan.length===1?first:'('+first+')'+plan[1]+c;
}
export function parse(text,mode,pick,ref){
    if(pick===null||pick==='?')return pick;
    const menu=prompt(text,mode,ref).menu;
    if(!menu.includes(pick))return 'invalid';
    if(mode==='steps')return pick==='ask'?'?':pick.split(' then ').map(s=>ops[names.indexOf(s)]).join('');
    return pick.replace(/[^+*/-]/g,'');
}

const words=plan=>[...plan].map(op=>names[ops.indexOf(op)]).join(' then ');
const recipes=[
    'Combine independent amounts -> add',
    'Remove from a starting quantity -> subtract',
    'Count equal groups -> multiply',
    'Split into equal shares -> divide',
    'Count sets, then include extras -> multiply then add',
    'Count sets, then remove losses -> multiply then subtract',
    'Different items in each kit, many kits -> add then multiply',
    'Keep a portion, share the rest -> subtract then divide',
    'Three amounts together -> add then add',
    'Two withdrawals -> subtract then subtract',
    'Nested equal groups -> multiply then multiply',
    'Pool two quantities and split equally -> add then divide',
    'Missing unit, rate, quantity or attribute -> ask',
].join('\n');

// Only expressions with integer intermediate results are supported.
// This is a local type check, never a tool dispatch or a relevance test.
function integral([a,b,c],plan){
    if(plan[0]==='/'&&(!b||a%b))return false;
    if(plan[1]!=='/')return true;
    const first=plan[0]==='+'?a+b:plan[0]==='-'?a-b:plan[0]==='*'?a*b:a/b;
    return Boolean(c)&&Number.isSafeInteger(first)&&first%c===0;
}
