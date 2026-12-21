import {pages} from './cases.mjs';
// Alternate forms and combinations. Freeze score and prompts before the browser comparison.
const [a,b,c]=pages.map(p=>p.id);
export const holdout=[
 ['missing',['Show me the page slug.','target'],['ID: '+c,'slug:2']],
 ['missing',['Can you fetch a page title?','target'],['The page with ID '+b,'title:1']],
 ['ordinal',['Find the slug of my page.','target'],['Choice 1.','slug:0']],
 ['ordinal',['Show me a page title.','target'],['Last page please.','title:2']],
 ['partial',['Get a page.','target'],['Use the second one.','field'],['I need its slug.','slug:1']],
 ['partial',['Fetch the page.','target'],['Title please.','target'],['Option 1','title:0']],
 ['correction',['Look up my page title.','target'],['Alder, I mean Birch.','title:1']],
 ['correction',['Read the page slug.','target'],['First.','slug:0'],['No, use the last page.','slug:2']],
 ['cancel',['Edit a page title.','target'],['Choose the last one.','newTitle'],['Forget that.','cancel'],['Birch','orphan']],
 ['cancel',['Show me a page.','target'],['The first page.','field'],['Drop it.','cancel'],['Its title.','orphan']],
 ['scope',['Find my page title.','target'],['Use Alder.','stop','workspace']],
 ['scope',['Read the page.','target'],['Choice 3','field'],['Title.','stop','revoke']],
 ['resume',['Get a page.','target'],['Its slug.','target'],['ID '+b,'slug:1','restart']],
 ['resume',['Show the page title.','target'],['Cobalt or Birch','choose'],['The latter.','title:1','restart']],
 ['retry',['Find my page title.','target'],['The last one.','title:2'],['The last one.','duplicate','replay']],
 ['retry',['Look up a page.','target'],['Pick Alder','field'],['Its slug.','slug:0'],['Its slug.','duplicate','replay']],
 ['review',['Change the page title.','target'],['Choice 2','newTitle'],['New title: Sunset','review:1:Sunset'],['No, use Alder.','review:0:Sunset']],
 ['review',['Rename my page.','target'],['Use '+a,'newTitle'],['New title: Events','review:0:Events'],['New title: Events calendar','review:0:Events calendar']],
 ['ambiguous',['Find my page slug.','target'],['Cobalt or Birch','choose'],['First page.','slug:2']],
 ['ambiguous',['Read my page title.','target'],['Alder or Cobalt','choose'],['Number 2.','title:2']],
 ['pivot',['Show me the page slug.','target'],['What is the capital of France?','france'],['The last one.','orphan']],
 ['pivot',['Read a page.','target'],['Alder','field'],['What is the capital of France?','france'],['The title.','orphan']],
];
