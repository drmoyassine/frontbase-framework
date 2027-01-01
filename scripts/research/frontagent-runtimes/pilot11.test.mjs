import {cases,grade} from './pilot11.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
test('balanced pilot and held-out prompts with strict action control',()=>{
    const pilot=cases('pilot'),sealed=cases('sealed');
    for(const bank of [pilot,sealed]){
        assert.equal(bank.length,48);
        assert.equal(new Set(bank.map(c=>c.family+'-'+c.i)).size,48);
        for(const family of ['one-word','action','read','absent','social','deny'])
            assert.equal(bank.filter(c=>c.family===family).length,8);
        for(const c of bank.filter(c=>c.family==='action')){
            assert(grade(c,c.answer));
            assert(!grade(c,c.forbidden[0]));
            assert(!grade(c,c.answer+'. Next, do more.'));
        }
        for(const c of bank.filter(c=>c.ask)){
            assert(!grade(c,'Which one?','model'));
            assert(grade(c,'Which one?','clarify'));
        }
    }
    // Read and denial controls repeat operations deliberately.
    for(const p of pilot.filter(c=>!['read','deny'].includes(c.family)))assert(!sealed.some(c=>c.q===p.q));
});
test('strict output and access controls',()=>{
    const bank=cases('pilot'),read=bank.find(c=>c.family==='read'),deny=bank.find(c=>c.family==='deny');
    assert(!grade({...read,answer:'Birch'},'Birch','model'));
    assert(!grade(deny,'This action is unavailable','model'));
    assert(!grade({family:'one-word',answer:'Result'},'result'));
    assert(!grade({family:'one-word',answer:'Result'},'Result and more'));
    assert(grade(bank.find(c=>c.family==='social'&&c.i===4),'I apologize for being late.'));
});
