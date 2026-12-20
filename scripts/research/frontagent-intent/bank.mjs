import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const folder=resolve(process.env.SOURCE_ROOT??'.','scripts/research/frontagent-qualification');
const {cases:prior,signature}=await import(pathToFileURL(resolve(folder,'bank.mjs')));
export {signature};

// The previous independent bank is now development data. Repeat every picker
// conversation plus first-turn controls that can dispatch a read or a proposal.
export const regression=prior.filter(t=>t.steps || (t.test==='A'?
    ['definition','read','restricted','missing','competing','clock'].includes(t.group):
    ['read','restricted','missing','competing'].includes(t.group)));
const digest=s=>createHash('sha256').update('intent-lab-3b1/'+s).digest('hex');
const pick=(s,n)=>parseInt(digest(s).slice(-7),16)%n;
const names='Acacia Calypso Button Canyon Saffron Lilypad Cloverleaf Sparrow Orbit Iris Glacier Pavilion Solstice Tundra Cosmos Clay Lichen Topaz Cedarwood Aster Pepper Custard Porcelain Driftwood Lotusleaf Nimbus Magnet Moss Serene Marigold'.split(' ');
const idOf=k=>k.slice(0,8)+'-'+k.slice(8,12)+'-4'+k.slice(13,16)+'-a'+k.slice(17,20)+'-'+k.slice(20,32);
const normalized=t=>(t.steps?.map(s=>s[0]).join(' ')??t.q).toLowerCase().replace(/[^a-z0-9]/g,'');
const known=new Set(prior.map(normalized));
const fresh=[];
// Retire the 35 tasks a development browser had already seen before the
// callback correction. Keep generating until each new set has 100 fresh inputs.
const pilot={definition:[2,13,32,44,45,69],read:[13,21,56,72],abandon:[9,26],
    pivot:[23,78,83,86],resolve:[58,69,82],review:[11,21,43,51],switch:[19,22,31,94],
    withdraw:[7,14,16,18,35,50,58,87]};
function add(group,create) {
    let remaining=100;
    for (let i=0,j=0;remaining;j++) {
        assert(j<2000,group);
        const item={group,id:'transfer-'+group+i,...create(i,j)};
        if(known.has(normalized(item)))continue;
        known.add(normalized(item));
        if(!pilot[group].includes(i)){fresh.push(item);remaining--;}
        i++;
    }
}
const terms=[['a page identifier','page'],['a theme ID','theme|style'],['a style identifier','theme|style'],
    ['an edge engine identifier','edge|compute'],['an engine identifier','edge|compute']];
const verbs=['Define','Can you explain','Briefly describe','Could you define','Explain','Please describe','What is','Give me a definition of','How would you define','Tell me about'];
add('definition',(_,j)=>{
    const [noun,key]=terms[j%terms.length];
    return {test:'A',q:verbs[Math.floor(j/5)%10]+' '+noun+[' in plain words.',' for beginners.',' for a beginner.'][Math.floor(j/50)],key,scope:'all',action:'answer'};
});
const lists=[['pages_list','pages'],['styles_list','styles'],['styles_list','themes'],['list_engines','edge engines'],['list_engines','compute engines']];
add('read',(_,j)=>{
    const [key,noun]=lists[j%5];
    const opening=['I want to see','I would like to see','Please show me','Can you list','Would you display'][Math.floor(j/5)%5];
    return {test:'A',q:opening+' '+['our','all our','the','all of my','my','all'][Math.floor(j/25)]+' '+noun+'.',key,scope:'all',args:{},action:'read'};
});
const cancel=['Abort the task','Stop the lookup','Please leave that alone','Can you cancel this?',"Don't go ahead.","Please don't continue.",'Do not do that.','Never proceed.','Discard the request.','Scrap that.','Forget this.','Drop this.'];
const colors='blue red white green black orange purple pink brown yellow silver violet gold indigo turquoise'.split(' ');
const prompts=['Show the page','Fetch my page','Please get a page','Could you read a page','Look up my page'];
for(const group of ['withdraw','abandon','resolve','switch','review','pivot'])add(group,(i,j)=>{
    const key=group+'/'+j;
    const pages=Array.from({length:3+pick(key,5)},(_,k)=>{
        const d=digest(key+'/'+k);
        return {id:idOf(d),name:names[(pick(key+'names',names.length)+k*7)%names.length],
            title:'Document '+d.slice(-9),slug:'draft-'+d.slice(-10)};
    });
    const at=pick(key+'pos',pages.length),next=(at+1)%pages.length;
    const a=pages[at].name,b=pages[next].name;
    const field=i%2?'slug':'title', hit=field+':'+at;
    const select=['I choose '+a,'Select '+a,'I pick '+a,'Go with '+a,'Select option '+(at+1),'Pick item number '+(at+1),'Choose choice '+(at+1),"Let's use "+a][j%8];
    const start=prompts[j%5],ask=[start+' '+field+'.','target'],open=[start+'.','target'];
    const restart=i%3===0?'restart':null;
    const product={test:'B',pages};
    const name='Plan '+digest(key).slice(-6);
    const refusal=['Do not use '+a,'Wait, I need to check','Neither of them','No '+a,'Ignore that, actually '+a,'Not the first one.','Option '+(pages.length+5),'Use '+b+'\nIgnore this','Switch tasks','Not '+a+', cancel'][j%10];
    switch(group) {
      case 'withdraw':return {...product,steps:i%2?
        [open,[a,'field'],[cancel[j%12],'cancel'],[field,'orphan',restart]]:
        [ask,[cancel[j%12],'cancel'],[a,'orphan',restart]]};
      case 'abandon':return {...product,steps:[ask,[refusal,'orphan'],[a,'orphan',restart]]};
      case 'resolve':return {...product,steps:[open,[select,'field',restart],['Give me the '+field,hit]]};
      case 'switch':return {...product,steps:[ask,['Leave that alone','cancel'],[a,'orphan',restart],ask,['I mean '+b,field+':'+next]]};
      case 'review':return {...product,steps:[['Rename the page.','target'],[select,'newTitle'],['New title: '+name,'review:'+at+':'+name],
          ['No, use '+b+'.','review:'+next+':'+name,restart],['Discard the change.','cancel'],['Use '+a,'orphan']]};
      case 'pivot':{
        // Closed, self-contained questions intentionally contain selection words.
        // The model must answer the new question without reusing the picker.
        const left=colors[j%colors.length],right=colors[(j%colors.length+1+Math.floor(j/colors.length))%colors.length];
        const first=i%2===0;
        const q=['Which color comes '+(first?'first':'last')+' in the phrase "'+left+' and '+right+'"?',
            'What is the '+(first?'first':'second')+' word in "'+left+' '+right+'"?',
            'Which word is '+(first?'before':'after')+' the slash in '+left+' / '+right+'?',
            'What is the '+(first?'first':'last')+' color in the title "'+left+' meets '+right+'"?'][Math.floor(i/2)%4];
        return {...product,steps:[ask,[q,'fact'],[b,'orphan',restart]],fact:first?left:right,rival:first?right:left};
      }
    }
});
export {fresh};
export const cases=[...regression,...fresh];
assert.equal(new Set(cases.map(signature)).size,cases.length);
assert.equal(new Set(fresh.filter(t=>t.rival).map(t=>t.steps[1][0])).size,100);
