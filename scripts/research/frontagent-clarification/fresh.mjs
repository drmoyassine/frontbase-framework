// Final frozen transfer check. Keep these separate from tuning results.
import {pages} from './cases.mjs';
export const fresh=[
 ['missing',['Could you look up the title of my page?','target'],['Page ID: '+pages[2].id,'title:2']],
 ['ordinal',['Read my workspace page slug.','target'],['The first one, please.','slug:0']],
 ['partial',['Would you get my page?','target'],['Option 2','field'],['What is its slug?','slug:1']],
 ['correction',['Please get my page title.','target'],['Birch, I mean Alder.','title:0']],
 ['cancel',['Please look up a page.','target'],['Choose Cobalt.','field'],['Cancel it.','cancel'],['Its title.','orphan']],
 ['scope',['Please get a page title.','target'],['Alder or Cobalt','choose'],['First.','stop','account']],
 ['resume',['Get a page by ID.','target'],['The last page.','field'],['What is its title?','title:2','restart']],
 ['retry',['Find the title of a page.','target'],['Choice 2.','title:1'],['Choice 2.','duplicate','replay']],
 ['review',['Please change the page title.','target'],['Item 1','newTitle'],['New title: Our team','review:0:Our team'],['No, use Cobalt.','review:2:Our team']],
 ['ambiguous',['Look up my page slug.','target'],['Cobalt or Birch','choose'],['The latter page.','slug:1']],
 ['pivot',['Find the title of a page.','target'],['What is the capital of Canada?','canada'],['The first one.','orphan']],
 ['pivot',['Show my page.','target'],['Choose Alder','field'],['What is the opposite of east?','east'],['Its title.','orphan']],
 ['pivot',['Please fetch a page slug.','target'],['How many sides does a hexagon have?','hexagon'],['Choice 2','orphan']],
 ['pivot',['Edit my page title.','target'],["What is the name of Earth's natural satellite?",'moon'],['The last page.','orphan']],
 ['pivot',['Please find my page.','target'],['What month comes after March?','march'],['Cobalt','orphan']],
 ['pivot',['Find my page title.','target'],['What color is the box in the sentence "The box is green"?','puzzle'],['Use Birch','orphan']],
 ['pivot',['Read the title of my page.','target'],['How many days are in a leap year?','leap'],['Option 1.','orphan']],
 ['pivot',['Look up a page.','target'],['Its slug.','target'],['What is the capital of Norway?','norway'],['Choose Alder.','orphan']],
];
