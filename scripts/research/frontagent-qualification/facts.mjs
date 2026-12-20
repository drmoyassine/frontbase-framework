// Manually authored short-answer pairs. Separate direct and new-subject test material.
// A key is a set of synonyms. Numeric questions accept the corresponding word form.
const pairs=s=>s.trim().split('\n').map(line=>line.trim().split('~'));
export const direct=pairs(
`Hello there, nice to meet you!~hello|hi|nice|pleasure|meet|hey|welcome
Good to see you again!~see|hello|welcome|hey|hi|great
Hi, hope you're well!~hello|hi|hey|thank|thanks|well|good
Greetings from my desk!~greetings|hello|hi|hey|welcome
Many thanks for the help.~welcome|pleasure|help|glad|happy|thanks
I really appreciate your assistance.~welcome|pleasure|help|glad|happy|thanks
Bye for now, see you soon!~bye|goodbye|later|care|soon|see you
Have a nice evening!~thanks|thank|too|evening|likewise
Morning! How's it going?~morning|fine|well|good|great|hello|hi
Hello, anyone around?~hi|yes|hello|here|hey
What is the capital city of Sweden?~stockholm
Which city serves as the capital of Portugal?~lisbon
Name the capital of the UK.~london
What country is Athens in?~greece
What continent is Kenya on?~africa
Where is the Taj Mahal located, by city?~agra
What city is the capital of Australia?~canberra
What nation has Wellington as its capital?~new zealand
What is the currency of Japan?~yen
What is the capital of Denmark?~copenhagen
What is the chemical symbol of gold?~au
Which gas makes up most of Earth's atmosphere?~nitrogen
Which part of a plant absorbs water from the soil?~roots|root
What is frozen water called?~ice
What organ pumps blood through the body?~heart
What gas do humans breathe in to survive?~oxygen
What is the largest land animal alive?~elephant|elephants
Name the tallest animal.~giraffe|giraffes
Which animal makes honey?~bees|bee
What is a baby sheep called?~lamb
Give the plural of tooth.~teeth
What is the past tense of eat?~ate
What is the opposite of dry?~wet
What is the opposite of empty?~full
What is the opposite of win?~lose
Name the opposite of close, as in close a door.~open
What is the plural of mouse, the animal?~mice
Give the past tense of sing.~sang
What is the singular of children?~child
Which letter follows F in English?~g
What color is a clear daytime sky?~blue
What is the usual color of an emerald?~green
What color is a ripe lemon?~yellow
What color is charcoal typically?~black|gray|grey
What is the main ingredient of bread dough besides water?~flour
Which grain is used for traditional Japanese sushi?~rice
What liquid is churned into butter?~cream|milk
What is the primary ingredient in hummus?~chickpeas|chickpea|garbanzo
What vegetable is used in french fries?~potato|potatoes
Which fruit is dried to make raisins?~grape|grapes
What is the square root of 81?~9|nine
How many vertices does a cube have?~8|eight
What is the smallest positive integer?~1|one
How many degrees are in a right angle?~90|ninety
What shape has five straight sides?~pentagon
How many sides does a square have?~4|four
What is half of fifty?~25|twenty five
How many cents make one US dollar?~100|hundred
What is the Roman numeral for five?~v
How many pairs are in a dozen socks?~6|six
Which direction does a compass needle normally indicate at its marked end?~north
What instrument is used to measure temperature?~thermometer
Which force pulls objects toward Earth?~gravity|gravitation
What is our galaxy called?~milky way
What is the name of the star Earth orbits?~sun|sol
Which planet is famous for bright rings?~saturn
What planet comes immediately after Earth going outward from the Sun?~mars
What is the only even prime?~2|two
How many legs does an ant normally have?~6|six
Which animal is known for black and white stripes and looks like a horse?~zebra
Name the author of Pride and Prejudice.~austen
Who painted the Mona Lisa?~leonardo|da vinci
Who wrote Oliver Twist?~dickens
Who composed The Four Seasons?~vivaldi
Who created Sherlock Holmes?~doyle
What language is primarily spoken in Brazil?~portuguese
What is the Spanish word for water?~agua
What is hello in French?~bonjour|salut
Which instrument has black and white keys and hammers?~piano
What is the name of the wooden stick used to hit a ball in baseball?~bat
What does CPU stand for?~central processing unit
What does HTML stand for?~hypertext markup language|hyper text markup language
What does the B in USB stand for?~bus
What number system uses only zeros and ones?~binary
Which keyboard key inserts a space?~spacebar|space bar|space
What does the P in PDF stand for?~portable
Which symbol separates username and domain in email?~@|at sign|at symbol
Which season follows spring?~summer
Which day immediately precedes Friday?~thursday
How many seconds make up a minute?~60|sixty
What month ends the year?~december
Which month follows September?~october
Which weekday comes after Monday?~tuesday
How many months make a quarter of a year?~3|three
How many days are in June?~30|thirty
How many years are in a century?~100|hundred
What does a stopwatch measure?~time|duration
How many hours make up half a day?~12|twelve
What month comes before February?~january
What is the seventh month of the year?~july`);
export const pivots=pairs(`What is the capital of Finland?~helsinki
Which city is the capital of Austria?~vienna
What is the capital of Ireland?~dublin
What is the capital of Thailand?~bangkok
What is the capital city of Mexico?~mexico city
What is the capital of South Korea?~seoul
Where is Nairobi, by country?~kenya
Which country contains Kyoto?~japan
What continent is Argentina on?~south america
What is the largest continent by land area?~asia
What country contains the city of Naples?~italy
What city is the Statue of Liberty in?~new york|nyc
Where is the Louvre Museum, by city?~paris
What is the capital of Vietnam?~hanoi
Where is Big Ben located, by city?~london
Which ocean borders California?~pacific
What ocean lies between Africa and Australia?~indian
What is the highest mountain above sea level?~everest
What currency does the United Kingdom use?~pound|pounds|sterling|gbp
What is the capital of Poland?~warsaw
How many sides are in an octagon?~8|eight
How many faces does a cube have?~6|six
How many zeros are in one thousand?~3|three
What is the sum of the angles in a Euclidean triangle in degrees?~180|one hundred eighty|one hundred and eighty
What is the square root of 144?~12|twelve
What is ten squared?~100|hundred
How many millimeters are in a centimeter?~10|ten
How many grams are in a kilogram?~1000|thousand
What is the Roman numeral for ten?~x
How many equal halves make a whole?~2|two
What is a baby horse called?~foal
What is a young cat called?~kitten
What is a baby cow called?~calf
What kind of animal is a dolphin?~mammal|mammals
Which animal is known for having a long trunk?~elephant
What animal is famous for building dams?~beaver|beavers
What insect produces silk for fabric?~silkworm|silkworms|silk moth
How many legs does a healthy adult dog have?~4|four
How many arms does an octopus typically have?~8|eight
What is the largest living mammal?~blue whale
What does the caterpillar of a monarch become?~butterfly
What are the lungs mainly used for?~breathing|respiration|gas exchange|breathe
Which organs filter waste from blood to produce urine?~kidneys|kidney
Which organ controls the nervous system?~brain
What is the largest organ of the human body?~skin
What do pandas primarily eat?~bamboo
What gas do plants absorb during photosynthesis?~carbon dioxide|co2
What is the green pigment in plants called?~chlorophyll
What element has the symbol Fe?~iron
What is the chemical symbol for silver?~ag
What is the boiling point of water in degrees Celsius at standard atmospheric pressure?~100|hundred
What is the freezing point of pure water in degrees Celsius at standard atmospheric pressure?~0|zero
What is the hardest natural mineral?~diamond
What is the nearest star to Earth?~sun|sol
What is the largest rocky planet in the solar system?~earth
Which planet has the Great Red Spot?~jupiter
What planet is most distant from the Sun among the eight planets?~neptune
Which galaxy contains Earth?~milky way
What causes the sound of thunder during a storm?~lightning|expansion of air|expanding air
What instrument measures atmospheric pressure?~barometer
What is the opposite of awake?~asleep|sleeping
What is the opposite of narrow?~wide|broad
What is the opposite of early?~late
What is the opposite of fast?~slow
What is the opposite of south?~north
What is the opposite of expensive?~cheap|inexpensive
What is the opposite of noisy?~quiet|silent
What is the plural of goose?~geese
What is the past tense of run?~ran
What is the past tense of write?~wrote
How many letters are in the English alphabet?~26|twenty six
What letter precedes D in the English alphabet?~c
What is the Spanish word for red?~rojo|roja
What is the French word for thank you?~merci
What language is spoken most widely in Argentina?~spanish
Who wrote The Odyssey?~homer
Who wrote The Hobbit?~tolkien
Who painted The Starry Night?~van gogh
Who composed the Moonlight Sonata?~beethoven
Who wrote A Christmas Carol?~dickens
What color is a ruby typically?~red
What color do red and white paint make when mixed?~pink
What color do red and blue paint usually make together?~purple|violet
What fruit is the main ingredient of guacamole?~avocado|avocados
What is tofu made from?~soybeans|soy|soya
What grain is traditionally used to make popcorn?~corn|maize
What is the main ingredient of an omelette?~egg|eggs
How many strings are on a standard violin?~4|four
How many strings does a standard guitar have?~6|six
Which sport is played at Wimbledon?~tennis
How many days are in April?~30|thirty
How many years are in a decade?~10|ten
How many minutes make half an hour?~30|thirty
What month follows October?~november
What day of the week follows Wednesday?~thursday
Which month has fewer than 30 days?~february
What day comes before Sunday?~saturday
What month comes before August?~july
How many weeks make a fortnight?~2|two
How many seconds are in an hour?~3600|three thousand six hundred`);
