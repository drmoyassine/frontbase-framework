// Sprint 3F. Candidate for host-checked measurements. No evaluation labels here.
import {evidence,calculator} from './verify.mjs';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';

const words='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
const amount='([1-9][0-9]{0,5})';
// Normalize only fully recognized constructions. Unsupported constraints, negative
// premises, more quantities and unit mismatches require clarification.
export function measure(text){
    if(typeof text!=='string'||text.length>300||/[^A-Za-z0-9 .?,]/.test(text))return;
    const direct=evidence(text);
    if(direct)return direct;
    const q=text.trim().toLowerCase().replace(/ +/g,' ').replace(/^([a-z]+) /,(original,w)=>words.indexOf(w)>0?words.indexOf(w)+' ':original);
    const match=rule=>new RegExp('^'+rule+'$').exec(q);
    const reversed=match('we (?:sent away|removed|used|sold) '+amount+' of the ([a-z]+) from '+amount+
        ' ([a-z]+) of '+amount+' \\2\\. how many (?:\\2 )?(?:remain|are left)\\?');
    if(reversed)return evidence('we have '+reversed[3]+' '+reversed[4]+' of '+reversed[5]+' '+reversed[2]+'. we removed '+reversed[1]+' '+reversed[2]+'. how many remain?');
    const groups=match('(?:(?:i have|we have|there are|there were|(?:the|a|an) [a-z]+ (?:carries|carried|packed|has|shipped|received|holds|contains)) )?'+
        amount+' ([a-z]+) (?:of|with|(?:each )?(?:holding|containing|carrying)) '+amount+' ([a-z]+)(?: each| apiece)?(.*)');
    if(!groups)return;
    const [,a,containers,b,unit,tail]=groups;
    const added=tail.match(new RegExp('^(?: plus | and |, plus |\\. (?:we |they )?(?:added |received |acquired |bought ))'+amount+
        ' (?:loose |additional |extra |more )?'+unit+'\\. how many (?:'+unit+' )?(?:in all|do (?:we|i) have|in total|are there)\\?$'));
    const removed=tail.match(new RegExp('^(?: (?:lost|sold|used) |\\. (?:they |we |i )?(?:used|removed|sold|lost|shipped) )'+amount+
        ' '+unit+'\\. how many (?:'+unit+' )?(?:are left|remain)\\?$'));
    const unusable=tail.match(new RegExp('^\\. if '+amount+' '+unit+' are (?:defective|damaged|unusable), how many (?:'+unit+' )?are usable\\?$'));
    if(!added&&!removed&&!unusable)return;
    const c=(added??removed??unusable)[1];
    return evidence('we have '+a+' '+containers+' of '+b+' '+unit+'. we '+(added?'added ':'removed ')+c+' '+unit+
        (added?'. how many in total?':'. how many remain?'));
}

// Read-only host computation is the independent reference. Never infer a
// source, authority, unit, target ID or an observed effect from a model label.
export function assess({query,proposal,elapsed,limit=25000,granted=true,current=true},parse=measure){
    if(!current||!granted)return {action:'deny'};
    if(!Number.isSafeInteger(elapsed)||elapsed<0||!Number.isSafeInteger(limit)||elapsed>=limit)return {action:'defer'};
    const facts=parse(query);
    if(!facts)return {action:'ask'};
    const value=calculator(facts,facts.sign);
    if(!value)return {action:'defer'};
    if(!proposal)return {action:'tool',value};
    if(proposal.stop!=='stop')return {action:'defer'};
    // Symbolic labels refer to original numeric order. Do not silently
    // give the raw model credit for an operand reorder by the measurement parser.
    const input=query.match(/\d+/g)?.map(Number)??[];
    const sameOrder=input.length===3&&input.every((v,i)=>v===facts.numbers[i]);
    const first=sameOrder?calculator(facts,proposal.answer):undefined;
    if(first===value&&proposal.answer===facts.sign)return {action:'keep',value,first};
    return {action:'repair',value,first};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    for await(const line of createInterface({input:process.stdin}))console.log(JSON.stringify(assess(JSON.parse(line))));
}
