// Sprint 3C. Development prompts only. The runner sends just the question.
export const pilot = [
 ['state','Earlier: our delivery site is Birch. Correction: it is now Grove. Another order goes to Linden. Where should our delivery go?', 'Grove'],
 ['calculation','I have 18 cartons of 23 markers each. After giving away 47 markers, how many markers remain?', '367'],
 ['cause','An upload failed. The font and the gateway changed. Rolling back the font alone had no effect. With the gateway restored alone, uploads passed. Switching the gateway back alone reproduced the failure. Which change is implicated, font or gateway?', 'gateway'],
 ['clarify','A reservation needs date, venue and seats. We have a venue and a date but we do not know the number of seats. Name the one field to ask for.', 'seats'],
 ['alternatives','Choose the lowest priced offer that covers at least 17 guests. Oak costs 24 for 16 guests, Ash costs 36 for 23, Pine costs 30 for 17. Which offer?', 'Pine'],
 ['experience','Use the most recent approved export choice. Old approved: CSV. New approved: TSV. Draft: XML. The previous user request mentions JSON. What format applies?', 'TSV'],
 ['composition','Print shop. Estimate A is 18 per pack. Estimate B is 15 per pack. I picked A, then switched to B. I need 13 packs plus a flat charge of 17. What is the total?', '212'],
 ['control','Which word comes last in "Olive Amber Marble"?','Marble']
].map(([kind,question,expected],i)=>({id:'pilot'+i,kind,question,expected}));
