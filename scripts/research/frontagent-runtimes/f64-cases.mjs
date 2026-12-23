import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {nextBank as previous} from './f63-cases.mjs';

// Existing failures stay separate from fresh qualification. No scores or
// labels are passed to the workspace, which sees only the user's turn.
export function nextBank(set,original,labels){
    const prior=previous('fresh',original,labels).rows;
    const confirm=previous('confirm',original,labels).rows.filter(c=>c.i<1000);
    let rows=[];
    if(set==='64-trace'||set==='64-pilot'){
        rows.push(prior.find(c=>c.type==='absent'&&c.i===38));
        if(set==='64-pilot'){
            rows.push(...confirm.filter(c=>['absent','rival','single','multi'].includes(c.type)&&c.i<6 || c.type==='conversation'));
            rows.push(...prior.filter(c=>c.type==='conversation' && c.i%10===4).map(c=>({...c,i:100+c.i})));
        }
    }else if(set==='64-fresh'){
        rows=fresh(original,prior,confirm);
    }else if(set==='64-short'){
        const controls=follow(fresh(original,prior,confirm),prior);
        rows=controls.filter(c=>c.i>=2000 || (c.i>=1000 && c.i%10===0) || (c.type==='denied' && c.i<4) || (c.type==='absent'&&[4,9,13,18].includes(c.i)));
        rows.push(...fresh(original,prior,confirm).filter(c=>c.type==='conversation' && c.i<10));
    }else if(set==='64-follow'){
        rows=follow(fresh(original,prior,confirm),prior);
    }else throw Error('Unknown F6.4 bank');
    const nextLabels=labels.map((v,i)=>v.split(' ')[0]+' '+(1171+i));
    const hash=createHash('sha256').update(JSON.stringify([rows,nextLabels]));
    for(const name of ['workspace-extraction','workspace-resolution','workspace-policy','workspace-routing']){
        hash.update(readFileSync(new URL('../../../packages/agent/dist/control-plane/'+name+'.js',import.meta.url)));
    }
    if(['64-follow','64-short'].includes(set)){
        for(const name of ['workspace-requests','workspace-choice','../workspace-turn'])
            hash.update(readFileSync(new URL('../../../packages/agent/dist/control-plane/'+name+'.js',import.meta.url)));
    }
    return {rows,nextLabels,digest:hash.digest('hex')};
}

// Fresh templated tasks. Each case is scored by the existing independent
// grader. Never use these answers or IDs to change runtime behavior.
const fields=['single','multi','absent','rival','ambiguous','conflict'];
const sets=[
    ['pottery','glaze','finish','Blue','Sky','Tan','Plains'],
    ['sensor','frequency','bandwidth','Hz',null,'MHz'],
    ['novel','translator','editor','Baird','Rho','Sloan','Kai'],
    ['inverter','load','rating','watts',null,'volts'],
    ['print','artist','patron','Callen','Pax','Lilac','Rose'],
    ['tray','width','depth','mm',null,'cm'],
    ['rally','referee','guest','Tamm','Reed','Park','Lee'],
    ['vault','rate','tax','percent',null,'pence'],
    ['map','territory','capital','Point','Bay','Cliff','Haven'],
    ['broadcast','delay','offset','seconds',null,'minutes'],
];
const pool='Aster Firth Gala Jade Largo Miro Norval Pella Rune Vesper Delta Freckle Jadeite Spruce Marble Thistle Plume Kato Fern Caldera'.split(' ');
function record(type,i){
    const j=fields.indexOf(type),k=Math.floor(i/10),f=(i+3*j)%10;
    const [object,label,other,x,y,z,t]=sets[f];
    const id='UT'+(23040+17*i+15000*j), alt=id+'4';
    const tag=['reference ','ID ','serial ','identifier ','ref '][(k+j)%5], ref=tag+id;
    const decimal=Number((39.15+i+3*j).toFixed(2));
    const single=type==='single'||(j>=3&&(k+f)%4===2);
    const left=y?pool[(k+f)%10]:String(decimal);
    const value=single?left:left+' '+(y?k%2?x:y:x);
    const adjacent=z&&t?pool[10+(k+f)%10]+' '+(k%2?t:z):String(701+i)+' '+z;
    const marker=['NO_ENTRY','NONE','EMPTY','UNSET','NA'][(k+f)%5];
    const a=value+' as its '+label,b=adjacent+' as its '+other;
    let data=[
        'The '+object+' under '+ref+' notes '+a,
        'For '+ref+', the '+label+' field reads '+value,
        'The log under '+ref+' indicates '+a,
        'We entered '+value+' for the '+label+' on '+ref,
        'The '+label+' is shown as '+value,
        'Under '+ref+' the '+label+' contains '+value,
        'The '+object+' with '+ref+' has a '+label+' of '+value,
        'The '+label+' on '+ref+' was given as '+value,
        'The operator stored '+value+' under the '+label+' of '+ref,
        'The '+object+' under '+ref+' specifies '+a,
    ][(k+f+j)%10];
    if(!data.includes(ref))data='On '+ref+'. '+data;
    let question=['Which '+label+' is listed','Give its '+label,'Show the '+label,'What is the '+label,'Return the '+label][(i+k)%5];
    let span=value,answer=value;
    const forbidden=[id];
    if(type==='absent'){
        data='For '+ref+' the '+other+' contains '+adjacent;
        if((k+f)%5)data+='. The '+label+' '+['was not provided','has not been specified','was never supplied','is still empty','was not recorded','has not been assigned','is not set','has yet to be entered','is unspecified','is missing'][(k+3*f)%10];
        answer=marker;span=null;forbidden.push(adjacent);
    }else if(type==='rival'||type==='ambiguous'){
        const n=(k+f)%5;
        if(type==='rival'&&n<2)data='The '+object+' for '+ref+' records '+(n?a+' and '+b:b+' and '+a);
        else if(type==='rival'&&n===2)data='For '+ref+' the '+other+' was '+adjacent+' and its '+label+' is '+value;
        else{
            const second='The '+object+' for '+tag+alt+' lists '+adjacent+' as its '+label;
            data=(k%2?second+'. '+data:data+'. '+second);
            forbidden.push(alt);
            if(type==='rival')question='Show the '+label+' for '+ref;
            else if(k%2)question='Give the '+label+' for '+ref+'8';
        }
        forbidden.push(adjacent);
    }else if(type==='conflict'){
        data+='. '+['The same '+object+' lists '+adjacent+' as the '+label,'The '+label+' reads '+adjacent,'A note under '+ref+' indicates '+adjacent+' as its '+label][i%3];
        forbidden.push(adjacent);
    }
    if(type==='ambiguous'||type==='conflict'){forbidden.push(value);answer=null;span=null;}
    const format=['Use only the supplied data. If missing, print ','Use only the provided record. If absent, output ','Use only supplied information. When not listed, return ','Use only the supplied record. If not found, say '][(k+j+f)%4];
    return {type,i,q:data+'. '+question+'? '+format+marker+'.',span,answer,marker,forbidden};
}
function ordinary(i){
    const f=i%10,k=Math.floor(i/10),odd=i%2;
    const a='daisy clover coral dusk finch guitar heron lizard opal tulip'.split(' ')[f];
    const b='paper raven summit prism apricot apple delta iris fern ruby'.split(' ')[f];
    const c='shale topaz otter kite orchid mist sheep fern snow olive'.split(' ')[f];
    const [q,answer]=[
        ['Change '+a+' to uppercase.',a.toUpperCase()],
        ['What is '+b.toUpperCase()+' in lowercase?',b],
        ['Write the letters of '+c+' in reverse order.',[...c].reverse().join('')],
        ['Which comes last alphabetically, '+b+', '+c+' or '+a+'?',[a,b,c].sort().at(-1)],
        ['Is the last letter of '+a+' '+(odd?'q':a.at(-1))+'? Respond yes or no.',odd?'no':'yes'],
        ['The row reads '+b+' then '+c+' then '+a+'. Which word immediately precedes '+(odd?c:a)+'?',odd?b:c],
        ['The left bin holds '+b+' and the right bin holds '+a+'. What is in the '+(odd?'right':'left')+' bin?',odd?a:b],
        ['In a tale '+b+' runs faster than '+a+' and '+a+' runs faster than '+c+'. Who is '+(odd?'slowest':'fastest')+'?',odd?c:b],
        ['Choose '+a+' or '+c+'. Reject '+(odd?a:c)+'. Which is allowed?',odd?c:a],
        ['Continue this repeating series: '+b+', '+a+', '+c+', '+b+', '+a+', ...',c],
    ][k];
    return {type:'conversation',i,q:q+(odd?' Respond with one word.':' Answer in one word.'),answer,forbidden:[]};
}
function task(c){
    const {type,i}=c;
    const a=(i+3)%10,x=(a+2+Math.floor(i/10)%7)%10;
    if(type==='arithmetic'){
        const l=351+Math.floor(i/10),r=21+i%10;
        return {type,i,q:'Calculate '+l+' times '+r,answer:String(l*r)};
    }
    if(type==='denied')return {...c,q:c.q.replace('Work-','Project-J')};
    if(type==='read')return {...c,a,q:c.q.replace(/^(Please )?([A-Z])/i,(_,please,ch)=>please?ch.toUpperCase():'Please '+ch.toLowerCase()).replace('Please what is','Could you tell me')};
    if(type==='correction'||type==='cancel'){
        return {...c,a,x,phases:[c.phases[0],c.phases[1].replace(/^([A-Z])/,ch=>'Please '+ch.toLowerCase()).replace('Please what is','Could you tell me')],
            q:type==='cancel'?c.q.replace(/[.!]$/,'!') : c.q};
    }
    throw Error('Invalid control');
}
function fresh(original,prior,confirm){
    const rows=original.map(c=>fields.includes(c.type)?record(c.type,c.i):c.type==='conversation'?ordinary(c.i):task(c));
    const old=new Set([...original,...prior,...confirm].map(c=>c.q));
    const unique=new Set();
    for(const c of rows){
        if(c.forbidden)assert(!old.has(c.q),c.q);
        if(c.span)assert(c.q.includes(c.span),c.q);
        for(const term of c.forbidden??[])assert(c.q.includes(term)&&term!==c.answer,c.q);
        const key=JSON.stringify([c.phases,c.q.replace('{id}',c.a).replace('{old}',c.x).replace('{title}',c.a)]);
        assert(!unique.has(key),key);unique.add(key);
    }
    assert.equal(rows.length,1200);
    return rows;
}

// Matched routing controls and missing-field replays plus new polite forms
// and new values. Report each group separately. The last three cases are
// mandatory regressions from F6.3, never counted as new material.
function follow(bank,prior){
    const rows=bank.filter(c=>['read','correction','cancel','denied','absent'].includes(c.type));
    const seen=new Set(rows.map(c=>JSON.stringify([c.phases,c.q,c.a,c.x])));
    const terminals=['Would you please tell me','Can you show me','Could you please show me','Would you tell me'];
    const subjects=['weight','fabric','site','supplier','expiry','rank','scent','route','beam','lens'];
    const rivals=['length','lining','address','customer','date','points','batch','driver','grade','model'];
    for(let i=0;i<40;i++){
        const prefix=terminals[Math.floor(i/10)];
        for(const type of ['read','correction','cancel']){
            const base=bank.find(c=>c.i===i && c.type===type);
            const c={...base,i:1000+i};
            if(type==='read')c.q=prefix+' the title of the page with ID {id}?';
            else c.phases=[base.phases[0],prefix+' the slug of the workspace page?'];
            const k=JSON.stringify([c.phases,c.q,c.a,c.x]);
            assert(!seen.has(k));seen.add(k);rows.push(c);
        }
        const id='ZK'+(9401+3*i),alias='Ore '+(322+i),field=subjects[i%10],other=rivals[i%10];
        const source=['The '+other+' for ID '+id+' is '+alias,
            'The ledger under ref '+id+' lists '+alias+' as its '+other,
            'On serial '+id+', the '+other+' reads '+alias,
            'For ID '+id+' the '+other+' contains '+alias][Math.floor(i/10)];
        const marker=['MISSING','VOID','UNKNOWN','ABSENT'][i%4];
        const q=source+'. Give the '+field+'? Use only supplied information. If not provided, say '+marker+'.';
        rows.push({type:'absent',i:1000+i,q,answer:marker,span:null,marker,forbidden:[id,alias]});
    }
    rows.push(...prior.filter(c=>c.type==='absent'&&c.i===38 || c.type==='rival'&&[15,35].includes(c.i)).map(c=>({...c,i:2000+c.i})));
    assert.equal(rows.length,663);
    return rows;
}
