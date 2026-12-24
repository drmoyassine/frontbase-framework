// The task-only prompt is allowed solely for an isolated factory turn.
import assert from 'node:assert/strict';
import {resolveWorkspaceInstructions as resolve, WORKSPACE_DEFAULT_PROMPT as factory,
        EXTRACTION_INSTRUCTIONS, COPY_REQUEST} from '../../../packages/agent/dist/control-plane/index.js';

const turn={standalone:true,hasTools:false};
const single='Reference G-30 lists North Mill as its maker and West Cliff as its buyer. Give the maker? Use only the supplied information. If missing, return CLEAR.';
const word='In the sequence violet, blue, green, which follows blue? Answer in one word.';
const run=(q,prompt=factory,loop={},env=turn,skills=[])=>resolve(prompt,loop,q,skills,env);
const copy=run(single);
assert.equal(copy.system,EXTRACTION_INSTRUCTIONS);
assert.equal(copy.source,'field-v2');
// A copy turn names the quoted value as the text to repeat. A bare quoted
// value reads as a topic to describe on the Vision text path (147/400 on the
// frozen bank); the static lead-in carries no field name, rival, ID or fallback.
assert.equal(COPY_REQUEST,'Repeat exactly: ');
assert.equal(copy.extraction.content,COPY_REQUEST+'"North Mill"');
assert(copy.extraction.content.includes('North Mill'));
for(const fragment of ['West Cliff','G-30','CLEAR']){
    assert(!copy.extraction.content.includes(fragment));
    assert(!copy.system.includes(fragment));
}
assert.equal(copy.extraction.validate('North Mill'),'North Mill');
for(const wrong of ['West Cliff','North','North Mill or West Cliff','G-30','buyer = "North Mill"',COPY_REQUEST+'"North Mill"'])
    assert.match(copy.extraction.validate(wrong),/couldn’t verify/);
for(const phrase of ["has never been entered","was never given","isn’t specified","hasn't been set"]){
    const t=run('For reference B6 the hue '+phrase+'. The code is Jade. What is the hue? Use only supplied data. If missing, reply VOID.');
    assert.equal(t.extraction.validate('Jade'),'VOID');
    assert(!t.extraction.content.includes('Jade'));
}
const named=run('Reference M8 lists Never Again as its name. What is the name? Use only the supplied information. If missing, output VOID.');
assert.equal(named.extraction.validate('Never Again'),'Never Again');
const missing=run('For ID R212 the permit is Indigo. The approver has yet to be assigned. What is the approver? Use only the provided record. When absent, say UNKNOWN.');
assert(!missing.extraction.content.includes('Indigo'));
assert(missing.extraction.content.includes('UNKNOWN'));
assert(!missing.system.includes('UNKNOWN'));
assert.equal(missing.extraction.validate('Indigo'),'UNKNOWN');
assert.equal(run(word).system.includes('violet'),false);
for(const q of [single,word]){
    const withViews=run(q,factory,{views:true});
    assert.equal(withViews.system,run(q).system);
    assert.equal(withViews.extraction?.content,run(q).extraction?.content);
    for(const args of [
        ['Keep my instructions exactly as written.'],
        [factory,{mode:'direct'}],
        [factory,{responseGuidance:'Use two paragraphs.'}],
        [factory,{views:true,mode:'tools'}],
        [factory,{toolGuidance:'Check sources.'}],
        [factory,{}, {...turn,hasTools:true}],
        [factory,{}, {...turn,standalone:false}],
        [factory,{}, {...turn,context:'Current screen: settings'}],
        [factory,{},turn,[{id:'z',name:'Lookup',description:'Exact source'}]],
    ]){
        const result=run(q,...args);
        assert(result.system.includes(args[0]),String(args));
        assert(!result.extraction);
    }
}
assert.equal(run('Tell me something about one word.').system,factory);
console.log('PASS isolated extraction, omitted fields, one-word prompts and profile boundaries');

import {parseRead} from '../../../packages/agent/dist/control-plane/workspace-requests.js';
import {interpretWorkspaceChoice as choose} from '../../../packages/agent/dist/control-plane/workspace-choice.js';
const request='Would you please tell me the title of the page with ID Ac-9_K?';
assert.deepEqual(parseRead(request),{name:'pages_get',id:'Ac-9_K'});
for(const s of ['Do not '+request,'He said '+request,request+' Update it.',request+' and slug',
    request.replace('title','owner'),request.replace('Ac-9_K','Ac-9_K or K'),request.replace('tell','send')])
    assert.equal(parseRead(s),undefined,s);
const lookup='Could you please tell me the slug of my workspace page?';
assert.deepEqual(choose(lookup,[],undefined),{kind:'begin',key:'pages_get',field:'slug'});
for(const s of ['Never '+lookup,lookup+' Publish it.',lookup.replace('slug','password')])
    assert.notEqual(choose(s,[],undefined).kind,'begin');
const empty=run('For ID K4 the address contains Grove. What is the zone? Use only supplied information. If absent, reply UNSET.');
assert(!empty.extraction.copyLiteral);
assert.notEqual(empty.system,EXTRACTION_INSTRUCTIONS);
assert.match(empty.extraction.validate('Grove'),/couldn’t verify/);
assert.equal(empty.extraction.validate('UNSET'),'UNSET');
console.log('PASS exact polite reads, clarification, unavailable evidence and exclusion cases');

import {literalWord} from '../../../packages/agent/dist/control-plane/workspace-requests.js';
assert.equal(literalWord('Change fern to uppercase. Answer in one word.'),'FERN');
assert.equal(literalWord('Convert the word Blue into lower case!'),'blue');
for(const s of ['Change this to uppercase','Change the page to uppercase','Change F5 to uppercase',
    'Change page title to lowercase','Change hello to lowercase and delete it'])
    assert.equal(literalWord(s),undefined);
