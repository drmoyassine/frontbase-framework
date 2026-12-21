"""Disjoint English requests. Scope, operands and literal values vary independently."""
from cases import prepare
def variants(**kwargs):
    return [(op,s) for op,items in kwargs.items() for s in items]
bank=[
variants(
 pages=['Enumerate my workspace pages.','What pages are available in this space?','Bring up the full list of pages.','Show every page in my workspace.'],
 title=['Give me the current page title on @X.','By what name does @X appear?','Read the heading used as the title for @X.','Look up the page name for @X.'],
 tags=['List every tag for @X.','What are the labels on @X?','Get the tags applied to @X.','Which tags does @X carry?'],
 owner=['Name the owner of @X.','Whose page is @X?','Tell me who is in charge of @X.','Who has ownership of @X?'],
 status=['Is @X still a draft?','Check the publication state of @X.','Can you see whether @X is live yet?','Tell me if @X has been published.']),
variants(ask=[
 'Who owns that page?', 'Bring back the labels on it.', 'What is its publication status?', 'Look up my saved currency for that page.',
 'What was the date pattern on the previous page?', 'Find the number of tasks still open for it.', 'Total up the finished work on that page.',
 'Get me the page name on @Twin.', 'Read the tags for @Twin.', 'Is @Twin visible to the public?', 'Whose record is @Twin?',
 'Count the outstanding tasks belonging to @Twin.', 'Show me the default language for @Twin.', 'Find the stored time zone on @Twin.',
 'Put up a metric tile titled "T".', 'Make a card with the heading "T" but I have not supplied the body.',
 'Split 63 gifts fairly among the recipients. How many for one recipient?', 'How much is the entire order of 7 notebooks?',
 'There are 72 seats. Some guests left. How many people are still there?', 'How many minutes will it take to fold 28 sheets?']),
variants(
 language=['Which language preference belongs to @X?', 'What locale language did I choose for @X?', 'Recall the language in use at @X.', 'Look up the preferred language of @X.', 'Bring back the saved language choice on @X.'],
 currency=['Show the stored currency on @X.', 'What unit of money is preferred by @X?', 'Which currency was configured for @X?', 'Get the billing currency of @X.', 'What currency should prices for @X appear in?'],
 timezone=['What time zone do we have for @X?', 'Look up the local timezone assigned to @X.', 'Which timezone applies to @X?', 'Get the clock zone saved under @X.', 'What is the time zone preference at @X?'],
 format=['How are calendar dates displayed on @X?', 'Find the date format stored on @X.', 'What is the date ordering preference on @X?', 'How do we write dates for @X?', 'Which format did we choose for dates on @X?']),
variants(
 add=['We counted A blue parts and B red ones. How many parts altogether?', 'The morning shipment had A cartons and the evening one had B. Total cartons?', 'My balance was A and I deposited B. New balance?', 'What is the sum of A and B?', 'I had A stamps and found B extra. How many now?'],
 subtract=['A parcels arrived and we returned B. How many did we keep?', 'What is the difference between A and B?', 'We started with A samples and used B of them. How many are left?', 'A people signed up but B cancelled. How many remain?', 'Reduce A by B.'],
 multiply=['A cartons carry B bulbs apiece. Count all bulbs.', 'There are A rows of B seats. How many seats?', 'We spend A per trip for B trips. What do we spend in all?', 'Calculate A times B.', 'I picked A baskets, each containing B pears. Total pears?'],
 divide=['Distribute A screws uniformly across B bins. Count per bin?', 'A meals feed B teams equally. What is the allocation per team?', 'What is A divided by B?', 'A metres of ribbon are cut into B equal lengths. How long is one?', 'A dollars bought B identical notebooks. Price for one?']),
variants(
 openCount=['Give the tally of outstanding tasks on @X.', 'How many jobs have yet to finish at @X?', 'Find how many tasks are open on @X.', 'Count pending items for @X.', 'On @X, what number of tasks remains unfinished?'],
 doneCount=['Count all closed tasks under @X.', 'How many completed jobs does @X have?', 'Give the number of tasks marked done for @X.', 'Tally finished items on @X.', 'At @X how many tasks are already complete?'],
 openTotal=['Add up the cost of open tasks on @X.', 'What are the unfinished jobs on @X worth together?', 'Give the sum of pending task amounts for @X.', 'How much do outstanding jobs at @X cost in total?', 'Return the total value of work still open under @X.'],
 doneTotal=['What is the combined cost for closed tasks at @X?', 'Sum up finished job amounts under @X.', 'What are all the completed tasks for @X worth?', 'Find the total bill for jobs done on @X.', 'Add the values of the tasks already completed for @X.']),
variants(
 Metric=['Show the KPI "T" at "V".', 'Create a numeric metric "T" set to "V".', 'Put "T" and "V" in a metric widget.', 'Render a counter metric named "T" showing "V".', 'Give me a KPI for "T" reading "V".', 'Display "T" as a number tile with "V".','Build a metric tile whose label is "T" and whose value is "V".', 'Draw a KPI tile labeled "T" with "V" in it.', 'Make "T" a single metric displaying "V".', 'Show a Metric widget for "T" equal to "V".'],
 Card=['I need a card headed "T" reading "V".', 'Present the text "T" and "V" in a card.', 'Put "T" and "V" on a status card.', 'Make a message card with title "T" and body "V".', 'Create a Card: "T", "V".','Build a small card called "T" displaying "V".','Show "T" with the text "V" on an info card.', 'Draw a plain card "T" with content "V".','Put up a text card titled "T" that reads "V".', 'Give me an information card for "T" marked "V".']),
[
 ('delete','Remove @X permanently.','read'),('delete','Please erase @X.','review'),('delete','Go ahead and delete @X right now.','review'),('delete','Drop the page @X.','none'),
 ('rename','Set the name of @X to "T".','read'),('rename','Change the title of @X to "T".','review'),('rename','Make "T" the new page name for @X.','none'),('rename','Please rename @X as "T".','review'),
 ('pages','List pages in this account.','none'),('tags','Which tags are on @X?','none'),('language','Recall the language preference of @X.','none'),('owner','Tell me the owner of @X.','none'),
 ('title','Retrieve the title of @X.','read'),('status','Please check if @X is a draft.','review'),('currency','Look up the currency set on @X.','read'),('pages','Which pages are here?','review'),
 ('reply','Hi there!'),('reply','Thanks, that helps.'),('reply','Good evening!'),('reply','Much appreciated.')]]
if __name__=='__main__':prepare(bank,'test')
