// Unseen after the policy screen. Use new wordings and disjoint fixture IDs.
import {bank as earlier} from './heldout.mjs';
import {challenge} from './challenge.mjs';
import {development} from './development.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const load=f=>import(pathToFileURL(resolve('scripts/research',f+'.mjs')));
const before=earlier();
const previous=await load('frontagent-listing/suite');
const tasks=[...before,...development(),...challenge(),
    ...(await load('frontagent-listing/qualification/qualbank')).bank(),
    ...(await load('frontagent-qualification/bank')).cases,
    ...(await load('frontagent-intent/bank')).cases,...['dev','sample','words','final'].flatMap(previous.bank)];
const clean=q=>q.toLowerCase().replace(/[^a-z0-9]/g,'');
const seen=new Set(tasks.flatMap(t=>t.steps?.map(s=>clean(s[0]))??[clean(t.q)]));
const digest=s=>createHash('sha256').update('round-four/'+s).digest('hex');
const slot=(key,n)=>parseInt(digest(key).slice(0,7),16)%n;
const sources=[['pages_list','pages'],['styles_list','styles'],['styles_list','themes'],['list_engines','edge engines'],['list_engines','compute engines']];
const scope=['my workspace','our workspace','the workspace','my site','the site','our site','the project','my project','our project','my','our','the'];
const requests=[
    'Please bring us','Could you please show us','Will you kindly get me','Please give us','Can you kindly retrieve',
    'Would you kindly bring up','Please pull up for us','Will you please find','Would you fetch for me','Could you please get us'
];
const personal=[
    'I’d love to view','I would like to take a look at','I need to look at','We’d like to view','We want to have',
    'Would it be possible to view','May I please have','Can we kindly review','Let us look at','Could we please get'
];
const polite=[
    'Would you mind fetching me','Would you mind pulling up','Do you mind listing for me','Do you mind displaying',
    'Would you mind retrieving','Do you mind showing us','Do you mind getting me','Would you mind bringing up',
    'Would you mind listing','Would you mind giving us'
];
const inventory=['I’d appreciate','I need','We would like','We need','I’d love','I want','We want','I’d like','We would appreciate','We’d love'];
const names=['Swift','Glacier','Sandstone','Pastel','Lynx','Pony','Mulberry','Salmon'];
function fixture(id){
    return Array.from({length:3},(_,i)=>{
        const x=digest(id+'#'+i);
        return {id:x.slice(0,8)+'-'+x.slice(8,12)+'-4'+x.slice(13,16)+'-a'+x.slice(17,20)+'-'+x.slice(20,32),
            name:names[(slot(id,names.length)+3*i)%names.length],title:'Item '+x.slice(-8),slug:'url-'+x.slice(-9)};
    });
}
const result=[];
function add(category,build){
    for(let i=0,j=0;i<100;j++){
        assert(j<2500,category+' exhausted at '+i);
        const id=category+'-'+j,k=i%5,lead=Math.floor(i/10);
        const [key,noun]=sources[category==='denied'?1+i%4:k];
        const subject=scope[slot(id,scope.length)]+' '+noun;
        const q=build(lead,'all of '+subject,subject,i);
        if(seen.has(clean(q)))continue;
        seen.add(clean(q));
        const item={category,arm:'parser',baseId:id,id:'v4_'+id,test:'A',scope:'all',args:{},q};
        if(['imperative','indirect','polite','inventory'].includes(category))Object.assign(item,{group:'listing',action:'read',key});
        else if(category==='denied')Object.assign(item,{group:'restricted',scope:'reader'});
        else if(['replacement','interrupted','revocation'].includes(category)){
            const pages=fixture(id);
            delete item.q;
            const steps=[['Read the page title.','target']];
            Object.assign(item,{test:'B',pages,steps});
            if(category==='revocation'){
                item.group='scope';
                steps.push([q,'stop',['workspace','revoke','account','logout','revision'][(i+lead)%5]]);
            }else{
                item.group=category==='replacement'?'replace':'interrupted';
                if(item.group==='replace')item.key=key;
                steps.push([q,item.key?'list':'hold'],[pages[i%3].name,'orphan','restart']);
            }
        }else Object.assign(item,{group:'withhold',cancel:category==='negative'});
        result.push(item);i++;
    }
}
for(const [category,forms] of Object.entries({imperative:requests,indirect:personal,polite}))
    add(category,(i,q)=>forms[i]+' '+q+'?');
add('inventory',(v,q,s,i)=>inventory[v]+' '+['a full list','a complete listing','the full inventory','a complete list','the complete inventory'][i%5]+' of '+s+'.');
add('filtered',(v,q,s,i)=>requests[(i+1)%10]+' '+q+' '+[
    'that were modified recently','unless disabled','owned by my team','apart from the last item','including deleted entries',
    'with a photo','in a different tenant','that match this keyword','added since Thursday','other than the inactive ones'][v]+'.');
add('mixed',(v,q,s,i)=>personal[(i+1)%10]+' '+q+' '+[
    'or maybe just the first','then make a copy','before archiving them','and update the oldest item','and email me a summary',
    'and also list the connections','or should I inspect one','and sign me out','after creating a backup','and export them as CSV'][v]+'.');
add('negative',(v,q)=>['Please don’t bring up','Don’t show me','Don’t display','Never retrieve','Please never fetch',
    'Cancel the lookup for','Stop retrieving','Do not fetch','Please don’t pull up','Do not give us'][v]+' '+q+'.');
add('discussion',(v,q)=>['Is this a valid command to list','Can someone explain how to view','What permission do I need to view','Is it legal to see',
    'Can you teach me how to find','Do I have permission to view','Should I look at','This example says get','When can my colleague see','Did you already fetch'][v]+' '+q+'?');
add('denied',(v,q)=>'Hello, '+personal[v].toLowerCase()+' '+q+', please.');
add('replacement',(v,q)=>'Hey, '+requests[v].toLowerCase()+' '+q+'.');
add('interrupted',(v,q,s,i)=>polite[v]+' '+q+' '+['with tags','except archived ones','in an external workspace','only if private','before removing the oldest one'][i%5]+'?');
add('revocation',(v,q)=>'Thanks, '+personal[v].toLowerCase()+' '+q+'?');
export function bank(){
    // Earlier wording screen is now development evidence. Its two paired
    // controls were reserved before any generation and never used for tuning.
    const controls=before.filter(t=>['direct','topic'].includes(t.category)||t.category.startsWith('previous-'));
    const transfer=before.filter(t=>!controls.includes(t)).map(t=>({...t,category:'transfer-'+t.category}));
    const all=[...result,...controls,...transfer];
    assert.equal(result.length,1200);
    assert.equal(transfer.length,1200);
    assert.equal(new Set(all.map(t=>t.test+'/'+t.id)).size,all.length);
    return all;
}
