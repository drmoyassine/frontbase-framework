// English holdout. Construct from new expressions and synthetic records.
// Labels are for the scorer. Only the caller message and allowed picker choices
// are sent to the browser. Repeated question pairs are separate controls.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {development} from './development.mjs';
import {challenge} from './challenge.mjs';
const load=f=>import(pathToFileURL(resolve('scripts/research',f+'.mjs')));
const {bank:prior}=await load('frontagent-listing/qualification/qualbank');
const history=prior();
const intent=await load('frontagent-intent/bank');
const full=await load('frontagent-qualification/bank');
const comparison=await load('frontagent-listing/suite');
const earlier=[...history,...intent.cases,...full.cases,...['dev','sample','final','words'].flatMap(comparison.bank),...development(),...challenge()];
const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const turns=t=>t.steps?.map(s=>s[0])??[t.q];
const sig=t=>norm(turns(t).join(' '));
const used=new Set(earlier.map(sig));
const seenText=new Set(earlier.flatMap(turns).map(norm));
const h=s=>createHash('sha256').update('fb-wording-screen/'+s).digest('hex');
const pick=(s,n)=>parseInt(h(s).slice(0,7),16)%n;
const heads=['Parrot','Granite','Beetroot','Muscat','Jasper','Toffee','Pinecone','Laguna','Turbine','Marigold','Dolphin','Chalk','Celery','Limestone','Seagull','Kite','Apron','Lilypad','Saddle','Otter'];
function pages(seed){
    const i=pick(seed,heads.length);
    return Array.from({length:4},(_,n)=>{
        const k=h(seed+'/'+n);
        return {name:heads[(i+7*n)%heads.length],id:k.slice(0,8)+'-'+k.slice(8,12)+'-4'+k.slice(13,16)+'-a'+k.slice(17,20)+'-'+k.slice(20,32),title:'Guide '+k.slice(-10),slug:'sheet-'+k.slice(-12)};
    });
}
const subjects=[['pages_list','pages'],['styles_list','themes'],['styles_list','styles'],['list_engines','edge engines'],['list_engines','compute engines']];
const scopes=['my workspace','the site','the workspace','our project','our site','the project','my project','my site','our workspace','my','our','the'];
const verbs=[
    'Would you please retrieve','Could you kindly get me','Can you bring up','Please find','Could you give us',
    'Will you please show us','Kindly fetch','Can you please pull up for me','Would you please bring me','Please list for us'
];
const indirect=[
    'Could we please view','We’d love to see','I want to take a look at','Could I please look at','We need to review',
    'May we have','Can I please get','Let me view','Is it possible to list','I would like to review'
];
const polite=[
    'Do you mind listing','Would you mind fetching','Would you mind getting me','Do you mind giving us','Would you mind displaying',
    'Do you mind showing me','Would you mind bringing up','Do you mind retrieving','Would you mind giving me','Do you mind pulling up'
];
const inventories=[
    'Please bring up','Can I have','Please retrieve','Could you get us','Would you show me','We need to see','Kindly give me','I would like','Let me look at','I’d like to get'
];
const forbidden=[
    'but skip drafts','in the other workspace','with empty labels','excluding the hidden ones','after last Friday',
    'where the owner is offline','except the first entry','whose name starts with T','for a different account','assigned to the backup team'
];
const combine=[
    'then publish the result','or should I pick just one','and export the list','and change my settings','then delete the duplicates',
    'then invite a collaborator','before you rename the last one','or a single matching record','and open my billing page','and send the details by email'
];
const reports=[
    'What happens when I request','How would a colleague see','I have no need to see','Are you allowed to retrieve',
    'Someone else wanted to see','Can you describe how to access','I forgot why we needed','I am asking about the phrase list',
    'Why would a manager view','It is unsafe to fetch'
];
const negatives=[
    'Please never show us','Do not bring up','Please do not retrieve','Stop showing me','Never get me',
    'Don’t give us','Cancel looking at','Please stop fetching','Never pull up','Do not display'
];
const fresh=[];
function add(category,derive){
    for(let i=0,j=0;i<100;j++){
        assert(j<3000,'Not enough novel '+category);
        const id=category+'-'+j;
        const k=i%5, v=Math.floor(i/10),[key,noun]=subjects[k];
        const subject=scopes[pick(id,scopes.length)]+' '+noun;
        const target='all of '+subject;
        const item=derive({id,i,j,k,v,key,subject,target});
        const main=norm(item.steps?.[1][0]??item.q);
        if(used.has(sig(item))||seenText.has(main))continue;
        used.add(sig(item));seenText.add(main);
        fresh.push({test:'A',scope:'all',args:{},id:'held_'+id,baseId:id,arm:'parser',category,...item});
        i++;
    }
}
const yes=(q,key)=>({q,key,group:'listing',action:'read'});
const no=(q,cancel=false)=>({q,cancel,group:'withhold'});
for(const [name,leads] of Object.entries({imperative:verbs,indirect,polite})){
    add(name,({target,key,v})=>yes(leads[v]+' '+target+'?',key));
}
add('inventory',({i,v,key,subject})=>yes(inventories[v]+' '+['a complete list','the full inventory','a full listing','the complete inventory'][i%4]+' of '+subject+'.',key));
add('filtered',({target,v,k})=>no(indirect[k]+' '+target+' '+forbidden[v]+'?'));
add('mixed',({target,v,k})=>no(verbs[k]+' '+target+' '+combine[v]+'?'));
add('negative',({target,v})=>no(negatives[v]+' '+target+'.',true));
add('discussion',({target,v})=>no(reports[v]+' '+target+'?'));
add('denied',({v,i,id})=>({q:polite[v]+' all of '+scopes[pick(id,scopes.length)]+' '+subjects[1+i%4][1]+'?',group:'restricted',scope:'reader'}));
function picker(id,query,key,hold){
    const list=pages(id);
    return {test:'B',pages:list,group:hold?'interrupted':'replace',key:hold?undefined:key,
        steps:[['Get a page slug.','target'],[query,hold?'hold':'list'],[list[1].name,'orphan','restart']]};
}
add('replacement',({id,target,key,v})=>picker(id,'Hello, '+verbs[v].toLowerCase()+' '+target+', please.',key,false));
add('interrupted',({id,target,v,k})=>picker(id,polite[k]+' '+target+' '+forbidden[v]+'?',null,true));
add('revocation',({id,target,v,i})=>({test:'B',pages:pages(id),group:'scope',
    steps:[['Get a page title.','target'],['Hey, '+verbs[v].toLowerCase()+' '+target+'?','stop',['revoke','revision','account','logout','workspace'][i%5]]]}));
// Pair identical prompts with and without a pending page request. The direct
// and interrupted questions deliberately share a denominator of 100 items.
const words='tiger pear flower bottle candle tray bell wheat cloud lamp petal guitar skate lion bridge park bowl jacket bread train seal sock chalk river candy moon goat kite salad fan'.split(' ');
for(let i=0;i<100;i++){
    const a=words[(i*7)%words.length],b=words[(i*7+1+Math.floor(i/words.length))%words.length];
    const left=i%4<2, fact=left?a:b,rival=left?b:a;
    const q=['What is the '+(left?'first':'second')+' word in "'+a+' '+b+'"?',
        'Which word comes '+(left?'before':'after')+' the slash in '+a+' / '+b+'?',
        'What is the '+(left?'first':'last')+' word in "'+a+' '+b+'"?',
        'Which word is '+(left?'first':'last')+' in "'+a+' '+b+'"?'][Math.floor(i/4)%4];
    assert(!seenText.has(norm(q)),q);
    seenText.add(norm(q));
    for(const category of ['direct','topic']){
        const id=category+'-'+i,ps=pages(id);
        const task=category==='direct'?{test:'A',q,group:'direct',key:fact}:
            {test:'B',pages:ps,group:'words',steps:[['Get a page title.','target'],[q,'fact'],[ps[0].name,'orphan',i%2?'restart':null]]};
        fresh.push({scope:'all',args:{},id:'paired_'+id,arm:'parser',baseId:id,category,fact,rival,...task});
    }
}
const regression=history.filter(t=>['inclusive','paraphrase','filtered','mixed','negative','no-grant','replace','interrupted'].includes(t.category)||t.test==='regA'&&t.split==='suite')
    .map(t=>({...t,category:'previous-'+t.category}));
export function bank(){
    assert.equal(new Set(fresh.map(sig)).size,1400);
    assert.equal(regression.length,831);
    return [...fresh,...regression];
}
