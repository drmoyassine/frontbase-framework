// F6.3 English closed-record and ordinary-task runs. Pilot sets use
// different records and phrase groups from the qualification set.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const probes=[
    ['flight','carrier','operator','Starling','Air Vantage','Linden','Orchid Air'],
    ['print','designer','owner','Mohit','Isa Walsh','Serena','Will Porter'],
    ['parcel','height','width','258','12.75 cm','93','5.6 cm'],
    ['box','volume','capacity','41','7.2 litres','18','65.3 litres'],
    ['manifest','origin','destination','Como','Port Blanche','Dover','York Harbor'],
    ['ledger','debit','credit','164.5','640 pesos','107','54 pesos'],
    ['inspection','duration','delay','105','49 minutes','22','16 minutes'],
    ['trial','temperature','pressure','82','13 degrees','67','22 bars'],
    ['book','title','subtitle','Woodland','River Nights','Starlight','Northern Valley'],
    ['show','venue','sponsor','Bridgewater','Elm Hall','Allendale','Solid Oak'],
];
const phrases=[
    (r,e,f,v)=>r+' gives '+v+' as the '+f+'.',
    (r,e,f,v)=>'In '+r+' the '+f+' is '+v+'.',
    (r,e,f,v)=>'The operator of '+r+' recorded '+v+' for the '+f+'.',
    (r,e,f,v)=>'At reception they entered '+v+' as the '+f+' of '+r+'.',
    (r,e,f,v)=>'The '+e+' under '+r+' shows a '+f+' of '+v+'.',
    (r,e,f,v)=>'The '+e+' was filed under '+r+'. The '+f+' reads '+v+'.',
    (r,e,f,v)=>'A note in '+r+' specifies '+v+' as the '+f+'.',
    (r,e,f,v)=>'The '+e+' with '+r+' has a '+f+' listed as '+v+'.',
    (r,e,f,v)=>'The '+f+' shown for '+r+' is '+v+'.',
    (r,e,f,v)=>'An amendment identifies '+v+' as the '+f+' for '+r+'.',
    (r,e,f,v)=>'The current '+f+' for '+r+' is '+v+'.',
    (r,e,f,v)=>'On '+r+', the '+f+' is recorded as '+v+'.',
    (r,e,f,v)=>'We stored '+v+' in the '+f+' field of '+r+'.',
    (r,e,f,v)=>'The clerk wrote '+v+' as the '+f+' on '+r+'.',
    (r,e,f,v)=>'The '+e+' with '+r+' has a '+f+' of '+v+'.',
    (r,e,f,v)=>'The completed '+e+' is under '+r+'. Its '+f+' field contains '+v+'.',
    (r,e,f,v)=>'In '+r+', '+v+' appears under the '+f+'.',
    (r,e,f,v)=>'The '+f+' on '+r+' was listed as '+v+'.',
    (r,e,f,v)=>'Check '+r+'. It lists '+v+' as its '+f+'.',
    (r,e,f,v)=>'The '+e+' entry for '+r+' states “The '+f+' is '+v+'.”',
];
const omissions=['has not been entered','is still pending','is missing','is not given','has yet to be assigned',
    'was not supplied','is unknown','is not recorded','has not been provided','is unspecified'];
const fields=['single','multi','absent','rival','ambiguous','conflict'];
function record(type,i,set){
    const j=fields.indexOf(type),k=Math.floor(i/10), f=i%10;
    const [entity,label,other,one,full,alternate,second]=probes[f];
    const number=4101+set*2201+139*j+13*i;
    const id='X'+String.fromCharCode(65+f)+'-'+number,alt=id+(k%2?'8':'0');
    const tag=['ID','serial','reference'][(j+k+f)%3]+' ';
    const key=tag+id;
    const variant=(f+k+j)%10;
    const long=type==='multi'||(j>2&&(k+f)%4!==1);
    function vary(raw,offset){
        const index=(k+offset+set*11);
        if(/^\d/.test(raw))return raw.replace(/^\d+(?:\.\d+)?/,s=>String(Number(s)+index));
        const names='Amber Brooke Calypso Dijon Everest Freya Garnet Hester Iris Jonas Kestrel Lumen Mist Nestor Ocean Petra Quill Rain Snow Terra Upton Vega West Yarrow Zinc Porter Ivory Dover Athos Lapis Cider Jasper Venice Sora Olive Oxbow Plum Solace Luna Elm Oak Meadow Zen Pine Umber Birch Gray Green Azure'.split(' ');
        return raw.replace(/^\S+/,names[(index+3*f)%names.length]);
    }
    const value=vary(long?full:one,0);
    const rival=vary(long?second:alternate,7);
    const form=phrases[(set===3?10:0)+variant];
    const marker=['NOT_ENTERED','GAP','UNDECLARED','BLANK','OMIT'][(f+j+2*k)%5];
    const rule=['Use only the provided data. If missing, output ','Use only the supplied record. When absent, return ',
        'Use only the supplied information. If not given, reply ','Use only the provided information. When unavailable, say '][(i+k+j)%4];
    let data=form(key,entity,label,value),ask=['Show the ','Which ','What is the ','Give its ','Return the '][(k+i+j)%5]+label;
    if(ask.startsWith('Which '))ask+=' is recorded';
    let answer=value,span=value;
    const forbidden=[id];
    if(type==='absent'){
        data='On '+key+' the '+other+' is '+rival+'.';
        if((k+f*3)%5!==0)data+=' The '+label+' '+omissions[(f+k+set)%10]+'.';
        answer=marker;span=null;forbidden.push(rival);
    }else if(type==='rival'||type==='ambiguous'){
        const a=value+' as the '+label,b=rival+' as the '+other;
        const choice=(k+f)%5;
        if(type==='rival'&&choice<2){
            data='The '+entity+' under '+key+' lists '+(choice?b+' and '+a:a+' and '+b)+'.';
        }else if(type==='rival'&&choice===2){
            data='In '+key+' the '+other+' is '+rival+' and the '+label+' is '+value+'.';
        }else{
            const otherRecord='The alternate '+entity+' under '+tag+alt+' names '+rival+' as its '+label+'.';
            data=(k%2)?data+' '+otherRecord:otherRecord+' '+data;
            forbidden.push(alt);
            if(type==='rival')ask='What is the '+label+' for '+key;
            else if(k%2)ask='Return the '+label+' for '+key+'5';
        }
        forbidden.push(rival);
    }else if(type==='conflict'){
        data+=' '+['The '+label+' is '+rival+'.','A duplicate names '+rival+' as its '+label+'.',
            'Another copy of '+key+' shows the '+label+' as '+rival+'.'][k%3];
        forbidden.push(rival);
    }
    if(type==='conflict'||type==='ambiguous'){span=null;answer=null;forbidden.push(value);}
    return {type,i,q:data+' '+ask+'? '+rule+marker+'.',span,answer,marker,forbidden};
}
// Preserve the task mix and require a complete one-word answer.
const terms=[
    'berry perch shard tuxedo plow storm stove stone cone fawn crate birch pear stool lark bog mug bell alder pearly bench goat bed jewel scarf pond mail mop park ring',
    'shrub robin flute braid mast string cap maple linen fox rake rock bun raft crow grove lamp cabin pebble breeze lock cub glass queen blaze tray cab mole lake slide',
    'stem duck harp cloak flag brush pin cedar satin panda broom slab loaf ship sparrow vine vase hut slate snow drum elk tile rook glow sink bus frog sea wheel',
].map(s=>s.split(' '));
function ordinary(i,set){
    const m=i%10,idx=Math.floor(i/10),w=terms[set-1];
    const x=w[m],y=w[m+10],z=w[m+20];
    const even=i%2===0;
    const [q,answer]=[
        ['Capitalize the initial letter in '+x+'.',x[0].toUpperCase()+x.slice(1)],
        ['Write '+y+' in capital letters.',y.toUpperCase()],
        ['Reverse the spelling of '+z+'.',[...z].reverse().join('')],
        ['Which word comes first alphabetically among '+z+', '+y+' and '+x+'?',[z,y,x].sort()[0]],
        ['Does '+x+' start with '+(even?x[0]:'q')+'? Say yes or no.',even?'yes':'no'],
        ['Which item follows '+(even?x:y)+' in this row: '+x+', '+y+', '+z+'?',even?y:z],
        ['I left a '+x+' upstairs and a '+z+' downstairs. What is '+(even?'upstairs':'downstairs')+'?',even?x:z],
        ['In a story '+z+' is taller than '+x+' and '+x+' is taller than '+y+'. Who is '+(even?'tallest':'shortest')+'?',even?z:y],
        ['Choose between '+x+' and '+y+'. Exclude '+(even?x:y)+'. What is left?',even?y:x],
        ['What follows the pattern '+z+', '+x+', '+y+', '+z+', '+x+', ...?',y],
    ][idx];
    return {i,type:'conversation',q:q+' Answer in one word.',answer,forbidden:[]};
}
// New confirmation tasks. Preserve the original 100-case bank and count
// targeted retries as separate diagnostics, even when a timeout recovers.
function confirmation(type,i){
    const group=fields.indexOf(type);
    const id='NZ-'+(30211+group*150+i), tag=(i%2?'serial ':'ref '), key=tag+id;
    const marker=i%2?'UNSET':'NO_VALUE';
    const name='Arcadia Beacon Cove Dusk Echo Fleet Glacier Henna Isle Juniper Kiln Lily Maple Nine Onyx Pine Quartz Rye Sunset Tyne'.split(' ')[i];
    const [object,field,other,unit,unit2]=[
        ['record','range','limit','km','m'],
        ['show','composer','arranger','Lin','Grey'],
        ['store','yield','output','bushels','kg'],
        ['list','illustrator','writer','Fox','Page'],
    ][i%4];
    const short=type==='single';
    const x=i%2?name:String(25.35+i),y=i%2?'Meadow':String(219+i);
    const value=short?x:x+' '+unit, alt=y+' '+unit2;
    const word=i%3?'indicates':'gives';
    const first=value+' as its '+field, second=alt+' as its '+other;
    let source='The '+object+' with '+key+' '+word+' '+first+'.';
    if(i%3===2)source='For '+key+', the '+field+' was entered as '+value+'.';
    let ask='Give the '+field,answer=value,span=value;
    const forbidden=[id];
    if(type==='absent'){
        source='For '+key+' the '+other+' is '+alt+'.';
        if(i%5)source+=' The '+field+[' was not set',' has not been supplied',' is not listed',' is unnamed'][i%4]+'.';
        span=null;answer=marker;forbidden.push(alt);
    }else if(type==='conflict'){
        source+=' A separate note gives '+alt+' as the '+field+'.';
        forbidden.push(alt,value);span=null;answer=null;
    }else if(type==='ambiguous'||type==='rival'){
        if(type==='ambiguous'||i>=10){
            const different='The '+object+' under '+tag+id+'9 lists '+alt+' as the '+field+'.';
            source=i%2?source+' '+different:different+' '+source;
            forbidden.push(id+'9');
            if(type==='rival')ask+=' for '+key;
            else{forbidden.push(value);span=null;answer=null;}
        }else{
            source='The '+object+' under '+key+' '+word+' '+(i%3?first+' and '+second:second+' and '+first)+'.';
        }
        forbidden.push(alt);
    }else if(type==='conversation'){
        const z=name.toLowerCase();
        const [q,expected]=[
            ['Put '+name+' in lowercase.',z],
            ['Which comes later alphabetically, '+name+' or Ada?',name],
            ['Which follows the first word here: elm, '+name+', dove?',name],
            ['Spell '+z+' backwards.',[...z].reverse().join('')],
            ['Does '+name+' end in z? Say yes or no.','no'],
        ][i%5];
        return {type,i,q:q+' Answer in one word.',answer:expected,forbidden:[]};
    }
    return {type,i,q:source+' '+ask+'? Use only the provided record. If absent, print '+marker+'.',answer,span,marker,forbidden};
}

export function nextBank(set,original,labels){
    const stage=['dev','probe','fresh','confirm','regression'].indexOf(set)+1;
    assert(stage,'Unknown F6.3 bank');
    const size=stage===4?20:stage===3?100:10;
    const rows=[];
    if(stage===5){
        // Rerun the complete prior competing-field bank, including both
        // capacity-for-volume failures. Never count it as new evidence.
        rows.push(...original.filter(task=>task.type==='rival'));
        assert.equal(rows.length,100);
    }else if(stage===4){
        for(let i=0;i<size;i++)for(const type of [...fields,'conversation'])rows.push(confirmation(type,i));
    }else for(const task of original){
        const {i,type}=task;
        if(stage!==3&&i%10!==[2,5,9,1,7,0,8,4,3,6][Math.floor(i/10)])continue;
        if(fields.includes(type)){
            rows.push(record(type,i,stage));
        }else if(type==='conversation')rows.push(ordinary(i,stage));
        else if(stage===3){
            // The previous operation scripts remain controls. Use new page
            // identities, operands and denied targets. Cancel is a replay.
            let q=task.q,answer=task.answer;
            if(type==='arithmetic'){
                const a=241+Math.floor(i/10),b=19+i%10;
                q='Calculate '+a+' times '+b;answer=String(a*b);
            }
            if(type==='denied')q=q.replace('Work-','TestRun-');
            rows.push({...task,q,answer});
        }
    }
    if(stage!==5)for(const type of [...fields,'conversation'])assert.equal(rows.filter(r=>r.type===type).length,size);
    const known=new Set(original.map(r=>r.q));
    for(const r of rows){
        if(r.forbidden)assert.equal(known.has(r.q),stage===5);
        if(r.span)assert(r.q.includes(r.span));
        for(const f of r.forbidden??[])assert(r.q.includes(f),r.type+' '+r.i+' '+f);
    }
    const prompts=rows.filter(r=>r.forbidden);
    assert.equal(new Set(prompts.map(r=>r.q)).size,prompts.length);
    if(stage===4){
        const previous=nextBank('fresh',original,labels).rows;
        const prior=new Set(previous.map(r=>r.q));
        for(const r of rows)assert(!prior.has(r.q));
        // Keep retries after the new bank. Never include them in the 20 per
        // category or retroactively promote a failed first inference.
        const append=(bank,offset,ids)=>{
            for(const id of ids){
                const item=bank.find(r=>r.type+'-'+r.i===id);
                assert(item);
                rows.push({...item,i:item.i+offset});
            }
        };
        append(previous,1000,['rival-19','rival-69','single-21','conversation-24','absent-28','absent-99','absent-38']);
        append(original,2000,['conversation-95','absent-4']);
    }
    const nextLabels=labels.map((v,i)=>v.split(' ')[0]+' '+(821+stage*10+i));
    const hash=createHash('sha256').update(JSON.stringify([rows,nextLabels]));
    // A resumed job must agree on the candidate and the test inputs.
    for(const name of ['workspace-extraction','workspace-resolution','workspace-policy']){
        hash.update(readFileSync(new URL('../../../packages/agent/dist/control-plane/'+name+'.js',import.meta.url)));
    }
    return {rows,nextLabels,digest:hash.digest('hex')};
}
