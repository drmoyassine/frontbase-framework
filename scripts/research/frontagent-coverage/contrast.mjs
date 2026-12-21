// Reference examples for retrieval. Values do not depend on the operation.
// Keep positive and counterfactual goals together in the support set.
import {format} from './data.mjs';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const references=[
 ['We have 72 new U and 12 used U.', 'How many U are there in total?', 'How many of our U need repair?', 'How many more new than used U do we have?'],
 ['One branch owns 72 U and another owns 12 U.', 'How many U are held between them?', 'How many U were stolen?', 'What is the gap between their inventories?'],
 ['The register lists 72 U on the ground floor and 12 upstairs.', 'Count the entire stock.', 'What is the market value of our stock?', 'By how many does the ground floor lead?'],
 ['We have 72 large U and 12 small ones.', 'Find the combined quantity.', 'How many weigh over the limit?', 'What is the excess of large over small?'],
 ['A van brings 72 U, then someone arrives with 12 more.', 'What quantity has arrived?', 'How many U are red?'],
 ['In our business 72 U are pending and 12 are done.', 'What was the original amount?', 'How many were submitted online?'],
 ['We shipped 72 U before lunch, then 12 afterwards.', 'How many did we ship?', 'How much did it cost to ship them?'],
 ['The list includes 72 U here along with a further 12 elsewhere.', 'Total number listed?', 'How many were sold?']
].map(x=>['add',...x]);
const other=[
 ['subtract','The job requires 72 U. We have obtained 12.', 'How many more must we obtain?', 'How much will the others cost?'],
 ['subtract','I have 72 U to check. So far I have checked 12.', 'How many U are outstanding?', 'How many U will I check tomorrow?'],
 ['subtract','The list has 72 U on it. We crossed off 12.', 'How many are still listed?', 'When will the work finish?'],
 ['subtract','The capacity is 72 U. Today 12 spaces are occupied.', 'How many positions remain vacant?', 'What are the dimensions of one space?'],
 ['subtract','We started with 72 U but only 12 are here now.', 'How much did the number decrease?', 'How many of the U were broken?'],
 ['subtract','We inspected 72 U and 12 did not qualify.', 'How many did qualify?', 'How much does an inspection cost?'],
 ['multiply','Each of 72 R has 12 U.', 'Count the total number of U.', 'How many U are damaged?'],
 ['multiply','A round needs 72 U. We will play 12 rounds.', 'How many U will we need?', 'What length of time will we spend playing?'],
 ['multiply','We handle 72 U a week for 12 weeks.', 'Give the full quantity handled.', 'What quantity required special care?'],
 ['multiply','We need 72 lots, each containing 12 U.', 'How many individual U do we need?', 'What is the weight in kilograms?'],
 ['multiply','S holds 72 bags with 12 U per bag.', 'Count all the U in S.', 'How many of the U in S are green?'],
 ['multiply','The factory packs 72 U into every box and fills 12 boxes.', 'Find the total packed.', 'How many U failed inspection?'],
 ['divide','Our 72 U were put into lots of 12.', 'How many lots did we make?', 'What was the production cost?'],
 ['divide','We collected 72 U in 12 days at a constant rate.', 'How many U on a typical day?', 'How much money did we spend per day?'],
 ['divide','The 72 U are distributed fairly among 12 R.', 'Count what one person got.', 'Who received a defective one?'],
 ['divide','It takes 72 seconds to pack 12 U at a steady rate.', 'How long for one unit?', 'How long does it take to deliver them?'],
 ['divide','There are 72 U in 12 matching parcels.', 'Number of U per parcel?', 'How many parcels were returned?'],
 ['divide','We divide 72 U evenly into 12 orders.', 'What does each contain?', 'How much do we charge for an order?'],
 ['multiply then add','Our stand sells 72 bundles of 12 U each plus 4 loose U.', 'How many U did we sell?', 'What is our revenue?'],
 ['multiply then subtract','Our stand stocked 72 bundles with 12 U in each. Then 4 U disappeared.', 'How many U remain?', 'How many U were dirty?'],
 ['multiply then subtract','S needs 72 U for each of 12 sessions. There are 4 U already available.', 'How many more U must S get?', 'What will the additional U cost S?'],
 ['add then multiply','We pack 72 green and 12 orange U per shipment.', 'How many U are needed for 4 such shipments?', 'How much do 4 shipments weigh?'],
 ['add then divide','The delivery has 72 large and 12 small U.', 'If divided among 4 R equally, how many U per person?', 'If shared among 4 R, how much does each share weigh?'],
 ['subtract then divide','The shop receives 72 U and keeps 12. The rest go to 4 R in equal shares.', 'How many U per share?', 'How many U are insured?'],
 ['add twice','During successive shifts we moved 72 U, then 12 U, then a final 4.', 'Count the number moved.', 'What was the moving fee?'],
 ['subtract twice','With 72 U to start, we used 12 at first followed by 4 later.', 'How many remain?', 'How many U were repaired?'],
 ['multiply twice','S has 72 rooms with 12 cabinets each holding 4 U.', 'Total U at S?', 'What floor space is required at S?'],
 ['multiply then add','Each of 72 R gets 12 U. We keep 4 more for ourselves.', 'Count the whole supply.', 'How many U are worth less than a dollar?'],
 ['add then multiply','Every kit has 72 U and 12 spare U.', 'Count all the U for 4 kits.', 'What price do 4 kits sell for?'],
 ['add then divide','Pool the 72 U from S with 12 more.', 'Share equally among 4 R. How many U per person?', 'How many kilograms of U does each of 4 R get?'],
 ['subtract then divide','Out of 72 U, give away 12 and place the rest evenly into 4 containers.', 'How many U per container?', 'What is the price of a container?'],
 ['add twice','Add 72 U on site to 12 on order and 4 on loan.', 'Find the count of all U.', 'How many U are made of wood?'],
 ['subtract twice','The workshop bought 72 U. It sent 12 to S and 4 to a second location.', 'How many are left here?', 'How many of them were hand made?'],
 ['multiply twice','Every one of 72 R checks 12 boxes. Each box contains 4 U.', 'How many U were checked?', 'How many U passed?']
];
const scenarios=[...references,...other];
const operations={
 'add':84,'subtract':60,'multiply':864,'divide':6,'multiply then add':868,'multiply then subtract':860,
 'add then multiply':336,'add then divide':21,'subtract then divide':15,'multiply twice':3456,'add twice':88,'subtract twice':56,'unknown':null
};
const rows=[];
for(const [i,[op,stem,positive,negative,alternate]] of scenarios.entries()){

 for(const [u,r,s] of [['towels','nurses','Elm'],['screws','mechanics','Lime']]){
    const fill=x=>x.replace(/\b[URS]\b/g,k=>({U:u,R:r,S:s})[k]);
    for(const [key,goal] of [[op,positive],['unknown',negative],...(alternate?[['subtract',alternate]]:[])]){
       rows.push(['support-'+i+'-'+rows.length,fill(stem+' '+goal),operations[key],key]);
    }
 }
}
const data=JSON.stringify(format(rows));
writeFileSync(new URL('cards.json',import.meta.url),data);
console.log('references',rows.length,createHash('sha256').update(data).digest('hex'));
