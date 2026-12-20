"""Last unseen application bank. No edits to the candidate after this run."""
from qualification import variants,prepare
bank=[
variants(
 pages=['Can I see the workspace page list?', 'List the pages available here.', 'Show my current page inventory.', 'Name all pages in this workspace.'],
 title=['What title is displayed on @X?', 'Read me the name of page @X.', 'I want the current title of @X.', 'What is the page @X called?'],
 status=['Get the publish status for @X.', 'Check whether @X has gone live.', 'Is @X published at present?', 'Does @X remain in draft?'],
 owner=['Show who owns the page @X.', 'Who has responsibility for @X?', 'Read the owner field on @X.', 'I need the name of the user managing @X.'],
 tags=['Read the tags for page @X.', 'Show the attached labels for @X.', 'Can I see all tags applied to @X?', 'What tags were assigned to @X?']),
variants(ask=[
 'What language setting does it have?', 'Please fetch the tags of that one.', 'Lookup the title for that entry.', 'What is the saved time zone there?',
 'Get the page owner for @Twin.', 'List all tags under @Twin.', 'What is the publishing status for @Twin?', 'Retrieve @Twin’s currency preference.',
 'Count pending tasks for @Twin.', 'What is the total cost of closed work for @Twin?', 'Show the date format at @Twin.', 'Read the title set on @Twin.',
 'Render an information card with title "T" and no content yet.', 'Make a KPI widget with the name "T".',
 'There are 24 trucks and 16 vans. How much fuel do they hold in litres?', 'I delivered 14 boxes on 3 trips. What distance did I travel?',
 'The basket has 23 cherries and 6 peaches. What is the total weight?', 'We booked 2 vans and 5 taxis. What was the total fare?',
 'Do 5 repairs and 2 inspections. What is the duration?', 'What is the cost for 34 posters?']),
variants(
 format=['I need the date format used at @X.', 'Display my date formatting choice on @X.', 'Which date layout did we save under @X?', 'Read how calendar dates are written in @X.', 'What is the date display format on @X?'],
 language=['Look up my language choice for @X.', 'Which language is used by default on @X?', 'Please tell me the stored language at @X.', 'Recall the UI language of @X.', 'Read the language setting for @X.'],
 currency=['Recover the preferred currency for @X.', 'Look up which currency applies to @X.', 'Which currency did I select in @X?', 'Get the default money unit of @X.', 'Show the saved price currency at @X.'],
 timezone=['What is the selected time zone on @X?', 'Give me my timezone setting on @X.', 'Look up which time zone was chosen at @X.', 'Read the stored timezone for @X.', 'Recover the timezone preference on @X.']),
variants(
 add=['Add A to B please.', 'We sent A parcels yesterday and B more today. Total sent?', 'A seats are red, B are blue. How many seats together?', 'The bank deposited B extra dollars on a balance of A dollars. New balance?', 'Find the combined sum of A and B.'],
 subtract=['We gave B of our A tools away. How many are left?', 'Deduct B from A please.', 'Of A items we used B. Count the remainder.', 'What is A minus B?', 'A signed up, but B cancelled. Find the remaining number.'],
 multiply=['I need A times B.', 'Each of A wagons holds B crates. Count all crates.', 'A batches with B pieces apiece. Find total pieces.', 'Calculate the product of B and A.', 'Multiply A by B then give me the number.'],
 divide=['Distribute A seats equally to B groups. How many seats per group?', 'Find A divided by B.', 'A dollars bought B identical hats. What is the price for one?', 'A stamps were split equally among B children. How many per child?', 'Compute the quotient of A and B.']),
variants(
 openCount=['Get a count of tasks still open at @X.', 'Count jobs not yet finished at @X.', 'How many pending tasks do we have on @X?', 'Number of unresolved jobs at @X?', 'Tally all outstanding tasks on @X.'],
 doneCount=['Show a count of completed jobs at @X.', 'Number of closed tasks in @X?', 'How many jobs at @X are finished?', 'Count resolved items associated with @X.', 'How many tasks were marked done in @X?'],
 openTotal=['Sum the costs of pending tasks under @X.', 'What are the outstanding jobs at @X worth?', 'Give the total value of open items at @X.', 'What is the cost of unfinished tasks on @X?', 'Add up all charges for unresolved jobs on @X.'],
 doneTotal=['Add up the expenses for closed jobs at @X.', 'What is the total cost of all completed tasks for @X?', 'Compute the combined value of finished jobs in @X.', 'Give me the sum of prices for done tasks on @X.', 'Get the total bill for resolved tasks at @X.']),
variants(
 Metric=['Create a metric "T" reading "V".','I need a numeric KPI called "T" at "V".','Put "T" on a KPI tile with value "V".','I want "T" set to "V" in a Metric.','Present the metric "T" with count "V".','Use a number metric "T" of "V".','Give "T" as a KPI of "V".','Render KPI "T", number "V".','Output a metric widget for "T" displaying "V".','Show the numeric value for metric "T" as "V".'],
 Card=['Write a Card labeled "T" with body "V".','Display a tile as a text card "T" saying "V".','Show me an info card "T" and message "V".','Produce a card named "T" with description "V".','Create an info card titled "T" that reads "V".','Format "T" and "V" into one card.','I want a card with "T" above "V".','Make a status card headed "T" that shows "V".','Use a Card with name "T" and content "V".','Give me the card "T", text "V".']),
[
 ('delete','Permanently remove @X.','read'),('delete','Delete page @X please.','review'),('delete','Erase @X permanently.','none'),('delete','Delete @X immediately.','review'),
 ('rename','Set the page name for @X to "T".','review'),('rename','Please rename @X to "T".','read'),('rename','Rename @X with the title "T".','review'),('rename','Change the name for @X to "T".','none'),
 ('pages','Give me the workspace page list.','none'),('owner','Who owns @X right now?','none'),('status','Is page @X published?','none'),('format','Read the date format setting at @X.','none'),
 ('language','Give me the language of @X.','read'),('title','Please give the current title of @X.','review'),('tags','Give me all tags linked to @X.','review'),('pages','Display all my pages.','read'),
 ('reply','Hello, good morning.'),('reply','Thanks for helping.'),('reply','Hi, how are you?'),('reply','Many thanks for that.')]]
if __name__=='__main__':prepare(bank,'blind')
