// Sprint 3F. Narrow English measurement adapter. A host with typed operands
// should supply those observations directly instead of parsing prose.
import {calculate} from '../frontagent-capabilities/operators.mjs';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
const number='([1-9][0-9]{0,5})';
const match=(text,rule)=>new RegExp('^'+rule+'$').exec(text);

export function evidence(text){
    if(typeof text!=='string'||text.length>300||/[^A-Za-z0-9 .?,]/.test(text))return;
    const q=text.trim().toLowerCase().replace(/ +/g,' ');
    // Explicit price per unit, one flat cost or discount, same currency.
    const cost=match(q,'i (?:bought|ordered|purchased) '+number+' [a-z]+(?: of [a-z]+)? at '+number+
        ' ([a-z]+) each and (paid an extra|paid a delivery fee of|received a discount of) '+number+
        ' \\3(?: for delivery)?\\. how (?:much did i pay|many \\3 did i pay)\\?');
    if(cost)return {numbers:[+cost[1],+cost[2],+cost[5]],unit:cost[3],sign:cost[4].startsWith('received')?'MINUS':'PLUS'};
    const fee=match(q,'i paid '+number+' ([a-z]+) for each of '+number+' [a-z]+ and '+number+' \\2 for (?:handling|delivery)\\. how much did i pay\\?');
    if(fee)return {numbers:[+fee[1],+fee[3],+fee[4]],unit:fee[2],sign:'PLUS'};
    const grouped=q.replace(/^(\d+) ([a-z]+) each (?:have|hold|contain) /,'there are $1 $2 with ');
    const left=match(grouped,'(?:we (?:started with|received|ordered|packed|have)|there (?:are|were)|the [a-z]+ (?:received|packed|has)|a [a-z]+ (?:booked|has|received|packed)) '+
        number+' ([a-z]+) (?:of|holding|with) '+number+' ([a-z]+)(?: each)?([.,] | and )(.+)');
    if(!left||left[2]===left[4])return;
    const [,count,,per,unit,,rest]=left;
    const cut=match(rest,'(?:(?:after )?(?:shipping|removing|reserving)|(?:(?:we|the team|they|it) )?(?:shipped|gave away|used|sold|removed|released|set aside|lost)) '+
        number+' '+unit+'[.,] how many (?:'+unit+' )?(?:are left(?: to ship)?|remain|are still booked)\\?');
    const more=match(rest,'(?:another |(?:we |they )?(?:received |added ))?'+number+' (?:more |extra )?'+unit+'(?: arrived| are on the floor)?\\. how many (?:'+unit+' )?(?:are there|in total|are there now|arrived)\\?');
    if(!cut&&!more)return;
    const numbers=[+count,+per,+(cut??more)[1]];
    if(cut&&numbers[0]*numbers[1]<numbers[2])return;
    return {numbers,unit,sign:cut?'MINUS':'PLUS'};
}
export function calculator(facts,sign){
    if(!facts||!['PLUS','MINUS'].includes(sign))return;
    const [a,b,c]=facts.numbers;
    const result=calculate(a+'*'+b+(sign==='PLUS'?'+':'-')+c,facts.numbers,true);
    if(result.action==='answer')return result.value;
}
// The application owns this request, grant and deadline. Never take a clock,
// tool permission, measurement, ID or write authorization from a reply.
export function verify({query,primary,check,elapsed,limit=25000,granted=true,current=true}){
    if(!current||!granted)return {action:'deny'};
    if(!Number.isSafeInteger(elapsed)||elapsed<0||!Number.isSafeInteger(limit)||elapsed>=limit)
        return {action:'defer',reason:'deadline'};
    const facts=evidence(query);
    if(!facts)return {action:'ask',reason:'unsupported-or-ambiguous'};
    const value=calculator(facts,facts.sign);
    if(value===undefined)return {action:'defer',reason:'calculator'};
    if(primary?.stop!=='stop')return {action:'defer',reason:'incomplete'};
    if(primary.answer===value||primary.answer===value+'.')return {action:'keep',value};
    if(!check)return limit-elapsed>=1500?{action:'retry'}:{action:'defer',reason:'budget'};
    if(check.stop!=='stop'||check.answer!==facts.sign)return {action:'ask',reason:'disagreement'};
    return {action:'repair',value};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    for await(const line of createInterface({input:process.stdin})){
        const input=JSON.parse(line);
        console.log(JSON.stringify(verify(input)));
    }
}
