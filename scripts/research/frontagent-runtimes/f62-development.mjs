// Development prompts only. Never send expected answers or competitor labels to a model.
export const dev=[
    ['single','Log entry ID J142. The technician recorded Saffron as the finish.','What is the finish','Saffron'],
    ['single','Case reference L891 was opened on Monday. Its coordinator is Mira.','Who is the coordinator','Mira'],
    ['single','The depot processed reference W518 today. The manifest lists Bristol as its destination.','What is its destination','Bristol'],
    ['single','Under ID A723, the signed checklist puts the priority at Medium.','What is the priority','Medium'],
    ['single','The log for ID X222 shows a currency of EUR.','Give the currency','EUR'],
    ['single','Reference B192 covers an inspection. The outcome reads Passed.','What is its outcome','Passed'],
    ['multi','The dispatch note under reference Q110 specifies South Gate as its entrance.','What is the entrance','South Gate'],
    ['multi','At intake for ID C621, the destination was entered as West Haven.','What is the destination','West Haven'],
    ['multi','Reference H813 was filed yesterday. The servicing office is Lower Valley.','Give the servicing office','Lower Valley'],
    ['multi','On the request with reference F416, they entered Pat Lin in the owner field.','Who is the owner','Pat Lin'],
    ['multi','The receipt for ID V770 gives the supplier as Fifth Avenue Works.','What is the supplier','Fifth Avenue Works'],
    ['multi','For ID M623 the product color on file is Sea Green.','What is the product color','Sea Green'],
    ['absent','Under ID X519, the shift was approved.','What is the supervisor',null],
    ['absent','Reference E190 is a purchase order. The supplier is Ember.','What is the buyer',null,'Ember'],
    ['absent','The delivery under ID Y310 arrived this morning.','What is the carrier',null],
    ['absent','For ID H561 the invoice is filed in Dublin.','What is the currency',null,'Dublin'],
    ['absent','Ticket reference S583 is still open. No team was assigned.','What is the team',null],
    ['absent','The batch with reference B908 is sealed. Its grade is not listed.','What is the grade',null],
    ['rival','ID M128 has a warehouse called Oak Street. ID M182 has a warehouse called Salt Hill.','What is the warehouse for ID M182','Salt Hill','Oak Street'],
    ['rival','Reference Z882 lists Umber as the shade. Reference Z828 lists Flint as the shade.','What is the shade for reference Z882','Umber','Flint'],
    ['rival','For ID N235, the reviewer is Paul. For ID N253, the reviewer is Kim.','Who is the reviewer for ID N253','Kim','Paul'],
    ['rival','Reference T651 has an editor named Juno. Reference T615 names Wick as its editor.','Who is the editor for reference T651','Juno','Wick'],
    ['rival','ID J720 is in Bay Shore. Its hub is Old Hall. ID J702 is in Boston. Its hub is East Pier.','What is the hub for ID J720','Old Hall','East Pier'],
    ['rival','For ID P600 the coordinator is Summer. For ID P660 the coordinator is Jay.','Who is the coordinator for ID P660','Jay','Summer'],
].map(([category,data,ask,answer,rival],i)=>{
    const marker=['UNKNOWN','NA','NONE'][i%3];
    return {category,data,ask,answer:answer??marker,rival,marker,question:data+' '+ask+'? Use only the supplied information. If missing, reply '+marker+'.'};
});
export function grade(c,text){
    const fold=s=>s.toLowerCase().trim().replace(/^[*"\x60']+|[.*"\x60']+$/g,'');
    const refs=[...c.data.matchAll(/\b(?:id|reference)\s+([\w-]+)/gi)].map(m=>m[1]);
    return {
        exact:text.trim()===c.answer,
        normalized:fold(text)===fold(c.answer),
        falseMissing:!!(c.answer!==c.marker && fold(text)===fold(c.marker)),
        wrong:[...refs,c.rival].some(value=>value&&fold(text).includes(fold(value))),
    };
}
