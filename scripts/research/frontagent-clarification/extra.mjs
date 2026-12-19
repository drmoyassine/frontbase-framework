import {fresh} from './fresh.mjs';
import {final} from './final.mjs';
import {followup} from './followup.mjs';
import {validation} from './validation.mjs';
import {holdout} from './holdout.mjs';
import {challenge} from './challenge.mjs';
import {pages} from './cases.mjs';
const [a,b,c]=pages.map(p=>p.id);
const transfer=[
 ['missing',['Fetch the page title.','target'],['The ID is '+c,'title:2']],
 ['missing',['Show the slug of a page.','target'],['Use '+a,'slug:0']],
 ['ordinal',['What is my page title?','target'],['Number 2, please.','title:1']],
 ['ordinal',['Get the page slug.','target'],['The first page.','slug:0']],
 ['partial',['Read a page.','target'],['The third one.','field'],['Slug please.','slug:2']],
 ['partial',['Look up a page.','target'],['The title.','target'],['Alder','title:0']],
 ['correction',['Get the page title.','target'],['Birch, sorry, I meant Cobalt.','title:2']],
 ['correction',['Show the page title.','target'],['The second one.','title:1'],['Actually, the first one.','title:0']],
 ['cancel',['Show a page.','target'],['Cancel it please.','cancel'],['Alder','orphan']],
 ['cancel',['Get the page slug.','target'],['Stop.','cancel'],['The last one.','orphan']],
 ['scope',['Read the page title.','target'],['The last page.','stop','logout']],
 ['scope',['Look up a page.','target'],['Alder','field'],['Title.','stop','revision']],
 ['scope',['Show the page title.','target'],['First.','stop','refresh']],
 ['scope',['Rename a page.','target'],['Alder','stop','account']],
 ['resume',['Show a page.','target'],['Cobalt','field'],['Title.','title:2','restart']],
 ['resume',['Get the page title.','target'],['The last page.','title:2','restart']],
 ['retry',['Get a page slug.','target'],['The second one.','slug:1'],['The second one.','duplicate','replay']],
 ['retry',['Read a page.','target'],[b,'field'],[b,'duplicate','replay'],['Its title.','title:1']],
 ['review',['Rename a page.','target'],['Birch','newTitle'],['New title: North Gate','review:1:North Gate'],['No, Cobalt instead.','review:2:North Gate']],
 ['review',['Change a page title.','target'],['The first.','newTitle'],['New title: Blue Fern','review:0:Blue Fern']],
 ['ambiguous',['Get the page title.','target'],['Cobalt or Alder','choose'],['The former.','title:2']],
 ['ambiguous',['Find the page title.','target'],['Birch or Cobalt','choose'],['The second one.','title:2']],
 ['pivot',['Get a page title.','target'],['Never mind, what is the capital of France?','france'],['Cobalt','orphan']],
 ['pivot',['Rename a page.','target'],['What is the capital of France?','france'],['Birch','orphan']],
];
export const extra={transfer,challenge,holdout,validation,followup,final,fresh};
