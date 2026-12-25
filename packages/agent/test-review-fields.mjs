// Synthetic, deterministic, serial, no model. Build @frontbase/agent first.
// The one exact-field check shared by scheduled and interactive reviews.
import assert from 'node:assert/strict';
import {reviewExactReply,reviewFields,reviewFieldLine,reviewQuestion} from './dist/control-plane/index.js';

const text='Vault-Rack: Garnet Wall\nPier : Crane-19\nHub:  Blue\n';
// Only the model's own reply is read. A bare value or the complete labeled
// line, in the spacing the record used, is accepted and reduced to the value.
assert.deepEqual(reviewExactReply(text,'Vault-Rack','Garnet Wall'),{reply:'Garnet Wall'});
assert.deepEqual(reviewExactReply(text,'Vault-Rack','  Garnet Wall \n'),{reply:'Garnet Wall'});
assert.deepEqual(reviewExactReply(text,'Vault-Rack','Vault-Rack: Garnet Wall'),{reply:'Garnet Wall'});
assert.deepEqual(reviewExactReply(text,'Vault-Rack','\nVault-Rack: Garnet Wall \n'),{reply:'Garnet Wall'});
assert.deepEqual(reviewExactReply(text,'Pier','Crane-19'),{reply:'Crane-19'});
// The record's own spacing is part of its line. A re-spaced line is not it.
assert.equal(reviewExactReply(text,'Pier','Pier: Crane-19'),null);
assert.deepEqual(reviewExactReply(text,'Hub','Hub:  Blue'),{reply:'Blue'});
assert.deepEqual(reviewExactReply(text,'Hub','Hub: Blue'),null);

// Nothing else is an answer: no filling from the source, no case folding, no
// partial value, no other field, no label for a different field.
for(const reply of ['','   ','garnet wall','Garnet','Garnet Wall.','Garnet Wall!\n','Garnet Wall and more',
    'Crane-19','Pier: Crane-19','Hub: Blue','Vault-Rack: Garnet Wall\nHub: Blue','Vault-Rack: Crane-19',
    'The Vault-Rack value is Garnet Wall','Vault-Rack is Garnet Wall','Vault Rack: Garnet Wall',' Vault-Rack:  Garnet Wall '])
    assert.equal(reviewExactReply(text,'Vault-Rack',reply),null,JSON.stringify(reply));
// A reply that is itself another field's whole value is never stripped.
assert.equal(reviewExactReply('Detail: Vault: Rack\nVault: Rack','Vault','Vault: Rack'),null);
assert.deepEqual(reviewExactReply('Detail: Vault: Rack\nVault: Rack','Detail','Vault: Rack'),{reply:'Vault: Rack'});
// The same value under two labels: a reply naming the other label is withheld.
assert.equal(reviewExactReply('Sender: Palm\nRecipient: Palm','Sender','Recipient: Palm'),null);
assert.deepEqual(reviewExactReply('Sender: Palm\nRecipient: Palm','Sender','Palm'),{reply:'Palm'});

// Eligibility comes only from the approved text, never from the model.
assert.deepEqual(reviewFields(text).map(r=>r.label),['Vault-Rack','Pier','Hub']);
assert.deepEqual(reviewFields('Report your assigned field only.\nSender = Elm | Recipient = Palm'),[]);
assert.deepEqual(reviewFields('Sender: Elm\nsender: Palm'),[]);
assert.deepEqual(reviewFields('Sender:'),[]);
assert.deepEqual(reviewFields('127.0.0.1: Elm'),[]);
assert.equal(reviewFieldLine.test('Sender: Elm\nRecipient: Palm'),false);
for(const label of ['Vault','vault-rack','sender','','Sender '])
    assert.equal(reviewExactReply(text,label,'Garnet Wall'),null,JSON.stringify(label));
assert.equal(reviewExactReply('', 'Sender','Elm'),null);

// Labels are constrained before they can reach the question or the input.
// The qualified line-repeat form quotes the label prefix by design (frozen
// banks 694/682/686 of 700, zero competing deliveries); the question still
// must stay single-line and must never contain an answer value.
assert.doesNotMatch(reviewQuestion('Sender'),/Elm|\n/);
assert.equal(reviewQuestion('Sender'),'Repeat the line that begins with "Sender:" exactly as written. Output nothing else.');
assert.equal(reviewExactReply('Sender: Elm',reviewQuestion('Sender'),'Elm'),null);
console.log('PASS one exact-field rule for scheduled and interactive reviews');
