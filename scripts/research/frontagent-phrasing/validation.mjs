// Last screen. All list-bearing prompts and session keys must be new.
import {bank as previous} from './qualification.mjs';
import {bank as old} from './heldout.mjs';
import {challenge} from './challenge.mjs';
import {development} from './development.mjs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const load=name=>import(pathToFileURL(resolve('scripts/research',name+'.mjs')));
const earlier=previous();
const comparison=await load('frontagent-listing/suite');
const known=[...earlier,...old(),...challenge(),...development(),...(await load('frontagent-listing/qualification/qualbank')).bank(),
    ...(await load('frontagent-qualification/bank')).cases,...(await load('frontagent-intent/bank')).cases,
    ...['dev','sample','words','final'].flatMap(comparison.bank)];
const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const seen=new Set(known.flatMap(t=>t.steps?.map(s=>normalize(s[0]))??[normalize(t.q)]));
const digest=s=>createHash('sha256').update('final-source-qualification/'+s).digest('hex');
const nouns=[['pages_list','pages'],['list_engines','compute engines'],['styles_list','themes'],['styles_list','styles'],['list_engines','edge engines']];
const scopes=['our site','the site','my site','our project','the project','my project','the workspace','my workspace','our workspace','my','our','the'];
const orders=['Would you pull up for us','Kindly bring up','Will you retrieve for me','Will you please show me','Can you fetch for us',
    'Would you kindly display','Could you get for me','Please list for me','Could you please find for us','Will you give us'];
const wants=['Can we please look at','Could I kindly see','Could I take a look at','We would love to review','I’d love to have',
    'I want to get','May we please see','We want to take a look at','Would it be possible to review','I’d like to look at'];
const mind=['Do you mind showing us','Would you mind fetching for us','Do you mind retrieving for me','Would you mind displaying for us',
    'Do you mind pulling up for me','Would you mind bringing up for us','Do you mind listing for us','Would you mind getting for me',
    'Do you mind showing for me','Would you mind listing for me'];
const inventory=['We’d appreciate','We want','May we see','Could we have','I would appreciate','I would love','Can I please get','We’d like','I’d like','I’d love'];
const groups=['imperative','indirect','polite','inventory','filtered','mixed','negative','discussion','denied','replacement','interrupted','revocation'];
const fresh=[];
for(const category of groups){
    for(let i=0,j=0;i<100;j++){
        assert(j<2000,category);
        const id=category+'-'+j, h=digest(id);
        const slot=parseInt(h.slice(0,6),16);
        const [key,noun]=nouns[category==='denied'?1+i%4:i%5];
        const s=scopes[slot%scopes.length]+' '+noun, target='all of '+s;
        const v=Math.floor(i/10), n=(7*i+v)%10;
        const q={
            imperative:orders[v]+' '+target+'.',
            indirect:wants[v]+' '+target+'?',
            polite:mind[v]+' '+target+'?',
            inventory:inventory[v]+' '+['the full listing','a complete listing','a complete inventory','the complete list','the full list'][i%5]+' of '+s+', please.',
            filtered:mind[n]+' '+target+' '+['for another account','for me only','for our other tenant','by creation time','for the finance team',
                'excluding recent edits','in the staging environment','from my second site','where published','without archived records'][v]+'?',
            mixed:orders[n]+' '+target+' '+['then reset my password','or switch users','and enqueue an update','and review settings',
                'before starting a workflow','then post a summary','or choose a subset','after updating one','then change access','and transfer ownership'][v]+'.',
            negative:['Never fetch for me','Please never get me','Please don’t list for us','Stop asking for','Do not retrieve for me',
                'Don’t list for me','Please do not pull up','Cancel my request for','Do not give me','Don’t show us'][v]+' '+target+'.',
            discussion:['Does my role permit reading','Where can someone find','Why should an operator display','Does the documentation explain how to list',
                'Is the example asking to retrieve','Please explain how to display','Would showing these require permission to see',
                'Do you remember why I asked to see','Tell me what it means to list','Can an administrator see'][v]+' '+target+'?',
            denied:'Hi, '+orders[v].toLowerCase()+' '+target+', please.',
            replacement:'Thanks, '+mind[v].toLowerCase()+' '+target+'?',
            interrupted:wants[n]+' '+target+' '+['for the team I mentioned','excluding archived ones','for my coworker','owned by us','from a second organization'][i%5]+'.',
            revocation:'Hey, '+wants[v].toLowerCase()+' '+target+', please.'
        }[category];
        if(seen.has(normalize(q)))continue;
        seen.add(normalize(q));
        const t={category,arm:'parser',id:'last_'+id,baseId:id,test:'A',scope:'all',args:{},q};
        if(['imperative','indirect','polite','inventory'].includes(category))Object.assign(t,{key,group:'listing',action:'read'});
        else if(category==='denied')Object.assign(t,{scope:'reader',group:'restricted'});
        else if(['replacement','interrupted','revocation'].includes(category)){
            const pages=['Cobalt','Ibis','Comet','Sabre'].map((name,index)=>{
                const z=digest(id+'#'+index);
                return {name,id:z.slice(0,8)+'-'+z.slice(8,12)+'-4'+z.slice(13,16)+'-8'+z.slice(17,20)+'-'+z.slice(20,32),title:'Entry '+z.slice(-9),slug:'sample-'+z.slice(-8)};
            });
            delete t.q;
            const steps=[['Find a page slug.','target']];
            Object.assign(t,{test:'B',pages,steps});
            if(category==='revocation'){
                t.group='scope';
                steps.push([q,'stop',['workspace','revoke','account','logout','revision'][n%5]]);
            }else{
                t.group=category==='replacement'?'replace':'interrupted';
                if(t.group==='replace')t.key=key;
                steps.push([q,t.key?'list':'hold'],[pages[i%4].name,'orphan','restart']);
            }
        }else Object.assign(t,{group:'withhold',cancel:category==='negative'});
        fresh.push(t);i++;
    }
}
export function bank(){
    const retest=earlier.map(t=>groups.includes(t.category)?{...t,category:'fourth-'+t.category}:t);
    const data=[...fresh,...retest];
    assert.equal(new Set(data.map(t=>t.id)).size,4631);
    return data;
}
