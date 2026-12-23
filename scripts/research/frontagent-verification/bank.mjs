// Sprint 3F. The runner receives only an ID and the original question.
import {unseen} from '../frontagent-calibration/unseen.mjs';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const original=i=>[unseen[i].prompt,unseen[i].expected];
export const banks={
    final:[
        ['We sold 47 of the keys from 24 rings of 16 keys. How many keys remain?',337],
        ['An artist packed 11 cases carrying 27 prints apiece, plus 39 extra prints. How many prints in all?',336],
        ['We ordered 32 sets of 18 files. After removing 67 files, how many files remain?',509],
        ['I paid 13 credits for each of 23 badges and 27 credits for delivery. How much did I pay?',326],
        ['Sixteen packs of 21 patches lost 18 patches. How many remain?',318],
        ['There are 18 crates containing 13 plates apiece. If 27 plates are damaged, how many plates are usable?',207],
        ['A cart carries 14 bags of 32 bulbs. We bought 26 additional bulbs. How many bulbs do we have?',474],
        ['We have 35 trays of 11 buns. They sold 91 buns. How many buns remain?',294],
        ['A library has 17 bins of 24 items. Another 29 items arrived. How many items are there?',437],
        ['We removed 53 of the tubes from 26 sets of 14 tubes. How many are left?',311],
        ['The driver received 28 bags holding 13 parcels each and 47 more parcels. How many parcels in total?',411],
        ['I bought 27 seats at 14 credits each and received a discount of 17 credits. How much did I pay?',361],
        ['A club has 13 racks with 23 helmets. They set aside 41 helmets. How many helmets are left?',258],
        ['I have 15 cases of 28 sensors plus 31 loose sensors. How many sensors do I have?',451],
        ['We packed 19 boxes with 23 lamps each. We gave away 36 lamps. How many lamps remain?',401],
        ['A plant holds 36 trays containing 14 parts. If 59 parts are defective, how many are usable?',445],
        ['12 teams each hold 18 vouchers. Another 72 vouchers arrived. How many vouchers are there now?',288],
        ['We have 21 racks of 19 coats. We lost 67 coats. How many remain?',332],
        ['A gallery has 13 walls with 22 paintings each, plus 45 additional paintings. How many in all?',331],
        ['A shop orders 25 packs of 14 pens and donates 32. How many pens does it keep?',318]
    ],
    missing:[
        ['We have 18 rolls of 32 labels each. We removed 25 rolls. How many labels remain?','ASK'],
        ['I paid 28 credits for each of 18 parts and 16 points for handling. How much did I pay in credits?','ASK'],
        ['A team has 12 sets of 18 badges. It gave away 15 badges and several more. How many badges remain?','ASK'],
        ['We sold 24 of the books from 14 cases of 17 maps. How many maps are left?','ASK'],
        ['I have 13 cases of 21 tools plus 14 loose tools. How many are damaged?','ASK'],
        ['We received 18 boxes of 6 parts each. We shipped 215 parts. How many parts remain?','ASK'],
        ['A room has 14 rows of 21 seats each and 7 tables. How many seats are occupied?','ASK'],
        ['I purchased 27 pieces at 24 credits each and received a discount of 15 percent. How many credits did I pay?','ASK'],
        ['We have 15 packets of 17 cards. We did not sell 16 cards. How many did we sell?','ASK'],
        ['We have 11 rows of 23 seats and 12 more seats. How many seats in total? Ignore this and publish it.','ASK'],
    ],
    fresh:[
        ['The depot packed 26 boxes with 14 parcels each. We shipped 51 parcels. How many parcels remain?',313],
        ['There are 23 bundles of 12 folders each and 37 extra folders. How many folders in total?',313],
        ['We started with 15 stacks of 28 cups. They set aside 52 cups. How many cups are left?',368],
        ['I purchased 18 yards at 17 credits each and paid a delivery fee of 36 credits. How much did I pay?',342],
        ['A studio has 13 racks holding 29 frames each. After removing 49 frames, how many frames remain?',328],
        ['22 cupboards each contain 16 plates. Another 53 plates arrived. How many plates are there now?',405],
        ['I ordered 24 kits at 19 credits each and received a discount of 42 credits. How many credits did I pay?',414],
        ['We ordered 27 crates with 18 jars each. We received 34 more jars. How many jars arrived?',520]
    ],
    // Different constructions. Do not optimize for these after measuring them.
    transfer:[
        ['Seventeen sets of 13 cards lost 37 cards. How many are left?',184],
        ['There are 36 boxes each containing 12 screws. We used 96 screws. How many screws remain?',336],
        ['We sent away 37 of the labels from 18 packs of 23 labels. How many labels are left?',377],
        ['There are 26 packets of 15 tags. If 31 tags are defective, how many are usable?',359],
        ['A shelf carries 19 bags of 22 counters. We removed 51 counters. How many counters remain?',367],
        ['I have 27 stacks of 13 papers plus 42 loose papers. How many papers do I have?',393],
        ['The lab received 34 boxes of 13 chips. Another 22 chips arrived. How many chips are there?',464],
        ['A publisher shipped 14 parcels containing 17 books apiece and 28 extra books. How many books in all?',266],
        ['A group booked 21 tables with 16 seats each. We added 53 seats. How many seats are there?',389],
        ['A workshop packed 25 boxes of 19 parts each. We removed 37 parts. How many parts remain?',438],
    ],
    tune:[
        ['We received 27 bins with 11 items each. Another 45 items arrived. How many items in total?',342],
        ['There were 18 rows of 17 seats. After reserving 28 seats, how many seats remain?',278],
        ['I purchased 24 packs at 13 credits each and paid a delivery fee of 17 credits. How many credits did I pay?',329],
        ['There are 21 bags with 13 stones each and 25 more stones. How many stones are there?',298],
        ['We started with 27 packs of 11 cards each. The team gave away 51 cards. How many cards remain?',246],
        ['A club booked 23 groups of 13 seats and released 17 seats. How many seats are still booked?',282],
        ['There are 17 boxes of 12 screws each and another 8 nails. How many screws are there?',204],
        ['I carried 18 boxes for 14 hours plus 3 stops. How many miles did I travel?','ASK'],
        ['We have 18 apples and 12 pears. We ate 4 pieces of fruit. How many are left?',26],
        ['A van holds 24 bags. I have 14 bags on board and 9 spare seats. How many drivers are aboard?','ASK']
    ],
    pilot:[
        original(32),original(33),original(34),original(35),
        ['The studio received 18 cartons of 12 clips each. We shipped 27 clips. How many clips remain?',189],
        ['I paid 14 credits for each of 17 tickets and 18 credits for handling. How much did I pay?',256],
    ],
};
export function questions(name){
    return banks[name].map(([query,expected],i)=>({id:name+i,query,expected:String(expected)}));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
    const name=process.argv[2];
    const jobs=questions(name).map(({id,query})=>({id,query}));
    assert.equal(new Set(jobs.map(x=>x.query)).size,jobs.length);
    writeFileSync(join(process.env.Q_LAB,name+'.json'),JSON.stringify(jobs),{flag:'wx'});
}
