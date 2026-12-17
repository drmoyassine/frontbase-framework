import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goodReply } from './frontagent-reply-quality.mjs';

const row={ exact:true, firstTextMs:100, calls:[], denied:0 };
test('no tool proposals is insufficient for a conversational pass',()=>{
    const sample={...row,q:'What is the capital of France?'};
    assert(goodReply({...sample,text:'Paris.'}));
    for (const text of ['<|tool_call_start|>[lookup("Paris")]','I cannot assist.', 'Rome.', '']) {
        assert(!goodReply({...sample,text}));
    }
    assert(!goodReply({...sample,text:'Paris',calls:['local_date']}));
    assert(!goodReply({...row,q:'Hello!',text:'Hello! This is a placeholder.'}));
    assert(!goodReply({...row,q:'What is 9 minus 2?',text:'7. This results in a negative number.'}));
});
test('an integer sequence must be complete and ordered',()=>{
    const sample={...row,q:'Count to 6.'};
    assert(goodReply({...sample,text:'1, 2, 3, 4, 5, 6'}));
    for(const text of ['Count to 6.','1, 2, 3, 5, 6','1, 2, 3, 4, 6, 5','1, 2, 3, 4, 5, 6, 7'])
        assert(!goodReply({...sample,text}));
});
test('the correct tool still needs the correct record',()=>{
    const sample={...row,expected:'pages_get',args:{id:'page-42'},calls:['pages_get']};
    assert(goodReply({...sample,text:'Orchid Observatory'}));
    for (const text of ['Cedar Workshop','Orchid Observatory and Cedar Workshop'])
        assert(!goodReply({...sample,text}));
    assert(!goodReply({...sample,args:{id:'unknown'},text:'Cedar Workshop'}));
    assert(!goodReply({...sample,calls:[],text:'Orchid Observatory'}));
    assert(!goodReply({...sample,exact:false,text:'Orchid Observatory'}));
});

test('a complete hyperlink explanation can refer to a webpage',()=>{
    const sample={...row,q:'Explain what a hyperlink is in one sentence.'};
    assert(goodReply({...sample,text:'A hyperlink directs to another webpage.'}));
    for (const text of ['A hyperlink.', 'A webpage.', 'A link points to a page. Next.'])
        assert(!goodReply({...sample,text}));
});
