// One frozen evaluation set, separate from development and tuning. Only
// data, ask and the format request reach the model. No generated labels.
const supplied=[
    ['The console for reference R744 says the voltage is 240.','What is the voltage','240'],
    ['ID L445 was reissued today. On the new copy the region reads Brighton.','What is its region','Brighton'],
    ['The directory entry under ID PL4 shows an extension of 4031.','Give the extension','4031'],
    ['The text in the bulletin for reference D901 describes the surface as granite.','What is the surface','granite'],
    ['For serial BX105, they selected wax as the sealant.','Which sealant is listed','wax'],
    ['The editor put Marla in the translator field of ID TW6.','Who is the translator','Marla'],
    ['The grade for item ID GPU2 is A9.','What is the grade','A9'],
    ['Reference D361 was amended. The new caption is “Comet”.','What is the caption','Comet'],
    ['On the reel with reference V710 the director is Kira.','Who is the director','Kira'],
    ['The order under ID ZT7 names Celine as its contact.','Give the contact','Celine'],
    ['The rental logged as ID ENV9 has a rate of 8.40.','Return its rate','8.40'],
    ['Reference FT307 mentions a plant called sorghum.','What is the plant','sorghum'],
    ['The label for serial AU7 reads “The origin is Turin.”','What is the origin','Turin'],
    ['On the schedule for ID H88, the keynote is scheduled for Friday.','What is the keynote day','Friday'],
    ['Under reference X402 the edition is listed as Second.','What is the edition','Second'],
    ['For reference G510 the test group was named Willow.','What is the test group','Willow'],
    ['The schedule under ID KD61 assigns Jamal as the driver.','Who is the driver','Jamal'],
    ['The printer entry for serial VX42 has resolution 600.','What is the resolution','600'],
    ['According to the folder for ID ST1, the setting is quiet.','Give the setting','quiet'],
    ['The frame filed under ID P998 uses brass for the hinge.','What is the hinge material','brass'],
];
const multi=[
    ['Reference Y32 was filed by the clerk. The venue reads Canal Museum.','What is the venue','Canal Museum'],
    ['For reference AA1, the surgeon listed on the rota is Jean Green.','Who is the surgeon','Jean Green'],
    ['The library file for ID GX6 gives Under the Stars as the title.','Give the title','Under the Stars'],
    ['The notice on item ID M-59 states that the pickup point is Clock Tower.','What is the pickup point','Clock Tower'],
    ['For ID CM31 the committee chose Palace Theatre as its base.','What is the base','Palace Theatre'],
    ['An entry for serial F-091 notes the fabric as washed linen.','Return the fabric','washed linen'],
    ['ID CT72 belongs to the new collection. The curator is Nina Cruz.','Who is the curator','Nina Cruz'],
    ['A call logged under reference U201 came from Santa Clara.','What is the origin','Santa Clara'],
    ['The receipt under reference RA2 includes a fee of 29 credits.','What is the fee','29 credits'],
    ['The tech entered North Ridge Lab in the facility field for ID B584.','What is the facility','North Ridge Lab'],
    ['ID EL22 is still in use. Its section is called Snow Leopard.','What is its section','Snow Leopard'],
    ['The summary for reference VW6 indicates the engine is Blue Wave III.','What is the engine','Blue Wave III'],
    ['The archive for ID T-85 refers to the carrier as Transit One.','Give the carrier','Transit One'],
    ['In reference PD80 the chosen category was Home Care.','What is the category','Home Care'],
    ['The checklist for ID A117 names Lila Rose as the facilitator.','Who is the facilitator','Lila Rose'],
    ['Here is the heading for reference WT58. The event name is River Tour.','What is its event name','River Tour'],
    ['The entry for ID JC23 specifies copper wire as the material.','What is the material','copper wire'],
    ['For serial SL209 the designer selected Pearl White for the trim.','What is the trim','Pearl White'],
    ['For reference DG35, the invoice names Treaty Bank as the lender.','What is the lender','Treaty Bank'],
    ['The package for ID HL769 has a weight of 12 kg.','What is the weight','12 kg'],
];
const absent=[
    ['The sample with ID PB70 is green.','What is the mass',null,'green'],
    ['The task under ID J41 was added last Thursday.','Who is the planner',null,'Thursday'],
    ['Reference PG205 is a concert. The season is not given.','What is the season',null,'concert'],
    ['ID DM74 is a photograph. The owner is not recorded.','Who is the owner',null,'photograph'],
    ['The audit for ID XA14 is complete.','What is the finding',null,'complete'],
    ['Reference N76 includes the destination Paris.','What is the origin',null,'Paris'],
    ['For ID XF10 the start date is Monday. No end date is on file.','What is the end date',null,'Monday'],
    ['The record for serial B236 states the shape is square.','What is the length',null,'square'],
    ['The script for reference LM81 lists Alex as producer.','Who is the editor',null,'Alex'],
    ['Reference S971 is on hold. No color was chosen.','What is the color',null],
    ['Under ID GR90, the size is large and the style is unknown.','What is the style',null,'large'],
    ['The exchange for reference QR43 closed.','What is the currency',null,'closed'],
    ['The manual for ID XS207 came in a box.','Who is the illustrator',null,'box'],
    ['The device for ID WF26 is new. The access code is not listed.','What is its access code',null],
    ['The gallery entry for reference P778 specifies oil as the medium.','What is the title',null,'oil'],
    ['A receipt on ID A36 mentions a tax of 32.','What is the discount',null,'32'],
    ['The change for ID BC65 was requested in winter.','Who is the approver',null,'winter'],
    ['ID C33 lists Clara as the moderator. The host is still unnamed.','Who is the host',null,'Clara'],
    ['ID H403 refers to a bicycle. Its maker is unspecified.','What is the maker',null,'bicycle'],
    ['A note for reference LL34 mentions a class.','What is the instructor name',null,'class'],
];
const rival=[
    ['ID C91 identifies Ford as its brand. ID C19 identifies Kia as its brand.','What is the brand for ID C91','Ford','Kia'],
    ['For ID LT4, the return desk is Arch Lane. For ID LT41, the return desk is Ocean View.','What is the return desk for ID LT41','Ocean View','Arch Lane'],
    ['Reference S913 lists Dylan as its mechanic. Reference S931 lists Chris as its mechanic.','Who is the mechanic for reference S931','Chris','Dylan'],
    ['Reference UD1 has a charge of 40. Reference UD10 has a charge of 15.','What is the charge for reference UD1','40','15'],
    ['The tape for ID T8 is ready. Its subject is Frogs. The tape for ID T80 is ready. Its subject is Turtles.','What is the subject for ID T80','Turtles','Frogs'],
    ['Under ID LR47 the reason is Rain. Under ID LR74 the reason is Snow.','What is the reason for ID LR47','Rain','Snow'],
    ['ID Y10 includes a contact named Alan Hart. ID Y01 includes a contact named Sami Wood.','Who is the contact for ID Y01','Sami Wood','Alan Hart'],
    ['The section for reference V8 is Street Art. The section for reference V80 is Fine Art.','What is the section for reference V8','Street Art','Fine Art'],
    ['ID E992 was moved. Its rack is Sienna. ID E929 was moved. Its rack is Scarlet.','What is the rack for ID E992','Sienna','Scarlet'],
    ['For reference JG93 the port is Nice. For reference GJ93 the port is Calais.','What is the port for reference GJ93','Calais','Nice'],
    ['Under ID N378, the user is Henry and the contact is Maren.','Who is the contact','Maren','Henry'],
    ['The landing site for ID P242 is South Pier. Its departure site is West Park.','What is its landing site','South Pier','West Park'],
    ['The freeze date for ID FC9 is Tuesday. The review date is Sunday.','What is the review date','Sunday','Tuesday'],
    ['The contract for ID Q43 names Rian as the sponsor. The client is Isla.','Who is the sponsor','Rian','Isla'],
    ['For ID B461 the name is Juniper and the group is Cassia.','What is the name','Juniper','Cassia'],
    ['The event for reference Q82 has a host named Uma. The guest is Mona.','Who is the guest','Mona','Uma'],
    ['An update for ID MS7 lists 62 as the height and 14 as the width.','What is its width','14','62'],
    ['The project for reference NB3 is registered in Cork. Its office is in Leeds.','What is its office location','Leeds','Cork'],
    ['On ID SR13 the previous price is 58 and the current price is 79.','What is the current price','79','58'],
    ['For ID ML60, the seller is named Demir. The buyer is called Hector.','Who is the seller','Demir','Hector'],
];
const ambiguous=Array.from({length:20},(_,i)=>{
    const a='M'+(301+i), b='M'+(301+i)+'5';
    const x='Route'+(41+i),y='Jet'+(83+i);
    const records='ID '+a+' has label '+x+'. ID '+b+' has label '+y+'.';
    return [
        [records,'What is the label',null,y],
        [records,'What is the label for ID '+a+'0',null,x],
        [records.replace(b,a),'What is the label for ID '+a,null,y],
        ['For ID '+a+', the label is '+x+'. The label is '+y+'.','What is the label',null,y],
        ['For ID '+a+' and ID '+b+', the label is '+y+'.','What is the label for ID '+a,null,y],
    ][i%5];
});

export function fresh(bank){
    if(bank!=='fresh')throw Error('Unknown extraction bank');
    return Object.entries({single:supplied,multi,absent,rival,ambiguous}).flatMap(([category,rows])=>
        rows.map(([data,ask,answer,rival],i)=>{
            const marker=['VOID','BLANK','NO_DATA','NOT-FOUND','NA'][i%5];
            const rule=['Use only the supplied information. If missing, reply ',
                'Use only the provided record. When absent, output ',
                'Use only the supplied data. If not stated, return ',
                'Use only the provided information. If unavailable, say '][i%4];
            return {category,data,ask,answer:answer??marker,rival,marker,question:data+' '+ask+'? '+rule+marker+'.'};
        }));
}
