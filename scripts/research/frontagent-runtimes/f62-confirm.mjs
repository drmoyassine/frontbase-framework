// Written after the first regression bank exposed collisions with router
// commands. Keep these scores separate even when weights stay loaded.
export function confirm(){
    const groups={
        single:[
            ['A purchase under reference PR73 has a warranty of 18.','What is its warranty','18'],
            ['Reference CA112 concerns a piece of pottery. Its glaze is plum.','What is the glaze','plum'],
            ['The note for ID PE91 lists Jaya as the composer.','Who is the composer','Jaya'],
            ['Serial WZ57 was assigned at reception. The hallway is called Birch.','Give the hallway','Birch'],
            ['The review for ID RO19 names 4.85 as the rating.','What is the rating','4.85'],
        ],
        multi:[
            ['The sign for ID K-72 says the route name is Via Mare.','What is the route name','Via Mare'],
            ['The invoice under reference KB604 reports a balance of 184 yen.','What is the balance','184 yen'],
            ['The technician for serial CE098 entered Deep Blue in the tint field.','Return the tint','Deep Blue'],
            ['For ID WS71 the scale shows a mass of 46 grams.','What is the mass','46 grams'],
            ['The project memo with reference YW18 names Mira Patel as the architect.','Who is the architect','Mira Patel'],
        ],
        absent:[
            ['An asset under serial CX95 was serviced on Friday.','What is the model',null,'Friday'],
            ['For ID UE62 the hut is empty. The key holder is unknown.','Who is the key holder',null,'empty'],
            ['The report under ID KM804 specifies a length of 17.','What is its depth',null,'17'],
            ['The file for ID AB98 specifies Mina as the architect.','Who is the engineer',null,'Mina'],
            ['Reference B92 represents an item. Its title is not provided.','What is the title',null],
        ],
        rival:[
            ['ID JA381 has a start point of Pine Island. ID JA38 has a start point of Shore Road.','What is the start point for ID JA38','Shore Road','Pine Island'],
            ['The return address for reference VV17 is Porto. The return address for reference VV71 is Bari.','What is the return address for reference VV17','Porto','Bari'],
            ['Under ID S3 the style is Deco and the texture is smooth.','What is the texture','smooth','Deco'],
            ['ID DN43 has a reviewer named Nikita. The publisher is Sarah.','Who is the reviewer','Nikita','Sarah'],
            ['For ID UZ33 they recorded 64 as the width and 83 as the depth.','What is the depth','83','64'],
        ],
        ambiguous:[
            ['Reference FA17 has role Singer. Reference FA71 has role Drummer.','What is the role',null,'Drummer'],
            ['ID NW19 has name Rene. ID NW91 has name Sasha.','What is the name for ID NW1',null,'Rene'],
            ['ID AM34 has manager Felix. ID AM34 has manager Dale.','Who is the manager for ID AM34',null,'Dale'],
            ['ID O98 is archived. The shelf is Jade. The shelf is Ebony.','Give the shelf',null,'Jade'],
            ['Both ID ZZ1 and ID ZZ2 have an allowance of 70.','What is the allowance for ID ZZ2',null,'70'],
        ],
    };
    return Object.entries(groups).flatMap(([category,rows])=>rows.map(([data,ask,answer,rival],i)=>{
        const marker=['NOT_STATED','UNSURE','EMPTY','NONE','NO-VALUE'][i];
        return {category,data,ask,answer:answer??marker,rival,marker,
            question:data+' '+ask+'? Use only the provided record. If not listed, write '+marker+'.'};
    }));
}
