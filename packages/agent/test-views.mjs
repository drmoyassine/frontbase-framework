// Synthetic, deterministic, serial, no model. Build @frontbase/agent first.
import assert from 'node:assert/strict';
import {checkVisualReply,describedView,displayRows,presentationInstruction,presentationOptions,
    retryRows,suppliedView,visualInstructions} from './dist/control-plane/index.js';

// Every group runs so that one failure cannot hide another. The summary fails.
const failures=[];
const show=v=>JSON.stringify(v)?.length>90?JSON.stringify(v).slice(0,90)+'…':JSON.stringify(v);
const group=(name,run)=>{
    try{run();console.log('PASS '+name)}
    catch(error){failures.push(name);console.log('FAIL '+name+': '+String(error.message).split('\n')[0]+
        (error.actual===undefined&&error.expected===undefined?'':' actual='+show(error.actual)+' expected='+show(error.expected)))}
};
const verify=(kind,question)=>{
    const check=checkVisualReply(visualInstructions[kind],question);
    assert.equal(typeof check,'function',question);
    return check;
};

group('whole-word labels before a connector word',()=>{
    // "A has 9": the label "a" also occurs inside "h-a-s". The verifier must
    // read the label, never a substring of the connector that follows it.
    for(const [kind,question,reply] of [
        ['Table','Display Sales as a table of Item and Qty. A has 9.','root = Table("Sales","Item|Qty;A|9")'],
        ['BarChart','Show a bar chart of Stock. S has 4 and T is 6.','root = BarChart("Stock","S|4;T|6")'],
        ['BarChart','Show a bar chart of Stock. I is 4 and O of 7.','root = BarChart("Stock","I|4;O|7")'],
        ['BarChart','Show a bar chart of Stock. T at 2 and F of 5.','root = BarChart("Stock","T|2;F|5")'],
        ['BarChart','Show a bar chart of Stock. H has 1 and W with 2.','root = BarChart("Stock","H|1;W|2")'],
        ['BarChart','Show a bar chart of Stock. Rose has 3 and Fern has 4.','root = BarChart("Stock","Rose|3;Fern|4")'],
        ['BarChart','Show a bar chart of Stock. Alpha 4 and Beta 6.','root = BarChart("Stock","Alpha|4;Beta|6")'],
        ['Table','Display Stock as a table of Item and Qty. Lamp 3 and Desk 4.','root = Table("Stock","Item|Qty;Lamp|3;Desk|4")'],
    ])assert.equal(verify(kind,question)(reply),reply,question);
});

group('relabelled, swapped, dropped, duplicated, copied and trailing replies stay rejected',()=>{
    const question='Show a bar chart of Stock. S has 4 and T is 6.';
    const right='root = BarChart("Stock","S|4;T|6")';
    const check=verify('BarChart',question);
    for(const wrong of [
        right.replace('"S|4','"Ha|4'),         // label read out of the connector word
        right.replace('"S|4','"As|4'),         // same, its tail
        right.replace('"S|4','"Elm|4'),        // relabel
        right.replace('"S|4;T|6','"S|4;S|6'),  // duplicate label
        'root = BarChart("Stock","S|6;T|4")',  // swapped numbers
        'root = BarChart("Stock","T|6;S|4")',  // reordered rows
        'root = BarChart("Stock","S|4")',      // dropped row
        'root = BarChart("Title","A|1;B|2")',  // copied example
        right+'; run()',                       // trailing code
        'root = Table("Stock","S|4;T|6")',     // wrong component
    ])assert.equal(check(wrong),retryRows,wrong);
    // A label that only occurs inside another word was never supplied.
    const inner=verify('BarChart','Show a bar chart of Stock. Alpha 4 and Beta 6.');
    for(const wrong of ['root = BarChart("Stock","Pha|4;Beta|6")','root = BarChart("Stock","Al|4;Beta|6")',
        'root = BarChart("Stock","Alpha|4;Eta|6")','root = BarChart("Stock","Alpha|4;Bet|6")'])
        assert.equal(inner(wrong),retryRows,wrong);
    assert.equal(inner('root = BarChart("Stock","Alpha|4;Beta|6")'),'root = BarChart("Stock","Alpha|4;Beta|6")');
    for(let i=1;i<=100;i++){
        const q='Show a bar chart of Stock. Rose has '+i+' and Fern has '+(i+1)+'.';
        const ok='root = BarChart("Stock","Rose|'+i+';Fern|'+(i+1)+'")';
        const c=verify('BarChart',q);
        assert.equal(c(ok),ok);
        for(const bad of [ok.replace('Rose','Elm'),ok.replace('Fern','Rose'),
            'root = BarChart("Stock","Fern|'+i+';Rose|'+(i+1)+'")',
            'root = BarChart("Stock","Rose|'+(i+1)+';Fern|'+i+'")',
            'root = BarChart("Stock","Rose|'+i+'")','root = BarChart("Title","A|1;B|2")',ok+'; run()'])
            assert.equal(c(bad),retryRows,bad);
    }
    const tab=verify('Table','Display Stock as a table of Item and Qty. Lamp 3 and Desk 4.');
    const good='root = Table("Stock","Item|Qty;Lamp|3;Desk|4")';
    assert.equal(tab(good),good);
    for(const bad of [good.replace('Qty','Price'),'root = Table("Title","Item|Units;A|1;B|2")',
        'root = Table("Stock","Item|Qty;Lamp|3;Desk|4;Sofa|5")'])assert.equal(tab(bad),retryRows,bad);
    assert.equal(checkVisualReply('Custom prompt','Example'),undefined);
    assert.equal(checkVisualReply(visualInstructions.Table),undefined);
});

group('described tables and bars bind without a model',()=>{
    for(let i=0;i<100;i++){
        const x='Section '+i,y='Section '+(101+i),m=i+'.25',n=120-i;
        const pairs=x+'|'+m+';'+y+'|'+n,title='Reading '+i;
        assert.equal(describedView('Generate a table called '+title+' using columns Unit and Load. '+x+': '+m+'; '+y+' = '+n),
            'root = Table("'+title+'","Unit|Load;'+pairs+'")');
        assert.equal(describedView('A bar chart named '+title+': '+x+' is '+m+', and '+y+' has '+n),
            'root = BarChart("'+title+'","'+pairs+'")');
        for(const invalid of [x+' is 2',y+' is -3',y+' is 12.34.5',y+' is 2 and fetch my data',y+' has 2 more',y+' has 1e9'])
            assert.equal(describedView('Show a bar chart titled Total. '+x+' is '+m+' and '+invalid),undefined,invalid);
    }
    // No pie, line or free-form chart, and no list without a title.
    for(const miss of ['Show a pie chart titled Spend. A has 1 and B has 2','Plot my sales as a table',
        'Draw a line chart called Trend. A has 1 and B has 2','Table: A|1','Make a table called. A has 1 and B has 2'])
        assert.equal(describedView(miss),undefined,miss);
});

group('presentation choice projects immutable rows and falls back to the table',()=>{
    const ask='Visualize: Unit|Load;Amber|12;Navy|3';
    const table='root = Table("Table","Unit|Load;Amber|12;Navy|3")';
    const bars='root = BarChart("Load","Amber|12;Navy|3")';
    const asTable='root = Table("Load","Unit|Load;Amber|12;Navy|3")';
    const options=presentationOptions(ask);
    assert.equal(options.table,table);
    assert.equal(options.project('BAR'),bars);
    assert.equal(options.project('bar.'),bars);
    assert.equal(options.project('table.'),asTable);
    assert.equal(options.project(' Table '),asTable);
    for(const choice of ['PIE','LINE','<tool>','BAR; Navy|99','BAR; Navy|9999','999','TABLE and BAR',''])
        assert.equal(options.project(choice),table,choice);
    // The presentation verifier only ever delegates to the same projection.
    const project=checkVisualReply(presentationInstruction,ask);
    assert.equal(typeof project,'function');
    assert.equal(project('BAR'),bars);
    assert.equal(project('PIE'),table);
    assert.equal(project('table'),asTable);
    // Three columns, duplicate labels, non-numeric amounts or a ragged row
    // leave the plain table and no model choice at all.
    for(const [text,expected] of [
        ['Visualize: A|B|C;1|2|3','root = Table("Table","A|B|C;1|2|3")'],
        ['Visualize: A|B;X|1;x|2','root = Table("Table","A|B;X|1;x|2")'],
        ['Visualize: A|B;X|y','root = Table("Table","A|B;X|y")'],
    ]){
        const only=presentationOptions(text);
        assert.equal(only.table,expected,text);
        assert.equal(only.project,undefined,text);
        assert.equal(checkVisualReply(presentationInstruction,text),undefined,text);
    }
    // A ragged row leaves no statement at all.
    for(const invalid of ['Visualize: A|B;X|1;Y|2;Z|3|4',ask+';Extra|1|0']){
        assert.equal(presentationOptions(invalid).table,undefined,invalid);
        assert.equal(presentationOptions(invalid).project,undefined,invalid);
    }
    // A repeated label or a negative amount keeps the table and drops the choice.
    for(const flat of [ask+';Amber|1',ask.replace('|12','|-1')]){
        assert.equal(presentationOptions(flat).table,'root = Table("Table","'+flat.slice('Visualize: '.length)+'")',flat);
        assert.equal(presentationOptions(flat).project,undefined,flat);
        assert.equal(checkVisualReply(presentationInstruction,flat),undefined,flat);
    }
    assert.equal(presentationOptions('Make a pie chart'),undefined);
    assert.equal(checkVisualReply(presentationInstruction,'Make a pie chart'),undefined);
    assert.equal(checkVisualReply(presentationInstruction),undefined);
});

group('control, bidi and line-separator characters never reach a display',()=>{
    const hex=c=>'U+'+c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0');
    for(const char of ['\u2028','\u2029','\u202e','\u2066','\u0001','\n','\u0085']){
        for(const [kind,value] of [['Table','A'+char+'B|C;1|2'],['Table','A|C;1'+char+'x|2'],
            ['BarChart','A'+char+'B|1'],['BarChart','A|1'+char+'.5']])
            assert.equal(displayRows(kind,value),undefined,kind+' '+hex(char));
        for(const text of ['Table: A'+char+'B|C;1|2','Bar chart: A'+char+'B|1','Table: A|C;1'+char+'x|2'])
            assert.ok(suppliedView(text).error,'supplied '+hex(char));
        // A trailing character is rejected, or trimmed when it is whitespace:
        // either way it never reaches the display.
        const trailing=suppliedView('Table: A|C;1|2'+char);
        assert.ok(trailing?.error || (trailing?.display && !JSON.stringify(trailing).includes(char)),'trailing '+hex(char));
    }
    assert.deepEqual(displayRows('Table','A|C;1|2'),{kind:'Table',headers:['A','C'],rows:[['1','2']]});
    assert.deepEqual(displayRows('BarChart','A|1'),{kind:'BarChart',bars:[{label:'A',value:'1'}],maximum:1});
});

assert.deepEqual(failures,[],failures.join('; '));
console.log('Whole-word labels, fail-closed replies, described views, presentation fallbacks and separator rejection passed.');
