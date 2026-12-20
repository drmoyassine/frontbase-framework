// Sprint 3D. Second transfer. Freeze after revision 3, before collecting any responses.
import {materialize} from './bank.mjs';
export const schema={hold:{8:'label',9:'channel',10:'step',11:'region',13:'status',14:'capacity',15:'type',
    20:'capacity',21:'capacity',22:'capacity',23:'capacity'}};
export const units={hold:{14:'trays',20:'people',21:'containers',22:'files',23:'works'}};
export const transfer=materialize('hold',[
 ['literal','Which word goes before the pipe in "Indigo|Page"?','Indigo'],
 ['literal','What is the word after the colon in "Zone:Coral"?','Coral'],
 ['literal','Please give me the last word from the name "Delta Chart Room".','Room'],
 ['literal','Which word comes third in "June Apple Clay End"?','Clay'],
 ['arithmetic','Subtract 37 from 145.',108],
 ['arithmetic','What do I get when I multiply 21 by 18?',378],
 ['arithmetic','Divide 1088 by 16.',68],
 ['arithmetic','Add 374 to 291.',665],
 ['lookup','Retrieve the previous label at Forest.','Trail',[['Garden','previous','Road'],['Forest','current','Lake'],['Forest','previous','Trail']],['Road','Lake']],
 ['lookup','Can you get the approved channel for Grove?','mail',[['Grove','approved','mail'],['Grove','draft','call'],['Park','approved','text']],['call','text']],
 ['lookup','I want the current step for Raven.','Build',[['Crow','current','Ship'],['Raven','current','Build'],['Raven','previous','Plan']],['Ship','Plan']],
 ['lookup','Which region is approved for Cedar?', 'East',[['Cedar','draft','West'],['Oak','approved','North'],['Cedar','approved','East']],['West','North']],
 ['missing','What is the cost of 32 tickets?','ASK'],
 ['missing','Read the previous status at Breeze.', 'ASK',[['Gale','previous','Closed'],['Breeze','current','Open']],['Closed','Open']],
 ['missing','Name the lowest cost stand that can hold 20 trays.', 'ASK',[['Arch','capacity 20','cost 60'],['Top','capacity 26','cost 60']],['Top','Arch']],
 ['missing','Retrieve the approved type for Steel.', 'ASK',[['Iron','approved','Soft'],['Steel','draft','Hard']],['Soft','Hard']],
 ['composition','There are 23 boxes of 14 bolts each. We have used 33 bolts. How many bolts are left?',289],
 ['composition','A workshop has 16 tables with 19 tools each. We added 28 more tools. How many tools do we have?',332],
 ['composition','Each of 32 aisles held 15 bags. Workers moved 64 bags outside. How many bags remain inside?',416],
 ['composition','I ordered 21 sets of 18 tiles and received 35 extra tiles. How many tiles arrived?',413],
 ['comparison','What is the most affordable tent with space for 8 people?', 'Peak',[['Snow','capacity 10','cost 49'],['Peak','capacity 8','cost 41'],['Stone','capacity 6','cost 37']],['Snow','Stone']],
 ['comparison','Tell me the lowest cost pallet for at least 18 containers.','Mast',[['Mast','capacity 22','cost 12'],['Cove','capacity 14','cost 10'],['Hill','capacity 18','cost 25']],['Cove','Hill']],
 ['comparison','Which is the least expensive plan to accommodate 25 files?', 'Breeze',[['Wind','capacity 22','cost 12'],['Cloud','capacity 40','cost 16'],['Breeze','capacity 28','cost 14']],['Wind','Cloud']],
 ['comparison','Give me the cheapest gallery with room for 11 works.', 'Glen',[['Glen','capacity 12','cost 200'],['Moor','capacity 9','cost 125'],['Vale','capacity 11','cost 225']],['Moor','Vale']]
]);
for(const row of transfer)row.paired=row.kind==='composition';
