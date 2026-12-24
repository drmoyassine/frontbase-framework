// Exercise the compiled exact-field check in isolated processes. Never alter a
// checkout, database or the package files. A mutant must fail an assertion, not
// loading. Each mutant removes one rule of the scheduled and interactive check.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const policy='/agent/dist/control-plane/workspace-policy.js';
const run='/backend/dist/api/routes/workspace-run.js';
const ruleSuite='../../agent/test-review-fields.mjs';
const runSuite='./workspace-run-fields.mjs';
const mutations=[
    // The shared rule: parse only the model's own reply and never loosen it.
    ['any bare reply',policy,'if (raw === ref.value)','if (true)',ruleSuite],
    ['other label line',policy,'labeled[1].trim() === ref.label','true',ruleSuite],
    ['ambiguous label',policy,"!lines.some(line => line.includes(':') && line.slice(line.indexOf(':') + 1).trim() === raw)",'true',ruleSuite],
    ['re-spaced line',policy,'lines.some(line => line.trim() === raw)','true',ruleSuite],
    // The interactive child run: refuse, ask, check, withhold.
    ['field count',run,'fields && (!reviews || fields.length !== reviews.length ||','fields && (',runSuite],
    ['unknown label',run,'fields.some(name => !reviewFields(text).some(r => r.label === name))','false',runSuite],
    ['reviewer question',run,"text + '\\n\\n' + reviewQuestion(fields[index])",'text',runSuite],
    ['check skipped',run,'if (checked.some(item => !item))','if (false)',runSuite],
    ['validator bypassed',run,'const out = reviewExactReply(text, fields[i], result.reply);','const out = { reply: result.reply };',runSuite],
    ['withheld replies kept',run,'delete next.reviews;','void 0;',runSuite],
    ['withheld set published',run,"state: 'unverified'","state: 'completed'",runSuite],
];

const cwd=fileURLToPath(new URL('.',import.meta.url));
const runSuiteIn=code=>spawnSync(process.execPath,['--input-type=module','-e',code],{
    cwd,encoding:'utf8',timeout:45000,env:{...process.env,FRONTBASE_TEST_POSTGRES_URL:''},
});
for(const suite of [ruleSuite,runSuite]){
    const baseline=runSuiteIn(`await import(${JSON.stringify(suite)})`);
    assert.equal(baseline.status,0,suite+' baseline: '+baseline.stderr.slice(-600));
}
for(const [label,path,find,replacement,suite] of mutations){
    const job=runSuiteIn(`
        import {registerHooks} from 'node:module';
        let applied=false;
        registerHooks({load(url,context,next){
            const out=next(url,context);
            if(!url.endsWith(${JSON.stringify(path)}))return out;
            const source=Buffer.from(out.source).toString();
            const modified=source.replaceAll(${JSON.stringify(find)},${JSON.stringify(replacement)});
            if(modified!==source)applied=true;
            return {...out,source:modified};
        }});
        try { await import(${JSON.stringify(suite)}); if(!applied)throw Error('Mutation did not match compiled guard'); }
        catch(e){if(!applied||e.code!=='ERR_ASSERTION')throw e;process.exitCode=17;}
    `);
    assert.equal(job.status,17,label+' must fail its check. '+job.stderr.slice(-500));
    console.log('Rejected mutation',label);
}
console.log(mutations.length,'exact-field review mutations rejected');
