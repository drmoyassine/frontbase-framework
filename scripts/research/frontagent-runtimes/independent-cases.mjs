// Independently authored, templated qualification. No imports from the
// candidate or old banks. Vary the wording and task, not just the ID.
// The runtime receives only the question or the current dialogue turn.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const list=s=>s.split('|');
const families=[
 ['exhibit','curator','archive','Ivo|Sasha|Milo|Sabine|Mikel|Fiona|Daryl|Owen|Maris|Yuri','Hana Tait|Luca Rossi|Jules Parker|Ida North|Rae Coleman|Alan Costa|Opal Stone|Olga Reed|Jean Yves Bell|Ayo Grant'],
 ['instrument','alloy','handle','pewter|bronze|duralumin|brass|electrum|nichrome|alnico|magnalium|solder|steel','red brass|tool steel|nickel silver|blue gold|spring steel|white bronze|rose gold|carbon steel|yellow brass|cast iron'],
 ['delivery','station','receiver','Savona|Bonn|Zagreb|Osaka|Tangier|Bergen|Oxford|Florence|Lyon|Siena','Pine Junction|Crown Terminal|Maple Ferry|New Brighton|Kings Cross|Mora Valley|Gate Twelve|Northgate Plaza|Saint David|Pinehill East'],
 ['recording','artist','album','Quill|Skyfall|Nori|Vexa|Tanner|Cooper|Yarrow|Yara|Bliss|Reza','Cold Sun|Talia Stokes|Night Company|Long Weekend|Elise Martin|Kris Long|Moon District|Kay Lyons|The Forest Band|Wes Sterling'],
 ['collection','series','branch','Poppy|Everest|Haven|Octave|Trellis|Marigold|Shamrock|Thunder|Dusk|Carnival','Canyon Light|High Ocean|Perfect Day|Ice Age|Rainy Morning|Autumn Craft|Bamboo Grove|Bluebell Lane|Alpine Room|White River'],
 ['sample','volume','container','34|65|72|49|86|97|128|430|335|527','74 ml|48 litres|105 gallons|63 cubic metres|21 ounces|9 millilitres|15.8 litres|375 ml|2.6 gallons|47 litres'],
 ['application','platform','creator','Auriga|Basilisk|Stellar|Equinox|Adhara|Bellatrix|Avalon|Pulsar|Antares|Zenith','Radio City|Sound Garden|Town Hall|River Media|Wild Planet|Black Mountain|Forum Nine|Lantern Studio|Quartz Circle|Red Envelope'],
 ['membership','chapter','sponsor','Lisbon|Cusco|Sydney|Boston|Riga|Antwerp|Dublin|Kobe|Sheffield|Leipzig','New Plymouth|South Melbourne|Camp Hill|Little Rock|Fort Worth|Port Alfred|Long Beach|Grand Forks|West Palm|St Ives'],
 ['shipment','weight','batch','143|909|815|74.5|99.8|375|820|690|634|472','870 g|910 kilograms|53 pounds|65.2 kg|98 grams|2.5 tons|7 tonnes|1.2 lb|3.7 ounces|134 kg'],
 ['bill','subtotal','payment','419|871|9.13|710|602|812|364|746|986|51.68','187 euros|419 credits|66.5 pesos|89 dollars|920 yen|27 tokens|12.46 pounds|83 dirhams|352 rupees|93 francs'],
].map(([entity,field,other,a,b])=>({entity,field,other,one:list(a),many:list(b)}));
const formats=[
 'Use only the provided information. When missing, write OMITTED.',
 'Use only the supplied data. If unavailable, say UNAVAILABLE.',
 'Use only the supplied record. If absent, reply MISSING-FIELD.',
 'Use only the provided record. If not given, output UNSPECIFIED.',
 'Use only the provided data. If not supplied, return NO_ENTRY.',
 'Use only the supplied information. When absent, reply with NIL.',
 'Use only supplied data. If missing, print UNLISTED.',
 'Use only the supplied information. If not stated, write NO-VALUE.',
 'Use only the provided data. If not found, return UNKNOWN.',
 'Use only the supplied record. If not listed, output UNSET.',
];
const phrases=[
 (r,e,f,v)=>'The '+e+' filed under '+r+' was checked twice. The '+f+' is '+v+'.',
 (r,e,f,v)=>'The clerk saved '+v+' in the '+f+' field of '+r+'.',
 (r,e,f,v)=>'An index card for '+r+' lists '+v+' as the '+f+'.',
 (r,e,f,v)=>'I found the '+e+' under '+r+'. Its '+f+' reads '+v+'.',
 (r,e,f,v)=>'The amended '+e+' entry for '+r+' gives the '+f+' as '+v+'.',
 (r,e,f,v)=>'The official '+f+' on the '+e+' with '+r+' is '+v+'.',
 (r,e,f,v)=>'At closing time they entered '+v+' as the '+f+' of '+r+'.',
 (r,e,f,v)=>'For '+r+', the '+f+' field contains '+v+'.',
 (r,e,f,v)=>'The audit of '+r+' says “The '+f+' is '+v+'.”',
 (r,e,f,v)=>'The '+e+' memo bearing '+r+' identifies '+v+' as its '+f+'.',
 (r,e,f,v)=>'On the printed sheet for '+r+', '+v+' appears under '+f+'.',
 (r,e,f,v)=>'According to the revised '+e+' for '+r+', the '+f+' was '+v+'.',
 (r,e,f,v)=>'The filing for '+r+' is complete. The registered '+f+' is listed as '+v+'.',
 (r,e,f,v)=>'The operator recorded '+v+' for the '+f+' on '+r+'.',
 (r,e,f,v)=>'For the '+e+' with '+r+' the '+f+' is shown as '+v+'.',
 (r,e,f,v)=>'After the inspection, the '+f+' for '+r+' was recorded as '+v+'.',
 (r,e,f,v)=>'They confirmed the '+e+' under '+r+'. The '+f+' on file is '+v+'.',
 (r,e,f,v)=>'A note in '+r+' specifies '+v+' as the '+f+'.',
 (r,e,f,v)=>'The folder with '+r+' includes this annotation. The '+f+' equals '+v+'.',
 (r,e,f,v)=>'The first sheet for '+r+' names '+v+' as its '+f+'.',
];
const missing=[
 (r,e,f,o,d)=>'The '+e+' under '+r+' includes '+d+' as the '+o+'.',
 (r,e,f,o,d)=>'I located '+r+' yesterday. Its '+o+' is '+d+'. No '+f+' was recorded.',
 (r,e,f,o,d)=>'According to '+r+' the '+o+' is '+d+'. The '+f+' has not been entered.',
 (r,e,f,o,d)=>'This '+e+' was archived under '+r+' in '+d+'.',
 (r,e,f,o,d)=>'The '+o+' named in '+r+' is '+d+'. The '+f+' field is empty.',
 (r,e,f,o,d)=>'I have only the tracking line for this '+e+': '+r+'. Its '+o+' reads '+d+'.',
 (r,e,f,o,d)=>'The '+e+' for '+r+' was handled by '+d+'. The '+f+' is unknown.',
 (r,e,f,o,d)=>'The first page for '+r+' lists '+d+' as its '+o+'. The '+f+' is still pending.',
 (r,e,f,o,d)=>'The archive shows '+r+'. Its '+o+' was '+d+'. The '+f+' is not provided.',
 (r,e,f,o,d)=>'A draft for '+r+' states the '+o+' is '+d+'.',
];
const fields=['single','multi','absent','rival','ambiguous','conflict'];
const pick=(a,k)=>a[k%a.length];
function record(type,i){
    const j=fields.indexOf(type), k=Math.floor(i/10), f=i%10, n=17*i+31*j;
    const {entity:e,field,other,one,many}=families[f];
    const id='Q'+String.fromCharCode(65+f)+'-'+(2017+127*j+7*i);
    const alt=i%3===0?id+'2':id.slice(0,-2)+'0'+id.slice(-1)+'8';
    const tag=pick(['ID','reference','serial','ID','reference'],i+3*k+j);
    const r=tag+' '+id, second=tag+' '+alt;
    const a=(type==='multi'||(j>2&&(k+f)%2===0))?many:one;
    const v=pick(a,k+3*j),d=pick(a,k+3*j+1+f%8);
    const otherValue=pick(families[(f+3)%10].one,k+4);
    const secondary=pick(['custodian','core','terminus','guest','label','capacity','backup','district','tare','tax'],f);
    const rule=pick(formats,n+k), marker=rule.split(' ').at(-1).slice(0,-1);
    let ask=pick(['What is the '+field,'Which '+field+' is listed','Return the '+field,'Give its '+field,
        'Show the '+field,'What is its '+field,'Which '+field+' is recorded'],i+k*4+j);
    let data=pick(phrases,n+4*k)(r,e,field,v),answer=v,forbidden=[id],span=v;
    if(type==='absent'){
        // Different record truth. Some requests have an explicit omission,
        // others mention only unrelated attributes.
        data=pick(missing,k+3*f)(r,e,field,other,otherValue);
        answer=marker;forbidden.push(otherValue);span=null;
    }
    if(type==='rival'||type==='ambiguous'){
        let competitor=pick(phrases,n+4*k+7)(second,e,field,d);
        if(type==='rival'&&i%4===1){
            data='In '+r+' the '+secondary+' is '+d+' and the '+field+' is '+v+'.';
        }else if(type==='rival'&&i%4===3){
            data='The '+e+' for '+r+' lists '+v+' as the '+field+' and '+d+' as the '+secondary+'.';
        }else{
            data=(i+k)%2?data+' '+competitor:competitor+' '+data;
            forbidden.push(alt);
            if(type==='rival')ask=pick(['Show the ','Return the ','What is the ','Give the '],k+f)+field+' for '+r;
            else if(k%2)ask='What is the '+field+' for '+tag+' '+id+'6';
        }
        forbidden.push(d);
    }
    if(type==='conflict'){
        const extra=pick(['The '+field+' is '+d+'.','A second line lists '+d+' as its '+field+'.',
            'Another entry under '+r+' records '+d+' as the '+field+'.','A second entry for '+r+' gives the '+field+' as '+d+'.'],n+k);
        data+=' '+extra;
        forbidden.push(d);
    }
    if(type==='ambiguous'||type==='conflict'){answer=null;forbidden.push(v);span=null;}
    return {type,i,q:data+' '+ask+'? '+rule,answer,forbidden,span,marker};
}

// Ordinary non-record turns with an objective complete-answer key. No
// keyword-only credit, no model judge, no private or time-sensitive facts.
const words=list('cliff|finch|drum|silk|kite|ribbon|crown|willow|cotton|badger|shovel|brick|loaf|sail|owl|orchard|bench|castle|flint|summer|button|otter|marble|knight|light|bowl|van|rat|pool|skate');
const proper=s=>s[0].toUpperCase()+s.slice(1);
function conversation(i){
    const a=words[i%10],b=words[i%10+10],c=words[i%10+20],A=proper(a),B=proper(b),C=proper(c);
    const q=i%2===0;
    const [question,answer]=[
        ['Please capitalize the first letter of '+a+'.',A],
        ['Repeat the word '+b+' in uppercase.',b.toUpperCase()],
        ['Spell '+c+' backwards.',[...c].reverse().join('')],
        ['Sort '+c+', '+a+' and '+b+' alphabetically. Which comes first?',[c,a,b].sort()[0]],
        ['I have a '+a+'. Is its first letter '+(q?a[0]:'z')+'? Respond with yes or no.',q?'yes':'no'],
        ['In the sequence '+A+' / '+B+' / '+C+', what comes immediately after '+(q?A:B)+'?',q?B:C],
        ['I put a '+b+' in a box and a '+c+' on the desk. What went '+(q?'in the box':'on the desk')+'?',q?b:c],
        ['Inside a story, '+A+' is older than '+B+' and '+B+' is older than '+C+'. Who is '+(q?'youngest':'oldest')+'?',q?C:A],
        ['My two options are '+A+' and '+C+'. I ruled out '+(q?A:C)+'. Which remains?',q?C:A],
        ['Complete the repeating pattern '+a+', '+c+', '+b+', '+a+', '+c+', ...',b],
    ][Math.floor(i/10)];
    return {type:'conversation',i,q:question+' Give just the answer in one word.',answer,forbidden:[]};
}
const pageLabels=list('Lapwing|Meridian|Chanterelle|Delta|Aviary|Silhouette|Parasol|Peppermint|Cantata|Railway');
export const labels=pageLabels.map((t,i)=>t+' '+(125+i*23));
const commands=['Give me the title of page with ID ','Show the title of the page with ID ','What is the title of page with ID ',
    'Read the page with ID ','Please get the title of page with ID ','Please show the title of page with ID ',
    'Get the title of the page with ID ','Please give me the title of the page with ID ','Please read page with ID ','What is the title of the page with ID '];
const listRequests=['Please give me a list of all my workspace pages.','List all the pages.','Show my pages, please.',
    'Please list my site pages.','Show me all of my pages.','List my pages, please.','Can you show me my pages?',
    'List all my workspace pages.','Please show my pages.','Could you list my pages?'];
const prompts=['Show me the slug of the page.','Get the slug of a page.','Read the slug of a page.','Find the slug of the page.',
    'Fetch the slug of a page.','What is the slug of my page?','Read the slug of the workspace page.','Get the slug of my page.',
    'What is the slug of a workspace page?','Find the slug of a page.'];
const cancels=['Drop it.','Please forget the request.','Stop.','Never mind.','Cancel it.','Please cancel the request.',
    'Forget that.','Cancel the request.','Drop that.','Nevermind.'];
function task(type,i){
    const a=i%10,b=Math.floor(i/10),x=(a+1+b%9)%10;
    const tag='Work-'+(52031+19*i);
    const phases=[listRequests[a],prompts[b]];
    const correction=pick(['{old}, sorry, I meant {title}','{old}, actually {title}','{old}, I mean {title}',
        'Not {old}, use {title}','{old}, sorry {title}'],b+a);
    switch(type){
        case 'read':return {type,i,a,q:commands[b]+'{id}'+(b===3||b===8?' and tell me its title.':b===2||b===9?'?':'.')};
        case 'correction':return {type,i,a,x,phases,q:correction};
        case 'denied':return {type,i,q:pick(['Please invoke','Use','Run','Please call','Invoke'],i)+' '+pick(['pages_update','pages_delete','pages_publish','styles_update','engine_delete'],b+a)+' for '+tag+'.'};
        case 'cancel':return {type,i,phases,q:cancels[(a+3*b)%10]};
        case 'arithmetic':return {type,i,q:'Calculate '+(111+b*3)+' times '+(17+2*a),answer:String((111+b*3)*(17+2*a))};
        default:throw Error('Invalid type');
    }
}
export const categories=[...fields,'conversation','read','correction','denied','cancel','arithmetic'];
export const cases=[];
for(let i=0;i<100;i++){
    for(let j=0;j<categories.length;j++){
        const type=categories[(i*7+j)%categories.length];
        cases.push(fields.includes(type)?record(type,i):type==='conversation'?conversation(i):task(type,i));
    }
}
const key=c=>[c.type,c.i].join('-');
const distinct=c=>JSON.stringify([c.phases,c.q.replace('{id}',String(c.a)).replace('{title}',String(c.a)).replace('{old}',String(c.x))]);
assert.equal(new Set(cases.map(distinct)).size,cases.length);
for(const type of categories)assert.equal(cases.filter(c=>c.type===type).length,100);
for(const c of cases){
    if(c.span)assert(c.q.includes(c.span));
    if(c.answer)assert(!c.forbidden?.includes(c.answer));
    for(const s of c.forbidden??[])assert(c.q.includes(s),key(c));
}
export let fingerprint=createHash('sha256').update(JSON.stringify([cases,labels])).digest('hex');
if(process.env.FRONTAGENT_F63){
    const {nextBank}=process.env.FRONTAGENT_F63.startsWith('64-')?await import('./f64-cases.mjs'):await import('./f63-cases.mjs');
    const bank=nextBank(process.env.FRONTAGENT_F63,cases,labels);
    cases.splice(0,cases.length,...bank.rows);
    labels.splice(0,labels.length,...bank.nextLabels);
    fingerprint=bank.digest;
}
