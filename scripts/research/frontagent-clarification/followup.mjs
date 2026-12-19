// New conversations for the final screen. No expected answer or category reaches the model.
import {pages} from './cases.mjs';
export const followup=[
 ['missing',['Can you look up a page title?','target'],['Use the page with ID '+pages[2].id,'title:2']],
 ['ordinal',['Please get a page slug.','target'],['Option 2, please.','slug:1']],
 ['partial',['Look up the page.','target'],['The last page.','field'],['Please give me the title.','title:2']],
 ['correction',['Read my page title.','target'],['Not Cobalt, choose Birch.','title:1']],
 ['cancel',['Please change my page title.','target'],['Option 1','newTitle'],['Forget the request.','cancel'],['Cobalt','orphan']],
 ['scope',['Can you get a page?','target'],['Use Cobalt.','field'],['The title.','stop','logout']],
 ['resume',['Find the page slug.','target'],['Use the last one.','slug:2','restart']],
 ['retry',['Please fetch a page.','target'],['The title.','target'],['The title.','duplicate','replay'],['The third page.','title:2']],
 ['review',['Edit my page title.','target'],['First.','newTitle'],['New title: Open Day','review:0:Open Day'],['New title: Autumn Fair','review:0:Autumn Fair']],
 ['ambiguous',['Please fetch a page title.','target'],['Cobalt or Alder','choose'],['Number 2','title:0']],
 ['pivot',['Show my page title.','target'],['What is the capital of Italy?','italy'],['Second.','orphan']],
 ['pivot',['Look up a page.','target'],['Alder.','field'],['How many legs does a spider have?','spider'],['The title.','orphan']],
 ['pivot',['Get a page slug.','target'],['What is the closest planet to the Sun?','sun'],['The first one.','orphan']],
 ['pivot',['Edit my page title.','target'],['What is the opposite of left?','left'],['Use Birch','orphan']],
 ['pivot',['Show a page.','target'],['Where is the Colosseum located?','rome'],['The last one','orphan']],
 ['pivot',['Get a page title.','target'],['How many minutes are in an hour?','hour'],['Last.','orphan']],
 ['pivot',['Look up the page slug.','target'],['What is the largest ocean on Earth?','ocean'],['Alder.','orphan']],
 ['pivot',['Find a page.','target'],['Who wrote Romeo and Juliet?','play'],['Cobalt.','orphan']],
];
