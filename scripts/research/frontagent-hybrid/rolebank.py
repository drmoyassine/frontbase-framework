"""Final targeted evaluation, excluding all earlier development questions."""
from qualification import variants,bank,prepare
from pathlib import Path
import json
def generate():
    tasks=list(bank)
    tasks[3]=variants(
    add=['I earned B credits on top of my A credits. What is my new balance?', 'What do A plus B make?', 'We admitted A more people after B were inside. How many are inside now?', 'Our stock increased by B from A. How many now?', 'Yesterday A laps and today B laps. What is the combined number?'],
    subtract=['Deduct B dollars from A dollars.', 'What number is B less than A?', 'From A units subtract B.', 'We lost B out of A entries. How many survived?', 'A minus B equals what?'],
    multiply=['A multiplied by B is what?', 'There are A bags of B marbles each. Total marbles?', 'Compute the product of A and B.', 'Multiply B by A please.', 'The price is B euros per seat for A seats. Total price?'],
    divide=['We packed B boxes with A cards in total. How many cards per box?', 'A divided by B equals what?', 'What quotient do I get dividing A by B?', 'Cut A sheets into B equal piles. How many in each?', 'A coins split evenly across B envelopes. Count the coins per envelope.'])
    tasks[1]=variants(ask=[
    'We have 12 red and 7 green apples. How much do they weigh?', 'I added 24 cans plus 7 bottles. What is the volume?',
    'We brought 20 mugs and 5 plates. How much money did we spend?', 'We have 6 jackets and 4 vests. What is the total mass?',
    'I have 45 parcels to send in 5 batches. What is the postage fee?', 'We acquired 9 blankets plus 4 sheets. How heavy is the load?',
    'We caught 3 buses and 2 trains. Give the total distance.', 'We covered 80 kilometres in 2 stages. How many hours did we travel?',
    'We repaired 6 windows and 3 gates. How many days did it take?', 'I ordered 35 boxes and 2 bags. How many litres will they hold?',
    'Split 48 items into equal groups. How big is a group?', 'What is the full price of 11 glasses?', 'We have 82 books. What is the weight?',
    'Which collection owns that page?', 'What is the title at @Twin?', 'Which language applies to @Twin?', 'How much do the finished jobs at @Twin cost?',
    'Tell me the owner of the previous page.', 'Make a KPI headlined "T".', 'Can you display a card with only the heading "T" specified so far?'])
    prepare(tasks,'subset-temp')
    gold=[x for x in json.loads(Path('subset-temp-truth.json').read_text()) if x['category'] in ['clarify','math']]
    rows=[x for x in json.loads(Path('subset-temp.json').read_text()) if x['id'] in {k['id'] for k in gold}]
    for name,data in [('roles',rows),('roles-truth',gold)]:
        Path(name+'.json').write_bytes(json.dumps(data,sort_keys=True,separators=(',',':')).encode())
if __name__=='__main__':generate()
