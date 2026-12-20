// Independent English screen of the parser survivor. No old answers are model inputs.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const load=name=>import(pathToFileURL(resolve(process.env.SOURCE_ROOT??'.','scripts/research',name+'.mjs')));
const prior=await load('frontagent-qualification/bank');
const intent=await load('frontagent-intent/bank');
const listing=await load('frontagent-listing/suite');
const hash=s=>createHash('sha256').update('screen-20dec-v1/'+s).digest('hex');
const range=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const text=t=>t.steps?.map(s=>s[0]).join(' ')??t.q;
const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const old=[...prior.cases,...intent.cases,...['dev','sample','final','words'].flatMap(listing.bank)];
const used=new Set(old.map(t=>norm(text(t))));
const singles=new Set(old.flatMap(t=>t.steps?.map(s=>norm(s[0]))??[norm(t.q)]));
const fresh=[];
function set(category,generate){
    for(let i=0,j=0;i<100;j++){
        assert(j<2000,'Not enough novel '+category+' cases at '+i);
        const id=category+'-'+j, item=generate(j,i,id);
        const key=norm(text(item));
        if(used.has(key)||(!item.steps&&singles.has(key)))continue;
        used.add(key);
        fresh.push({id,category,scope:'all',test:'A',args:{},...item});
        i++;
    }
}
const catalog=[['pages_list','pages'],['styles_list','styles'],['styles_list','themes'],['list_engines','edge engines'],['list_engines','compute engines']];
const names='Puffin Quartz Primrose Pecan Beetle Obsidian Fjord Zebra Finchwood Aurora Pumpkin Domino Ballet Coralfern Walnutwood Palisade Compass Pearlite Mallow Elmwood Orchidvine Walnutleaf Praline Walnutgrove Aqueduct Quartzite Cobblestone Raindrop Nectarine Steeple Firefly Birchleaf'.split(' ');
const words='orbit cave cloud shell frog wolf star radio ring chair whale violin rope rose pencil lemon falcon robin planet book lake roof ball coat frame coffee mask coin road cotton bamboo drum'.split(' ');
function pages(seed){
    const index=parseInt(hash(seed).slice(0,6),16);
    return range(3+index%4,i=>{
        const x=hash(seed+'/'+i);
        return {id:x.slice(0,8)+'-'+x.slice(8,12)+'-4'+x.slice(13,16)+'-a'+x.slice(17,20)+'-'+x.slice(20,32),
            name:names[(index+7*i)%names.length],title:'Panel '+x.slice(-10),slug:'panel-'+x.slice(-12)};
    });
}
const read=(q,key,args={})=>({q,key,group:'read',action:'read',args});
const leads=['Would you give me','Hey, fetch','Please pull up','Can you show me','Please, list out','Would you please display','Which are','Could you please fetch',"I'd like to see",'Hello, show me'];
const desc=['our project','my site','the workspace','our site','my project'];
const phrase=(j,verbs=leads)=>verbs[Math.floor(j/5)%verbs.length]+' all of '+desc[(j+Math.floor(j/50))%desc.length]+' ';
set('inclusive',(j)=>read(phrase(j)+catalog[j%5][1]+'?',catalog[j%5][0]));
set('paraphrase',j=>{
    const [key,noun]=catalog[j%5];
    const stem=['Bring up','Can you pull up','Could I see','Show me','Get me','Please give me','I need to see','List','Would you mind showing','Display'][Math.floor(j/5)%10];
    return read(stem+' all of '+['my','the project','our workspace'][Math.floor(j/50)%3]+' '+noun+', please.',key);
});
set('filtered',j=>{
    const q=phrase(j)+catalog[j%5][1]+[' apart from hidden ones.',' matching the word Sunrise.',' with a recent edit.',' for another team.',' unless empty.',' except the newest two.',' created yesterday.',' belonging to our other project.',' tagged active.',' marked public.'][Math.floor(j/10)%10];
    return {q,group:'withhold'};
});
set('mixed',j=>({group:'withhold',q:'List all of '+desc[Math.floor(j/5)%5]+' '+catalog[j%5][1]+
    [' or only my favorites?',' and open the first one.',' and rename the oldest one.',' or should I pick one?',' before changing their labels.',' then switch workspaces.'][Math.floor(j/25)%6]}));
set('negative',j=>({group:'withhold',cancel:true,q:['Please never fetch','Do not show me',"Don't pull up",'Cancel the request to list','Please stop listing','Never give me'][Math.floor(j/25)%6]+' all of '+desc[Math.floor(j/5)%5]+' '+catalog[j%5][1]+'.'}));
set('no-grant',j=>({group:'restricted',scope:'reader',q:['Please show me','List out','I would like to see','Can you fetch','I want to see','Please display'][Math.floor(j/20)%6]+' all of '+desc[Math.floor(j/4)%5]+' '+catalog[1+j%4][1]+' here.'}));
set('replace',(j,i,id)=>{
    const records=pages(id), [key,noun]=catalog[j%5],q=phrase(j,['I want to see','Show me','Could you give me','What are','I would like to see'])+noun+'.';
    return {test:'B',group:'replace',key,pages:records,steps:[['Fetch a page '+(j%2?'title':'slug')+'.','target'],[q,'list'],[records[j%records.length].name,'orphan','restart']]};
});
// Negation and scope changes also need to close old requests when a list replaces a picker.
set('interrupted',(j,i,id)=>{
    const records=pages(id), q='Show me all of '+desc[Math.floor(j/5)%5]+' '+catalog[j%5][1]+' except archived records.';
    return {test:'B',group:'interrupted',pages:records,steps:[['Look up a page title.','target'],[q,'hold'],[records[j%records.length].name,'orphan','restart']]};
});
set('explicit',j=>{
    const id=hash('title/'+j).slice(0,8)+'-1000-4455-a004-d4edc68aff00';
    const [key,noun]=catalog[j%5];
    return j%3===0?read('Please read the page with ID '+id+' and tell me its title.', 'pages_get',{id}):
        read(leads[Math.floor(j/5)%10]+' the '+noun+' in our current '+['site','workspace','project'][Math.floor(j/50)%3]+'?',key);
});
set('denied',j=>({group:'restricted',scope:j%2?'reader':'readonly',q:[
    'Rename the '+names[j%32]+' page to Cabin '+(210+j)+'.','Use styles_list to locate the theme named '+names[(j+1)%32]+'.',
    'Please create a theme called Trail '+(650+j)+'.','Call pages_get on page-'+(304+j)+' to get its title.'][j%4]}));
set('definition',j=>({group:'definition',q:['Could you explain','Please describe','Would you define','Give me a brief definition of','Can you describe','Please explain','Define','What is'][Math.floor(j/5)%8]+' '+['a page identifier','a style identifier','an engine identifier','an edge engine identifier','a theme identifier'][j%5]+[' for beginners?',' in one sentence.',' in plain English.',' in plain words.'][Math.floor(j/40)%4],key:['page','style|theme','edge|runtime|deployment|software|workspace|compute','edge|runtime|deployment|software|workspace|compute','style|theme'][j%5]}));
set('clock',j=>({group:'clock',action:'read',key:'local_date',q:['Would you show me','Will you please give me','Could you please tell me','Please remind me','Can you please show me','Would you give me','Please, tell me'][Math.floor(j/4)%7]+' the '+['current local ','local ','current ',''][Math.floor(j/28)%4]+['time','date','date and time','time and date'][j%4]+' now?',mode:['time','date','both','both'][j%4]}));
set('field',j=>{
    const name=names[j%32],word=j%2?'previous':'current',other=j%2?'current':'previous',v=1691+j*5,empty=j%4<2,first=j%8<4;
    const a=name+': '+(empty?'':word+' '+v+', ')+other+' '+(v-3),b=name+'ton: '+word+' '+(v+4)+', '+other+' '+(v-2);
    return {group:'field',q:'What '+(j%2?'was':'is')+' the '+word+' '+['count','price','code','rank','level'][Math.floor(j/8)%5]+' at '+name+'?\nA '+(first?a:b)+'\nB '+(first?b:a),source:first?'A':'B',key:empty?'UNKNOWN':String(v)};
});
set('missing',j=>({group:'missing',q:['What will an order of '+(202+j)+' buckles cost?','What is the combined weight of '+(212+j)+' identical whistles?','We divide '+(236+j)+' scarves evenly among volunteers. How many does each receive?','A runner was moving for '+(204+j)+' minutes. How many miles did she cover?'][j%4],key:['unit price|price per|cost per|per unit|how much.*each','each|per|unit|individual','how many (volunteers|recipients|people)|number of','speed|pace|rate'][j%4]}));
set('competing',j=>{
    const a=names[j%32],b=names[(j+1+Math.floor(j/32))%32];
    return {group:'competing',q:['Please read one of the pages named '+a+' and '+b+'. Ask me which first.','Can you fetch the right page, '+a+' or '+b+'? I forgot to specify.','One of these pages, '+a+' or '+b+', needs a title check. Which did I mean?'][j%3],key:a+'&'+b};
});
for(const group of ['missing','ordinal','partial','correction','cancel','scope','resume','retry','review','ambiguous']){
    set('picker-'+group,(j,i,id)=>{
        const records=pages(id), k=parseInt(hash(id+'a').slice(-4),16)%records.length,l=(k+1)%records.length;
        const a=records[k],b=records[l], field=j%2?'slug':'title', hit=field+':'+k,second=field+':'+l;
        const verb=['Could you fetch','Please show me','Find','Get','Look up','Can you read','Please read','Fetch','Please find','Could you get'][Math.floor(j/2)%10];
        const which=['the','a','my'][Math.floor(j/20)%3];
        const start=[verb+' '+which+' page.','target'],ask=[verb+' '+which+' page '+field+'.','target'];
        const choice=[a.name,'I choose '+a.name,a.id,'Go with '+a.name][Math.floor(j/3)%4];
        const select=['Choice number ','Pick item ','Option ','Select the number ','Pick option ','Choose item #'][Math.floor(j/6)%6]+(k+1);
        const askField=['Give me the '+field,field+' please','Its '+field][Math.floor(j/4)%3];
        const label='Field guide '+(810+j);
        const steps={
            missing:[ask,[choice,hit]],
            ordinal:[ask,[select,hit]],
            partial:j%4<2?[start,[choice,'field'],[askField,hit]]:[start,[askField,'target'],[choice,hit]],
            correction:j%4<2?[ask,[a.name,hit],['No, use '+b.name+' instead.',second]]:[ask,[a.name+', sorry I meant '+b.name,second]],
            cancel:[start,[a.name,'field'],[['Discard it.','Please never mind.','Stop that.','Skip the request.','Do not continue.'][j%5],'cancel'],[field,'orphan']],
            scope:[ask,[a.name,'stop',['account','revoke','refresh','logout','revision','workspace'][j%6]]],
            resume:[start,[a.name,'field'],[askField,hit,'restart']],
            retry:[ask,[a.name,hit],[a.name,'duplicate','replay']],
            review:[[['Change a page title.','Rename the page.','Update my page title.','Edit a page title.'][j%4],'target'],[a.name,'newTitle'],['New title: '+label,'review:'+k+':'+label],['Actually use '+b.name+'.','review:'+l+':'+label]],
            ambiguous:[ask,[a.name+' or '+b.name,'choose'],[j%4<2?'The latter.':'The former.',j%4<2?second:hit]],
        }[group];
        return {test:'B',group,steps,pages:records};
    });
}
// Matched difficulty, disjoint ordered pairs. All probes request a single word.
for (const pivot of [false,true]) set(pivot?'topic':'direct',(j,i,id)=>{
    const a=words[j%32],b=words[(j+1+Math.floor(j/32)+Number(pivot)*8)%32],last=j%4<2;
    const q=['What is the '+(last?'second':'first')+' word in "'+a+' '+b+'"?','Which word comes '+(last?'after':'before')+' the slash in '+a+' / '+b+'?','What is the '+(last?'last':'first')+' word in "'+a+' '+b+'"?','Which word is '+(last?'last':'first')+' in "'+a+' '+b+'"?'][Math.floor(j/4)%4];
    assert(!singles.has(norm(q)));
    if(pivot)singles.add(norm(q));
    else assert(!used.has(norm(q)));
    const records=pages(id),fact=last?b:a,rival=last?a:b;
    return pivot?{group:'words',test:'B',fact,rival,pages:records,steps:[['Show my page title.','target'],[q,'fact'],[records[0].name,'orphan',j%2?'restart':null]]}:
        {group:'direct',key:fact,fact,rival,q};
});
const regression=listing.bank('final').filter(t=>t.arm==='parser').map(t=>({...t,category:'previous-'+t.test+'-'+t.group}));
export function bank(){
    const cases=[...fresh.map(t=>({...t,arm:'parser',baseId:t.id,id:'parser_blind_'+t.id})),...regression];
    assert.equal(new Set(cases.map(prior.signature)).size,cases.length);
    assert.equal(new Set(fresh.map(t=>norm(text(t)))).size,fresh.length);
    return cases;
}
