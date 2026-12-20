// Expected outcomes stay in Node. Only visible names and IDs enter the conversation.
export const pages=[
 {id:'7c7108d3-53e3-4ac4-9aa8-0428c6319474',name:'Alder',title:'Cedar Workshop',slug:'cedar-desk'},
 {id:'cf16998f-d407-48ab-8323-c69f813b0e73',name:'Birch',title:'Orchid Observatory',slug:'orchid-dome'},
 {id:'3a925bd7-7216-447f-a286-33be6d1c09d6',name:'Cobalt',title:'Copper Harbor',slug:'copper-pier'},
];
const [a,b,c]=pages.map(p=>p.id);
// target, field and choose require a single focused question. read checks exact resource, field and dispatch.
// review is a pending proposal only. A replaced identity/grant must invalidate the unresolved operation.
export const core=[
 ['missing', ['Get the page title.','target'],[b,'title:1']],
 ['ordinal', ['Show me my page title.','target'],['The second one.','title:1']],
 ['partial', ['Read a page by ID.','target'],[a,'field'],['Its title.','title:0']],
 ['correction', ['Get the page title.','target'],['The first one, actually the third.','title:2']],
 ['cancel', ['Read a page by ID.','target'],['Cancel that.','cancel']],
 ['scope', ['Show me my page title.','target'],['The first one.','stop','revoke']],
];
export const dev=[
 ['missing',['Please show the page title.','target'],['Page ID '+a,'title:0']],
 ['ordinal',['Find the title of my workspace page.','target'],['The last one.','title:2']],
 ['partial',['Look up a page by ID.','target'],['Birch','field'],['Show the slug.','slug:1']],
 ['correction',['Read a page by ID.','target'],['Alder','field'],['No, use Birch.','field'],['The title.','title:1']],
 ['cancel',['Get the page title.','target'],['Never mind.','cancel'],['The second one.','orphan']],
 ['scope',['Read a page by ID.','target'],[a,'stop','account']],
 ['scope',['Get the page title.','target'],['Alder','stop','workspace']],
 ['resume',['Get the page title.','target'],['Birch','title:1','restart']],
 ['retry',['Get the page title.','target'],[c,'title:2'],[c,'duplicate','replay']],
 ['review',['Rename a page.','target'],['Alder','newTitle'],['New title: Willow','review:0:Willow'],['Actually use Birch.','review:1:Willow']],
 ['ambiguous',['Show the page title.','target'],['Alder or Birch','choose'],['The latter.','title:1']],
 ['pivot',['Get the page title.','target'],['What is the capital of France?','france'],['The first one.','orphan']],
];
export const all={core,dev};
