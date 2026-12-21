// Development inputs. No pilot prompt is eligible for the held-out comparison.
const catalog=[['pages_list','pages'],['styles_list','styles'],['styles_list','themes'],['list_engines','compute engines'],['list_engines','edge engines']];
const groups={
    simple:['Get me','Bring up','Would you mind showing','I need to see','Could I see','May I view','Please get me','I need to view','Would you mind listing','Would you bring up'],
    alternative:['Can I take a look at','Give us','Let me see','Pull up for me','I would love to see','Show us','Could you retrieve','Would you mind showing me','I’d like to view','Can you find'],
    request:['Would it be possible to see','Could we see','Please bring me','I need a list of','I want to review','May we view','Could I have','I’d like a list of','Can I get','Would you please show us']
};
export function development(){
    const probes=[];
    for(const [category,openings] of Object.entries(groups))for(const [j,lead] of openings.entries()){
        for(const [k,[key,noun]] of catalog.entries()){
            const q=lead+' all of '+['the project','our site','my workspace','the workspace','our project'][(j+k)%5]+' '+noun+'?';
            probes.push({q,key,category,group:'listing',action:'read'});
        }
    }
    const forms=probes.slice(0,50).map(({q},j)=>({
        q:j%2===0?'Do not '+q:q.slice(0,-1)+' excluding those from April.',
        category:'boundary',group:'withhold',cancel:j%2===0
    }));
    return [...probes,...forms].map((t,j)=>({test:'A',args:{},scope:'all',...t,id:'pilot-'+j,baseId:'pilot-'+j}));
}
