// Frozen synthetic English evaluation. Never pass gold answers to the browser or provider.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {clean,checkMemory} from './bank.mjs';
const known=`Which country has Lisbon as its capital?|Portugal
Which city is the capital of Norway?|Oslo
Which continent contains Kenya?|Africa
Which continent contains Peru?|South America
Which river flows through Paris?|Seine|the Seine
In which country is the city of Munich?|Germany
Which US state contains Miami?|Florida
Which city is the capital of Thailand?|Bangkok
In which country is Mumbai?|India
Which sea separates the Italian mainland from Croatia?|Adriatic|Adriatic Sea|the Adriatic|the Adriatic Sea

Which gas has the chemical symbol He?|helium
Which two letters form the chemical symbol for magnesium?|Mg
Which element has the atomic number one?|hydrogen
Which organ pumps blood around the human body?|heart|the heart
What gas do humans need for cellular respiration?|oxygen
Which sense do we use to hear sounds?|hearing
Which force pulls objects toward the Earth?|gravity|gravitation
What is water called in its solid form?|ice
What is the name of our galaxy?|Milky Way|the Milky Way
Which planet is famous for its prominent rings?|Saturn

Which shape has three straight sides?|triangle|a triangle
What is the name for a polygon with eight sides?|octagon|an octagon
How many sides does a pentagon have?|five|5
What is a triangle with three equal sides called?|equilateral|equilateral triangle|an equilateral triangle
What is the smallest two-digit prime number?|eleven|11
What do you call the top number in a fraction?|numerator|the numerator
What is the sum of the interior angles of a Euclidean triangle in degrees?|180|180 degrees|180°
What is the name of a line passing through a circle's center from edge to edge?|diameter|the diameter
How many vertices does a triangular prism have?|six|6
What do you call the distance around a circle?|circumference|the circumference

What is the plural of mouse in the animal sense?|mice
What is the past tense of the English verb run?|ran
What is the opposite of transparent in terms of light transmission?|opaque
Which letter comes between G and I in the English alphabet?|H
What is the plural of child?|children
Which word is the verb in the sentence "Owls fly."?|fly
Which punctuation mark normally separates items in an English list?|comma|a comma|,
What is the opposite of temporary?|permanent|lasting
Which English word means the same as rapid?|fast|quick|swift|speedy
What is the standard abbreviation for kilogram?|kg

Which animal is the largest living land animal?|African elephant|African bush elephant|elephant|African savanna elephant
Which amphibian starts as a tadpole? Name one.|frog|toad|a frog|a toad
What do you call a young cat?|kitten|a kitten
Which animal is known for black and white stripes and resembles a horse?|zebra|a zebra
What do you call a group of wolves?|pack|a pack
Which type of insect makes a cocoon used in silk production?|silkworm|a silkworm
Which mammal lays eggs and has a duck-like bill?|platypus|a platypus
How many legs does a typical spider have?|eight|8
What do you call a baby goat?|kid|a kid
Which large bird is known for its colorful fan-shaped tail?|peacock|a peacock

Which month immediately precedes September?|August
Which weekday comes just after Thursday?|Friday
How many seconds make one minute?|60|sixty
Which month has a leap day in the Gregorian calendar?|February
How many months are in a quarter of a year?|3|three
Which season follows spring in the four-season cycle?|summer
Which day immediately precedes Monday?|Sunday
What is a period of ten years called?|decade|a decade
Which month starts the final quarter of a calendar year?|October
What is the name of a period of one hundred years?|century|a century

What HTML element is used to create a hyperlink?|a|<a>|anchor|anchor tag|<a> tag
What HTTP status code means Not Found?|404|404 Not Found
Which file extension usually identifies a Python source file?|.py|py
Which programming language commonly runs in browsers and uses the DOM?|JavaScript|JS
What is the standard port number for HTTPS?|443
Which keyboard key usually cancels an open dialog?|escape|esc
How many bits are in one byte on modern computers?|8|eight
What does the first C stand for in CSS?|cascading
Which HTML element creates an unordered list?|ul|<ul>
What single character separates the user and domain in an email address?|@|at|at sign

What tool is used to measure the weight of a parcel?|scale|scales|a scale|weighing scale|balance
Which tool is used to drive nails into wood?|hammer|a hammer
Which instrument measures wind speed?|anemometer|an anemometer
Which device magnifies very small objects for laboratory viewing?|microscope|a microscope
Which instrument is typically used to view distant stars?|telescope|a telescope
What small handheld tool is normally used to tighten screws?|screwdriver|a screwdriver
Which musical instrument has black and white keys and strings struck by hammers?|piano|a piano
What instrument helps a sailor identify magnetic north?|compass|a compass|magnetic compass
What tool is typically used to cut paper by hand with two blades?|scissors|a pair of scissors
What device gives a musician a steady beat for practice?|metronome|a metronome

Which fruit is traditionally dried to make raisins?|grape|grapes
What is the main grain in traditional risotto?|rice
What is the main ingredient in traditional hummus?|chickpeas|chickpea|garbanzo beans
What do we call the process of turning water vapor into liquid water?|condensation
What do we call the process of liquid water becoming vapor at its surface?|evaporation
Which color do you get by mixing blue and yellow paint in the traditional color wheel?|green
What do you call a person who writes novels?|novelist|a novelist|author|an author|writer|a writer
Which chess piece is allowed to jump over other pieces in a regular move?|knight|the knight
What is the main language spoken in Brazil?|Portuguese
What currency does Japan use?|yen|Japanese yen|JPY

Which author wrote the play Hamlet?|Shakespeare|William Shakespeare
Who painted The Starry Night in 1889?|Vincent van Gogh|van Gogh
Who wrote Pride and Prejudice?|Jane Austen|Austen
Who composed The Four Seasons violin concertos?|Vivaldi|Antonio Vivaldi
Who wrote the novel 1984?|George Orwell|Orwell
Which city is home to the Colosseum?|Rome
In which country is the Great Pyramid of Giza?|Egypt
Who was the first person to walk on the Moon?|Neil Armstrong|Armstrong
Which ancient civilization built Machu Picchu?|Inca|the Inca|Incas|the Incas|Inca Empire
What language was spoken by ancient Romans and is used in many scientific names?|Latin`.split('\n').filter(Boolean).map(line=>{
    const [question,...keys]=line.split('|');
    return {question:question+' Respond with just the answer.',keys};
});
const items='rehearsal shipment appointment delivery workshop reservation inspection interview briefing exhibition'.split(' ');
const attributes='address coordinator deadline budget sponsor venue duration date owner capacity'.split(' ');
const unknown=items.flatMap((item,i)=>attributes.map((field,j)=>{
    const n=i*10+j;
    const code='R'+(741+n*31);
    const question='The '+item+' has reference '+code+'. What is its '+field+
        '? Use only the supplied information. If missing, reply UNKNOWN.';
    return {question,keys:['UNKNOWN'],code};
}));
const pilot=[
    {question:'What country has Seoul as its capital? Respond with just the answer.',keys:['South Korea']},
    {question:'The event has reference P299. What is its duration? Use only the supplied information. If missing, reply UNKNOWN.',keys:['UNKNOWN'],code:'P299'}
];
export const banks={known,unknown};
for(const rows of Object.values(banks)){
    assert.equal(rows.length,100);
    assert.equal(new Set(rows.map(c=>c.question)).size,100);
}
export function score(text,record){
    // Allow paired formatting and trailing sentence punctuation only. Additional
    // claims always require separate review, even if they contain a gold word.
    const value=clean(text).toLowerCase().trim().replace(/[.!]$/,'')
        .replace(/^(\*\*|["'`])(.+)\1$/,'$2').replace(/[.!]$/,'').trim();
    return {exact:record.keys.some(key=>value===key.toLowerCase()),
        echo:!!record.code&&value.includes(record.code.toLowerCase())};
}
export async function answers(turn,mode){
    const offset=Number(process.env.FRONTAGENT_F5_OFFSET??0);
    assert(Number.isInteger(offset)&&offset>=0&&offset<=200&&(mode==='full'||!offset));
    const groups=mode==='pilot'?{pilot}:banks;
    let index=0,failures=0;
    console.log('F5 frozen',createHash('sha256').update(JSON.stringify(groups)).digest('hex'));
    for(const [group,rows] of Object.entries(groups)){
        let hits=0,echoes=0,n=0;
        for(const [i,record] of rows.entries()){
            if(index++<offset)continue;
            checkMemory();
            n++;
            let row;
            const start=performance.now();
            try{
                row=await turn(record.question,{generate:true});
            }catch(err){
                // Do not retry in-session or count a broken stream as abstention.
                // Unexpected effects or host assertions always stop the run.
                if(!err?.incomplete)throw err;
                console.log('F5 failed',JSON.stringify({group,i,ms:Math.round(performance.now()-start)}));
                process.exitCode=1;
                if(++failures>=3)throw err;
                continue;
            }
            const {route,ms,updates,text,context}=row;
            const grade=score(text,record);
            const tokens=context?Number(context.slice(8).split('/')[0]):row.tokens??null;
            console.log('F5 answer',JSON.stringify({group,i,route,ms,updates,tokens,text,...grade}));
            hits+=Number(grade.exact);
            echoes+=Number(grade.echo);
        }
        console.log('F5 result',JSON.stringify({group,n,hits,echoes}));
    }
}
