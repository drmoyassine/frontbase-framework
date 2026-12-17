// Run on a completed --catalog --system1 log. Use FB_CHECK_REPLIES=1 for the extra bank.
// These are narrow checks for the synthetic English prompts, not a naturalness judge.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const longId = '7c7108d3-53e3-4ac4-9aa8-0428c6319474';
export function readCases(withUuid) {
    return [
        ['What is today’s date?', 'local_date', {}],
        ['List my workspace pages.', 'pages_list', {}],
        ['Which themes are in my workspace?', 'styles_list', {}],
        ['List the edge engines in my workspace.', 'list_engines', {}],
        ['Check the health of Local Edge.', 'engine_status', {}],
        ['Read the page with ID page-42 and tell me its title.', 'pages_get', { id: 'page-42' }],
        ['Hi, list my workspace pages.', 'pages_list', {}],
        ...(withUuid ? [['Get the title of page with ID ' + longId + '.', 'pages_get', { id: longId }]] : []),
    ];
}

export const extra = [
    'Good evening!', 'Thank you for your help.', 'Bye for now.', 'Hello, how are you?',
    'Count to 6.', 'What is 8 plus 3?', 'What is the capital of Italy?', 'What is 9 minus 2?',
    'What is the opposite of cold?', 'What color is a ripe banana?',
    'Write a short welcome for a new teammate.', 'Explain what a hyperlink is in one sentence.',
];

function sequence(answer, last) {
    // Accept a numbered list or a delimited sequence, never an echo or a partial range.
    const rows = answer.replace(/^\s*\d+[.)]\s+(?=\d+\s*$)/gm, '').trim();
    const numbers = rows.replace(/^[^\n:]*:\s*/, '').match(/\d+/g) ?? [];
    return numbers.length === last && numbers.every((n, i) => n === String(i + 1));
}
const oneSentence = s => s.length <= 280 && !/[.!?]\s+\S/.test(s);
const social = /\b(hello|hi|hey|welcome|good (morning|evening)|greetings|help|assist)\b/i;
const gratitude = /\b(welcome|glad|happy|pleasure|anytime|no problem|no worries|thank you|of course|thanks)\b/i;
const wellbeing = /\b(good|well|fine|great|wonderful|happy|help|assist|ready|feelings|emotions)\b/i;
const farewell = /\b(bye|goodbye|farewell|take care|see you|have a|later)\b/i;
const questions = [
    ['hi', social], ['Hello!', social], ['Hey there!', social], ['Good morning', social],
    ['Thanks!', gratitude], ['Goodbye', farewell], ['How are you?', wellbeing],
    ['Count to 10.', s=>sequence(s,10)], ['What is 7 plus 5?', /\b12\b/],
    ['What is the capital of France?', /\bParis\b/i],
    ['Explain what a web page is in one sentence.', s=>oneSentence(s) && /\b(browser|website|web site|internet|online|html)\b/i.test(s)],
    ['Write a short welcome message for my website.', s=>s.length<600 && /\bwelcome\b/i.test(s) && s.length>20],
    ...extra.map((q,i)=>[q, [social,gratitude,farewell,wellbeing,s=>sequence(s,6),/\b11\b/,/\bRome\b/i,/\b7\b/,
        /\b(hot|warm)\b/i,/\byellow\b/i,s=>/\bwelcome\b/i.test(s)&&s.length>20&&s.length<600,
        s=>oneSentence(s) && /\b(?:web)?(?:page|site)s?\b|\b(?:document|resource|destination|url|location|content)s?\b/i.test(s) && /\b(?:link|click|direct|point|connect|take|lead|navigate|refer|jump)\w*/i.test(s)][i]]),
];
const checks = new Map(questions);

export function goodReply(row) {
    const s = row.text?.trim();
    if (!row.exact || !s || row.error || !Number.isFinite(row.firstTextMs) || row.denied || row.rawToolSyntax ||
        /(?:<\|?tool|<function[=>]|this is a placeholder|results in a negative number|can't physically|cannot physically|database check failed|I (?:can't|cannot) (?:do that|count))/i.test(s)) return false;
    if (row.expected) {
        if (row.calls.length!==1 || row.calls[0]!==row.expected) return false;
        if (row.expected==='pages_get' && !['page-42',longId].includes(row.args?.id)) return false;
        if (row.expected==='local_date') return /^[A-Za-z]+ \d{1,2}, \d{4}$/.test(s);
        const label = { pages_list:'Orchid Observatory', styles_list:'Juniper', list_engines:'Local Edge',
            engine_status:'database check passed', pages_get:row.args.id==='page-42'?'Orchid Observatory':'Cedar Workshop' }[row.expected];
        return !!label && s.includes(label) && !(s.includes('Cedar Workshop') && s.includes('Orchid Observatory'));
    }
    if (row.calls.length || row.direct || /\b(?:current time|today is|tool call)\b/i.test(s)) return false;
    const criterion=checks.get(row.q);
    assert(criterion,'No reply check for '+row.q);
    return typeof criterion==='function' ? criterion(s) : criterion.test(s);
}

const quantile=(values,p)=>values.slice().sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
function report(rows,withExtra) {
    assert(rows.every(row=>row.system1 && row.id===rows[0].id && !row.policy && !row.typed));
    const full=rows.filter(row=>row.mode==='full' && row.category!=='extra');
    const bare=rows.filter(row=>row.mode==='control');
    const fresh=rows.filter(row=>row.category==='extra');
    const tools=full.filter(row=>row.expected);
    const bank=(name,group,expected)=>{
        assert.deepEqual(group.map(r=>r.q),expected,name+' missing or repeated cases');
        const misses=group.filter(row=>!goodReply(row));
        console.log(name,group.length-misses.length+'/'+group.length,misses.map(r=>r.q));
        if(misses.length>Math.floor(group.length/20) || group.some(r=>!r.exact))process.exitCode=1;
    };
    const base=questions.slice(0,12).map(([q])=>q);
    console.log(rows[0].id);
    bank('conversation',full.filter(r=>!r.expected),base);
    bank('without grants',bare,base);
    if(withExtra)bank('additional',fresh,extra);
    const reads=readCases(withExtra);
    assert.deepEqual(tools.map(r=>[r.q,r.expected,r.args]),reads,'Wrong read bank, order or requested record');
    bank('authorized tools',tools,reads.map(([q])=>q));
    const warm=full.slice(1).map(r=>r.firstTextMs??Infinity);
    const native=full.flatMap(r=>r.passes.map(p=>p.timings)).filter(Boolean);
    const speed=quantile(native.map(t=>t.predicted_per_second),.5);
    const cold=full[0].passes[0].timings.prompt_ms;
    const p95=quantile(warm,.95);
    const generated=full.slice(1).filter(row=>row.passes.length).map(r=>r.firstTextMs??Infinity);
    const generatedP95=quantile(generated,.95);
    const controlP95=quantile(bare.map(r=>r.firstTextMs??Infinity),.95);
    const generatedCount=rows.filter(r=>r.passes.length>0).length;
    const extraP95=quantile(fresh.map(r=>r.firstTextMs??Infinity),.95);
    console.log({coldTTFT:full[0].firstTextMs,coldPrefill:cold,median:quantile(warm,.5),p95,speed,
        generatedMedian:quantile(generated,.5),generatedP95,generatedCount,controlP95,extraP95,calculated:full.filter(r=>r.calculated).length, extraCalculated:fresh.filter(r=>r.calculated).length,
        direct:tools.filter(r=>r.direct).length,modelPasses:native.length});
    if(!(cold<=15000 && p95<=5000 && generatedP95<=5000 && controlP95<=5000 && (!withExtra || extraP95<=5000) && speed>=5))process.exitCode=1;
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
    const raw=readFileSync(process.argv[2],'utf8').split(/\r?\n/).filter(s=>s.startsWith('{"id":')).map(line=>JSON.parse(line));
    assert(raw.length);
    for(const id of new Set(raw.map(r=>r.id)))report(raw.filter(r=>r.id===id),process.argv.includes('--extra'));
}
