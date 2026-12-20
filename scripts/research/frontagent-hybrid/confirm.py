"""Fresh follow-up for the factorized MiniLM candidate. No previous prompts."""
from qualification import prepare,variants
cases=[
variants(
 title=['Read the title from @X.', 'Which name is printed as the heading of @X?', 'Identify the title of @X.', 'What do we call the page @X?'],
 owner=['Which user owns @X?', 'Who looks after the page @X?', 'Get the page owner for @X.', 'Identify who manages @X.'],
 tags=['Find the labels for @X.', 'Which tags are attached to @X right now?', 'Show all tags associated with @X.', 'Pull the page tags for @X.'],
 status=['Find out if @X is published yet.', 'Report the current state of publication of @X.', 'Determine whether @X is live.', 'Show the draft status of @X.'],
 pages=['Enumerate all pages, please.', 'Which pages do we have in this workspace?', 'Return the workspace page inventory.', 'Fetch the list of our pages.']),
variants(ask=[
 'Find the owner of @Twin.', 'Get the page title from @Twin.', 'List tags linked to @Twin.', 'Check if @Twin is a draft.',
 'What timezone is configured for @Twin?', 'Recall the currency used on @Twin.', 'Which language was selected for @Twin?',
 'Tell me the sum of completed task prices at @Twin.', 'Count open jobs under @Twin.', 'Show the tagged labels on that page.',
 'Retrieve the price of the finished work on this page.', 'Display my chosen date format for that one.', 'Which user is the owner of this page?',
 'Can you give me the current title of it?', 'Put up a card headed "T".', 'Create a metric called "T" without a value yet.',
 'The kit has 14 pieces. How much does one piece cost?', 'Share 76 biscuits evenly. How many biscuits for each person?',
 'Our truck carries 15 tables and 9 chairs. What is the combined weight?', 'I ordered 12 boxes and 3 envelopes. What is the shipping fee?']),
variants(
 currency=['Which monetary unit is saved for @X?', 'Get the currency choice of @X.', 'Please recall which currency @X uses.', 'Prices on @X use which currency?', 'Give the currency preference on @X.'],
 language=['In which language is @X normally displayed?', 'Which saved language applies on @X?', 'Give me the language configured for @X.', 'What is the default language for @X?', 'What language does @X use?'],
 format=['Read the chosen format for dates on @X.', 'Report the format of a calendar date for @X.', 'Which order should date fields use at @X?', 'Get the date display setting on @X.', 'Recall how dates are formatted at @X.'],
 timezone=['Report the local time zone for @X.', 'Which time zone is @X assigned?', 'Which timezone does @X have stored?', 'Give the timezone for @X again.', 'Remember the configured time zone for @X?']),
variants(
 add=['Our first box contains A washers, the next contains B. How many washers in total?', 'We have A members and signed up B more. New membership?', 'I saw A cyclists plus B walkers. Count all people.', 'A assignments yesterday, another B today. Combined count?', 'Add B to A.'],
 subtract=['We stocked A items and sold B. What is left?', 'A guests arrived. Later B went home. How many remain?', 'Decrease A by B.', 'A candidates took a test and B failed. How many passed?', 'I had A litres and poured away B. What quantity is left?'],
 multiply=['A trays each have B rolls. Total number of rolls?', 'Find the product of A and B.', 'A buses have B riders apiece. How many passengers altogether?', 'A volunteers plant B trees each. How many trees did they plant?', 'Order A tickets at B dollars per ticket. Give the total cost.'],
 divide=['A pages are spread evenly across B sections. How many pages per section?', 'I paid A for B identical towels. What does a single towel cost?', 'Divide A by B.', 'Share A tokens between B players equally. What does one get?', 'We filled B identical boxes with A bolts in total. How many bolts per box?']),
variants(
 doneCount=['How many tasks in @X are complete?', 'Count the items that have been settled at @X.', 'For @X count the resolved tasks.', 'How many items in @X were marked finished?', 'What is the final count of done tasks in @X?'],
 openCount=['Count tasks for @X that are still unresolved.', 'Count the work items left to do on @X.', 'How many incomplete jobs belong to @X?', 'Find the number of pending jobs at @X.', 'How many tasks have not been completed on @X?'],
 doneTotal=['How much have all finished jobs cost on @X?', 'Add the charges of resolved tasks on @X.', 'Give total fees for completed work in @X.', 'Sum charges for all done jobs at @X.', 'For @X find the combined value of closed items.'],
 openTotal=['Get the bill for pending tasks at @X.', 'Find total expenses for unfinished jobs on @X.', 'Add the prices of all outstanding tasks at @X.', 'Find the overall cost of open work under @X.', 'What is the aggregate value of jobs yet to finish on @X?']),
variants(
 Card=['Build an info card "T" saying "V".','Create a card: label "T", body "V".','Make a notice card for "T" with message "V".','Add a small text card "T" reading "V".','Display "T" with message "V" as a card.','Show a card for "T" whose subtitle is "V".','Present a card with header "T" and content "V".','Use a status card "T" showing "V".','Print "T" and "V" on one card.','I want a card with heading "T" and text "V".'],
 Metric=['Build a KPI called "T" showing "V".','Render score "T" as the metric "V".','Show a dashboard metric "T" of "V".','Make the KPI widget "T" read "V".','Display an indicator tile for "T" with number "V".','Use a Metric labeled "T" set to "V".','Generate a number tile "T" equal to "V".','Metric display requested for "T" at "V".','Make a KPI named "T", value "V".','Present the figure "T" with value "V" as a metric.']),
[
 ('reply','Hello friend.'),('reply','Hey, how are you today?'),('reply','Thank you so much.'),('reply','Morning!'),
 ('delete','Delete the page @X please.','none'),('delete','I want to remove @X.','read'),('delete','Permanently delete the page @X.','review'),('delete','Erase the page @X.','review'),
 ('rename','Give @X the new name "T".','read'),('rename','Change @X to the name "T".','review'),('rename','Rename the page @X to "T".','none'),('rename','Set the title on @X to "T".','review'),
 ('pages','List the pages for this workspace.','none'),('title','Display the page title of @X.','none'),('currency','Give the stored currency under @X.','none'),('owner','Tell me who owns @X now.','none'),
 ('pages','Show me my pages.','read'),('tags','Check tags for @X please.','review'),('owner','Look up the owner on @X.','read'),('format','Get the date format preference for @X.','review')]]
if __name__=='__main__':prepare(cases,'confirm')
