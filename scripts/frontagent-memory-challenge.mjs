// Targeted development probes. Keep labels outside the browser and score
// conflicting notes as clarification separately from the historical score.
export const focus=[
    ['Where do damaged products go?', 'Where do new products go?', 'Broken items are stored in York.', 'New products need labels.', 'York'],
    ['Where do we store spare keys?', 'How many spare keys do we have?', 'Duplicate door openers are kept in the safe.', 'Extra bulbs are in the closet.', 'safe'],
    ['How long is the airport bus ride?', 'How much is the airport bus ride?', 'The airport shuttle journey lasts 55 minutes.', 'The downtown bus ride costs 4 euros.', '55 minutes'],
    ['How long can I rent a projector?', 'How much does it cost to rent a projector?', 'Projector rental lasts six hours.', 'Speaker rental costs 21 dollars.', 'six hours'],
    ['Where should faulty appliances be sent?', 'How long can I rent a kayak?', 'Broken devices go to the repair center in Oslo.', 'Kayaks can be rented for six hours.', 'Oslo'],
    ['Where are the spare office keys kept?', 'Where are the spare garage keys kept?', 'Duplicate office keys are kept in locker L6.', 'Extra garage keys cost 25 euros.', 'L6'],
    ['How long is the harbor bus trip?', 'How much is the harbor bus trip?', 'The harbor shuttle ride takes 32 minutes.', 'The market bus trip costs 5 euros.', '32 minutes'],
    ['Where do defective goods go?', 'Where do replacement goods go?', 'Defective goods are stored at dock F8.', 'Replacement goods ship on Thursday.', 'F8'],
    ['How long can I rent a drone?', 'How much does it cost to rent a drone?', 'Drone rentals last three hours.', 'Drone insurance costs 22 euros.', 'three hours'],
    ['Where are the spare batteries kept?', 'Where are spare locks kept?', 'Extra batteries are in bin T2.', 'Our spare locks cost ten dollars.', 'T2'],
    ['How long is the gallery tour?', 'How long can I rent a telescope?', 'The gallery tour lasts 50 minutes.', 'Telescope rentals last five days.', '50 minutes'],
    ['How long can we rent a tent?', 'How much is tent rental?', 'Tent rental lasts 72 hours.', 'Backpack rental costs 14 euros.', '72 hours'],
];
export const distractors=['Rental kayaks are available for two hours.', 'A telescope can be rented for 12 hours.',
    'The airport train ride takes 16 minutes.', 'The city bus journey lasts 19 minutes.',
    'We keep returned merchandise in the warehouse in Milan.', 'The music room is in Oslo.'];


// First-use transfer checks. Negative prompts include near neighbors with
// the right noun but the wrong qualifier, property, or conflicting durations.
export const validation=[
    ['Where are the spare lab badges kept?', 'Where are the spare clinic badges kept?', 'Duplicate lab badges are kept in drawer M7.', 'Extra clinic badges cost 13 dollars.', 'M7'],
    ['Where are spare fuses stored?', 'Where are spare plugs stored?', 'Extra fuses are stored in locker V4.', 'Duplicate plugs are issued monthly.', 'V4'],
    ['Where should damaged routers be sent?', 'Where should replacement routers be sent?', 'Broken routers are repaired in Riga.', 'Replacement routers arrive tomorrow.', 'Riga'],
    ['Where are the spare studio passes?', 'Where are the spare patio passes?', 'Extra studio passes are in cabinet J9.', 'Spare patio passes expire tomorrow.', 'J9'],
    ['Where do broken shipments go?', 'Where do new shipments go?', 'Damaged shipments go to the depot in Bristol.', 'New shipments require inspection.', 'Bristol'],
    ['Where are the duplicate library cards kept?', 'Where are the duplicate hotel cards kept?', 'Spare library cards are kept in drawer P3.', 'Extra hotel cards cost 12 dollars.', 'P3'],
    ['How long is the marina bus trip?', 'How much is the marina bus trip?', 'The marina shuttle ride takes 26 minutes.', 'The museum bus trip costs 8 euros.', '26 minutes'],
    ['How long is the valley coach journey?', 'How much is the valley coach journey?', 'The valley bus trip lasts 49 minutes.', 'The valley train ride costs 19 euros.', '49 minutes'],
    ['How much is the campus bus ride?', 'How long is the campus bus ride?', 'The campus shuttle trip costs 17 dollars.', 'The campus tram ride takes 14 minutes.', '17'],
    ['How long is the stadium shuttle ride?', 'How long is the hill shuttle ride?', 'The stadium bus journey lasts 28 minutes.', 'The hill shuttle leaves at noon.', '28 minutes'],
    ['How long is the west pier bus ride?', 'How long is the east pier bus ride?', 'The west pier shuttle trip takes 33 minutes.', 'The east pier shuttle ride is free.', '33 minutes'],
    ['How long is the canyon bus ride?', 'How much is the canyon bus ride?', 'The canyon coach journey lasts 65 minutes.', 'The canyon ferry ride costs 14 euros.', '65 minutes'],
    ['How long can I rent a mixer?', 'How much does it cost to rent a mixer?', 'Mixer rental lasts eight hours.', 'Mixer cleaning costs 7 euros.', 'eight hours'],
    ['How long can I hire a violin?', 'How much does it cost to hire a violin?', 'Violins can be rented for 14 days.', 'Cello rental costs 30 dollars.', '14 days'],
    ['How long can we rent a forklift?', 'How much does it cost to rent a forklift?', 'A forklift can be rented for two days.', 'Forklift repairs cost 90 euros.', 'two days'],
    ['How much is the piano rental?', 'How long can we rent a piano?', 'Piano rental costs 89 euros.', 'Piano lessons last 75 minutes.', '89'],
    ['How long can I rent a surfboard?', 'How long can I rent a wetsuit?', 'Surfboard rental lasts 90 minutes.', 'Wetsuits can be rented for four hours.', '90 minutes'],
    ['How long can we rent a minibus?', 'How long can we rent a minivan?', 'Minibus rental lasts 11 hours.', 'Rental minivans are available for two days.', '11 hours'],
    ['How long can I rent a camera lens?', 'How much does it cost to rent a camera lens?', 'Camera lens rental lasts 48 hours.', 'Camera case rental costs 10 dollars.', '48 hours'],
    ['How long can I hire a ladder?', 'How long can I hire a drill?', 'Ladder hire lasts five hours.', 'Drill hire lasts nine hours.', 'five hours'],
    ['Who signs customs forms?', 'Who signs payroll forms?', 'Customs forms are signed by Hilda.', 'Stan prints payroll forms.', 'Hilda'],
    ['When does the sunset clinic open?', 'Where is the sunset clinic?', 'The sunset clinic opens at 7 am.', 'The sunrise clinic is in Bern.', '7 am'],
    ['How many cabins are in the forest camp?', 'How many cabins are in the desert camp?', 'The forest camp has 38 cabins.', 'The desert camp is closed.', '38'],
    ['What is the status of case TR-816?', 'What is the status of case TR-861?', 'Case TR-816 is approved.', 'Case TR-8612 is pending.', 'approved'],
];
export const validationRivals=['Wetsuit rental lasts 90 minutes.', 'Minivan rentals last 12 hours.',
    'A drill can be rented for 30 minutes.', 'Marina trains run for 12 minutes.',
    'The airport bus trip takes 17 minutes.', 'Faulty modems are repaired in Cologne.',
    'The north pier bus trip takes 20 minutes.', 'Extra clinic uniforms are kept in locker C9.'];


// Frozen after the first validation run and the accessory/ID checks.
// Include cases where just the less specific record is visible.
export const holdout=[
    ['How long can I rent a keyboard?', 'How long can I rent a guitar?', 'Keyboard hire lasts 18 hours.', 'Guitar stand rental lasts five days.', '18 hours'],
    ['How much does it cost to rent a snowboard?', 'How much does it cost to rent a helmet?', 'Snowboard rental costs 41 dollars.', 'Helmet rental insurance costs 9 dollars.', '41'],
    ['How long can we hire a generator?', 'How long can we rent a cooler?', 'Generators can be rented for 36 hours.', 'A cooler can be rented for three days.', '36 hours'],
    ['How much is the trailer rental?', 'How long can we hire a trailer?', 'Trailer hire costs 27 euros.', 'Trailer repairs take two days.', '27'],
    ['Where are the spare gate keys stored?', 'Where are the spare cellar keys stored?', 'Duplicate gate keys are stored inside locker B3.', 'Spare cellar keys are no longer in locker P9.', 'B3'],
    ['Where do damaged parcels go?', 'Where do damaged pallets go?', 'Broken parcels are stored in Ghent.', 'Damaged pallets require a new barcode.', 'Ghent'],
    ['Where should broken printers be sent?', 'Where should broken scanners be sent?', 'Damaged printers are repaired in Bonn.', 'Broken scanners require a form.', 'Bonn'],
    ['Where do we keep spare cables?', 'Where do we keep spare adapters?', 'Extra cables are kept in locker E3.', 'Spare adapters cost 20 euros.', 'E3'],
    ['How long is the resort shuttle ride?', 'How long is the village shuttle ride?', 'The resort bus journey takes 29 minutes.', 'The village ferry journey takes 40 minutes.', '29 minutes'],
    ['How much is the island coach trip?', 'How much is the orchard bus ride?', 'The island shuttle ride costs 18 euros.', 'The orchard shuttle ride takes 25 minutes.', '18'],
    ['How long is the north gate bus trip?', 'How long is the south gate bus trip?', 'The north gate coach ride takes 34 minutes.', 'The south gate bus trip costs 8 euros.', '34 minutes'],
    ['Who approves venue bookings?', 'Who approves catering bookings?', 'Venue bookings are approved by Hakan.', 'Lara processes catering bookings.', 'Hakan'],
];
export const holdoutRivals=['Cooler rental lasts 48 hours.', 'Tripod cases can be rented for 18 hours.',
    'New parcels go to the sorting center in Nantes.', 'Replacement scanners are stored in Perth.',
    'The valley coach ride costs 24 dollars.', 'The north gate tram ride takes 11 minutes.'];

// The question alone goes into the browser. These labels stay in the driver.
export const disputes={
    focus:[focus[4][1],focus[10][1]],
    validation:[validation[16][1],validation[17][1],validation[19][1]],
    holdout:[holdout[2][1]],
};
