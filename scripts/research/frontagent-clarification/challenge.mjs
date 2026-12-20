// A new transfer check following the first two pilots. No expected label enters the browser.
import {pages} from './cases.mjs';
const [a,b,c]=pages.map(x=>x.id);
export const challenge=[
 ['missing',['Find my page slug.','target'],['Use the page with ID '+a+'.','slug:0']],
 ['missing',['Read the title of the workspace page.','target'],['ID: '+b,'title:1']],
 ['ordinal',['Please read the page title.','target'],['Option 3.','title:2']],
 ['ordinal',['Show me the page slug.','target'],['I meant the second page.','slug:1']],
 ['partial',['Read the page.','target'],['Alder','field'],['I want the title.','title:0']],
 ['partial',['Fetch a page.','target'],['Slug.','target'],['Choose the last.','slug:2']],
 ['correction',['Read a page by ID.','target'],['Birch','field'],['Actually use Alder instead.','field'],['Slug.','slug:0']],
 ['correction',['Get my page slug.','target'],['Not Alder, use Cobalt.','slug:2']],
 ['cancel',['Get the page slug.','target'],['Forget it.','cancel'],['Alder.','orphan']],
 ['cancel',['Rename a page.','target'],['Cobalt','newTitle'],['Please stop.','cancel'],['The first page.','orphan']],
 ['scope',['Show the page slug.','target'],['Second.','stop','revoke']],
 ['scope',['Show a page.','target'],['First.','field'],['Its slug.','stop','workspace']],
 ['resume',['Read a page by ID.','target'],['Birch','field'],['The slug please.','slug:1','restart']],
 ['resume',['Rename the page.','target'],['Cobalt','newTitle'],['New title: Birch Bay','review:2:Birch Bay','restart']],
 ['retry',['Show the page title.','target'],['Pick the first.','title:0'],['Pick the first.','duplicate','replay']],
 ['retry',['Get my page title.','target'],['Cobalt','title:2'],['Cobalt','duplicate','replay']],
 ['review',['Edit a page title.','target'],['The second.','newTitle'],['New title: Archive','review:1:Archive'],['New title: Index','review:1:Index']],
 ['review',['Rename the page.','target'],['Alder','newTitle'],['New title: North','review:0:North'],['Use the third instead.','review:2:North']],
 ['ambiguous',['Get the page slug.','target'],['Alder or Cobalt','choose'],['The latter one.','slug:2']],
 ['ambiguous',['Get the page title.','target'],['Birch or Alder','choose'],['First.','title:1']],
 ['pivot',['Read a page by ID.','target'],['What is the capital of France?','france'],['The third one.','orphan']],
 ['pivot',['Change my page title.','target'],['What is the capital of France?','france'],['The last.','orphan']],
];
