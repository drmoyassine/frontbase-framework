// A separate development challenge. These are never used as final prompts.
const resources=[['pages_list','pages'],['styles_list','themes'],['styles_list','styles'],['list_engines','edge engines'],['list_engines','compute engines']];
export function challenge(){
    const ts=[];
    const request=['Could you kindly fetch','Will you bring up','Please show us','Can we please see','I would like to look at','Would you mind pulling up','I’d appreciate a list of','Let us take a look at','Could I get','We would like to see'];
    const modifiers=[' after a name change',' and send them to the client',' except flagged entries',' ordered by owner',' from the other site'];
    for(const [k,[key,name]] of resources.entries())for(const [j,prefix] of request.entries()){
        const target='all of '+['our','the site','my project','the project','the workspace'][(j+k)%5]+' '+name;
        const q=prefix+' '+target;
        ts.push({category:'courtesy',q:q+'?',key,group:'listing',action:'read'});
        ts.push({category:'inventory',q:['Please get me','Bring up','Would you retrieve','Give us','Let us see','Can I have','We want to view','Show us','May I see','Could I view'][j]+' a complete inventory of '+target.slice(7)+', please.',key,group:'listing',action:'read'});
        ts.push({category:'boundary',q:q+modifiers[(j+2*k)%5]+'.',group:'withhold'});
        ts.push({category:'discussion',q:['I was told to show ','Explain how to fetch ','Could you tell me whether I may read ','What happens if I list ','I am not asking for '][Math.floor(j/2)]+target+'?',group:'withhold'});
    }
    return ts.map((t,i)=>({id:'dev2-'+i,baseId:'dev2-'+i,test:'A',args:{},scope:'all',...t}));
}
