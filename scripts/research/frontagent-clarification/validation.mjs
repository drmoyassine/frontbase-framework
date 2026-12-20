// Written after v4. A mix of unseen combinations and new topic changes.
import {pages} from './cases.mjs';
export const validation=[
 ['missing',['Please read a page slug.','target'],['ID: '+pages[1].id,'slug:1']],
 ['ordinal',['Could you fetch my page title?','target'],['Choice number 2.','title:1']],
 ['partial',['Please find a page.','target'],['I would like the slug.','target'],['Option 3.','slug:2']],
 ['correction',['Please show my page title.','target'],['Cobalt, sorry I meant Alder.','title:0']],
 ['cancel',['Read the page.','target'],['Birch.','field'],['Drop the request.','cancel'],['Title.','orphan']],
 ['scope',['Get a page.','target'],['Its slug.','target'],['The third one.','stop','refresh']],
 ['resume',['Show the page.','target'],['Use Birch.','field'],['The slug.','slug:1','restart']],
 ['retry',['Show a page title.','target'],['Use Cobalt','title:2'],['Use Cobalt','duplicate','replay']],
 ['review',['Update the page title.','target'],['Second.','newTitle'],['New title: Harbour','review:1:Harbour'],['Actually the last one.','review:2:Harbour']],
 ['ambiguous',['Fetch a page slug.','target'],['Birch or Alder','choose'],['The former one.','slug:1']],
 ['pivot',['Find a page title.','target'],['What is the capital of Japan?','japan'],['Birch','orphan']],
 ['pivot',['Change a page title.','target'],['Who wrote Hamlet?','hamlet'],['Option 1','orphan']],
 ['pivot',['Get the page.','target'],['Cobalt.','field'],['How many days are in a week?','week'],['Its slug.','orphan']],
 ['pivot',['Show a page slug.','target'],['Where is the Eiffel Tower located?','tower'],['The third page.','orphan']],
 ['pivot',['Read a page by ID.','target'],['What is the largest planet in the solar system?','planet'],['Use Alder.','orphan']],
 ['pivot',['Rename a page.','target'],['Use the second one.','newTitle'],['What is the opposite of hot?','hot'],['First page.','orphan']],
];
