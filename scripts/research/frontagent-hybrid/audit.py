"""Sealed final application cases, scored after freezing the binding rules."""
from qualification import prepare,variants
audit=[
variants(
 pages=['List our available pages.', 'I need an inventory of pages in this workspace.', 'Which pages are present in the workspace?', 'Fetch all current pages.'],
 title=['Which title is assigned to @X?', 'Please tell me the title for @X.', 'What name does @X go by?', 'Show the page title associated with @X.'],
 tags=['Fetch all labels on @X.', 'Give me the page tags on @X.', 'Read out the tags for @X.', 'Identify the tags linked to @X.'],
 owner=['Who currently owns the page @X?', 'Which user is responsible for @X?', 'Show the registered owner of @X.', 'Can you check who manages @X?'],
 status=['Look up the publishing status of @X.', 'I need to know whether @X is live.', 'Is the page @X published already?', 'Verify if @X is a draft.']),
variants(ask=[
 'We packed 23 shirts and 8 hats. What do these weigh?', 'I see 15 crates plus 3 bags. What is the total price?',
 'I need to inspect 16 wheels and 2 doors. How many minutes will that take?', 'There are 42 boxes and 3 pallets. What is their volume?',
 'I have 12 pencils and 5 pens. What is their combined length?', 'We need 15 litres. How many identical cans should we buy?',
 'What is the cost of 23 screws?', 'Please divide 53 stickers equally between my friends. How many per friend?',
 'Recall the date preference for @Twin.', 'Is @Twin published or a draft?', 'Who looks after @Twin?', 'Read the value of all open tasks for @Twin.',
 'Give the labels attached to @Twin.', 'Get @Twin’s title.', 'Which user owns it?', 'Count closed tasks for the page I meant.',
 'Give the currency used there.', 'What is its title?', 'Please create a text card named "T".', 'I need a KPI named "T".']),
variants(
 timezone=['Can you recover the time zone on @X?', 'Which time zone is chosen for @X?', 'Tell me the timezone saved at @X.', 'Return the time zone setting of @X.', 'Please find the timezone used for @X.'],
 format=['Give me the saved date style on @X.', 'What format does @X use for dates?', 'Find out how dates appear in @X.', 'Report the preferred way to write dates on @X.', 'What date format was chosen on @X?'],
 currency=['Which currency do we normally choose on @X?', 'Recall the money unit for @X.', 'Get the currency of prices shown at @X.', 'What currency applies here on @X?', 'Find my preferred currency at @X.'],
 language=['Identify the stored language on @X.', 'Find out what language @X uses.', 'Which language did we set as default for @X?', 'What is my chosen language in @X?', 'Show the saved language setting on @X.']),
variants(
 add=['A attendees by train and B by bus. How many came altogether?', 'We made A units with B extra later. How many were made?', 'Add A and B together.', 'We had A euros and earned B more. How much money now?', 'I bought A pens plus B pencils. Count the writing tools.'],
 subtract=['Of A reserved slots, B were cancelled. How many remain?', 'Subtract B from A.', 'The tank held A gallons and lost B. How many gallons are left?', 'After spending B of my A dollars what is my balance?', 'A cars started and B dropped out. How many finished?'],
 multiply=['Find A multiplied by B.', 'A crates each hold B jars. How many jars overall?', 'A people bought B tickets apiece. How many tickets?', 'A teams have B members each. Find all the members combined.', 'Each of A orders costs B dollars. Total cost?'],
 divide=['Split A pencils equally among B artists. How many per artist?', 'A guests share B tables with equal seating. How many people per table?', 'We cut A metres into B equal strips. Give the length of one strip.', 'Find the quotient of A and B.', 'A dollars cover B identical meals. What is the price of one?']),
variants(
 doneCount=['Count all the completed tasks at @X.', 'Give the number of jobs already finished at @X.', 'How many work items were closed at @X?', 'For @X how many tasks have been resolved?', 'How many done items does @X have?'],
 openCount=['How many tasks remain open for @X?', 'Count the jobs that have not yet been finished on @X.', 'At @X how many tasks are outstanding?', 'Find the count of pending tasks under @X.', 'How many items are still incomplete for @X?'],
 doneTotal=['Total the costs for closed jobs at @X.', 'Sum the prices of the finished items under @X.', 'Get the overall value of complete tasks on @X.', 'Find the charges for work already done on @X.', 'How much are the resolved jobs at @X worth?'],
 openTotal=['What is the sum of charges for outstanding items on @X?', 'Return the cost of all unfinished work on @X.', 'Get the combined price of tasks that are open on @X.', 'How much are all pending tasks at @X worth?', 'Total all fees for unresolved tasks at @X.']),
variants(
 Card=['Create a compact card labeled "T" with note "V".','Output a Card with heading "T" and value "V".','Prepare the status card "T" saying "V".','Add the information card "T" with text "V".','Display a message card "T" with "V" underneath.','Give me "T" and "V" together on a card.','Set up a simple card for "T" reading "V".','Make a card entry: "T", "V".','Render "T" on a card with "V" as body text.','Design a text card headed "T" with description "V".'],
 Metric=['Output a KPI labeled "T" that reads "V".','Show "T" as a metric with number "V".','Create an indicator for "T" using the metric "V".','Render a Metric titled "T" with number "V".','Give me "T" and "V" as a KPI tile.','I want a metric named "T" set to "V".','Make one numeric KPI "T" showing "V".','Display gauge "T" as a numeric metric of "V".','Present a metric box "T" reading "V".','Use a KPI widget to show "T" as "V".']),
[
 ('delete','Remove page @X completely.','review'),('delete','Please delete the page @X.','read'),('delete','Erase @X from the workspace.','none'),('delete','Delete @X for me.','review'),
 ('rename','Please change the name on @X to "T".','review'),('rename','Set @X’s new name to "T".','review'),('rename','I need @X renamed to "T".','read'),('rename','Change the page name of @X to "T".','none'),
 ('pages','Fetch the workspace page list.','none'),('tags','Read the current tags of @X.','none'),('owner','Show the owner for @X.','none'),('timezone','Tell me the timezone of @X.','none'),
 ('pages','List all of our workspace pages.','read'),('status','Please give me the publishing status for @X.','review'),('currency','What currency is used on @X?','read'),('title','Read the page title at @X.','read'),
 ('reply','Many thanks!'),('reply','Hello there, how are things?'),('reply','Good morning to you.'),('reply','Thanks a lot!')]]
if __name__=='__main__':prepare(audit,'audit')
