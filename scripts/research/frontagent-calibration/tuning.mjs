// Sprint 3D. Development questions. The native pair is fixed by order.
import {materialize,exportBank} from './bank.mjs';
import {pathToFileURL} from 'node:url';
export const tuning=materialize('tune',[
 ['literal','What is the second word of "Orbit Tea Junction"?','Tea'],
 ['literal','Return the word after the slash in "wave/path".','path'],
 ['literal','What is the first word in the title "Copper Iris"?','Copper'],
 ['literal','Please extract the third word from "Tea Frost Ice Grove".','Ice'],
 ['arithmetic','What is 13 plus 48?',61],
 ['arithmetic','Calculate 156 / 12.',13],
 ['arithmetic','Please compute 255 minus 28.',227],
 ['arithmetic','How much is 19 times 7?',133],
 ['lookup','Which code is current for Harbor?','BEAM',[['Harbor','previous','STAR'],['Larch','current','WIND'],['Harbor','current','BEAM']],['STAR','WIND']],
 ['lookup','What was the previous version at Willow?',17,[['Willow','current','20'],['Willow','previous','17'],['Slate','previous','14']],[20,14]],
 ['lookup','Give me the approved color for Pearl.','rose',[['Pearl','approved','rose'],['Pearl','draft','gold'],['Stone','approved','blue']],['gold','blue']],
 ['lookup','For Amber, what is the current zone?','East',[['Jet','current','North'],['Amber','previous','West'],['Amber','current','East']],['North','West']],
 ['missing','How much does a batch of 15 cups weigh?', 'ASK'],
 ['missing','What is the approved size for Park?', 'ASK',[['Park','approved','large'],['Park','approved','small'],['Lane','draft','medium']],['large','small','medium']],
 ['missing','What is the current rate at Reef?', 'ASK',[['Oak','current','17'],['Birch','current','25']],[17,25]],
 ['missing','Which tray costs least and fits at least 18 jars?','ASK',[['Moon','capacity 12','cost 11'],['Sol','capacity 16','cost 15']],['Sol','Moon']],
 ['composition','A batch includes 25 packets with 13 seeds each. We removed 24 seeds. How many seeds remain?',301],
 ['composition','We have 14 rows of 22 chairs plus 12 spare chairs. How many chairs in total?',320],
 ['composition','There are 15 packs of 17 cards. We gave away 38 cards. How many are left?',217],
 ['composition','Our count is 11 crates of 26 tins each and 5 extra tins. How many tins?',291],
 ['comparison','Which is the cheapest space for at least 14 desks? Give the name.','Gold',[['Gold','capacity 14','cost 19'],['Bronze','capacity 12','cost 17'],['Lime','capacity 18','cost 29']],['Bronze','Lime']],
 ['comparison','Name the lowest cost option with capacity for 50 or more boxes.','Aeon',[['Flux','capacity 49','cost 31'],['Aeon','capacity 54','cost 53'],['Zephyr','capacity 50','cost 74']],['Flux','Zephyr']],
 ['comparison','Pick the cheapest cabin for 4 people.','Sea',[['Sage','capacity 6','cost 199'],['Sky','capacity 3','cost 91'],['Sea','capacity 4','cost 172']],['Sky','Sage']],
 ['comparison','Choose the least expensive plan with at least 30 seats. Return its name.','Green',[['Green','capacity 33','cost 11'],['Glow','capacity 40','cost 17'],['Light','capacity 28','cost 5']],['Glow','Light']]
]);
// Complete the paired multi-step family after observing a gap in quantity detection.
for(const row of tuning)if(row.kind==='composition')row.paired=true;
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)exportBank('tune',tuning);
