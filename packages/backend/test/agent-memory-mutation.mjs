// Exercise compiled guards in isolated processes. Never alter a checkout,
// database or the package files. A mutant must fail an assertion, not loading.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const policy='/agent/dist/control-plane/memory.js';
const service='/backend/dist/api/agent-memory.js';
const episodes='/backend/dist/api/agent-episodes.js';
const episodeSuite='./agent-episodes.mjs';
const intelligenceSuite='./agent-intelligence.mjs';
const intelligence='/agent/dist/control-plane/intelligence.js';
const draftSuite='./agent-proposals.mjs';
const proposals='/backend/dist/api/agent-proposals.js';
const match='/agent/dist/control-plane/proposals.js';
const library='/backend/dist/api/agent-knowledge.js';
const reviewSuite='./agent-knowledge.mjs';
const discovery='/agent/dist/control-plane/knowledge-discovery.js';
const discoverySuite='./agent-discovery.mjs';
const learning='/backend/dist/api/agent-learning.js';
const learnSuite='./agent-learning.mjs';
const verifier='/backend/dist/api/agent-verification.js';
const verifySuite='./agent-verification.mjs';
const bridge='/backend/dist/api/memory-bridge.js';
const bridgeSuite='./memory-bridge.mjs';
const record='/backend/dist/api/record-connection.js';
const comparison='/agent/dist/control-plane/learning.js';
const compareSuite='../../agent/test-learning.mjs';
const embedding='/agent/dist/control-plane/embeddings.js';
const embeddingSuite='./agent-embeddings.mjs';
const smartSuite='./agent-smart-discovery.mjs';
const assignment='/backend/dist/api/routes/workspace-guidance.js';
const mutations=[
    ['explicit grant denial',assignment,'!resolveMemoryAccess(recipient, destination)','false',smartSuite],
    ['workspace actor',assignment,'recipient.actor.id !== user','false',smartSuite],
    ['workspace tenant',assignment,'recipient.scope.tenant !== tenant','false',smartSuite],
    ['workspace revision',assignment,'recipient.agent.revision !== agent.revision','false',smartSuite],
    ['workspace authorization',assignment,'!await card.authorize(card, recipient, destination, signal)','false',smartSuite],
    ['workspace candidate set',assignment,"read === pool + '.' + i","read.endsWith('.' + i)",smartSuite],
    ['embedding identity',embedding,'revision, dimensions, binding, destination,','revision, dimensions, destination,',embeddingSuite],
    ['embedding destination',embedding,'revision, dimensions, binding, destination,','revision, dimensions, binding,',embeddingSuite],
    ['embedding grant',embedding,'c.topic, c.revision, c.stamp, c.appliesWhen','c.topic, c.revision, c.appliesWhen',embeddingSuite],
    ['embedding cancellation',embedding,'epoch === version &&','true &&',embeddingSuite],
    ['embedding generation',embedding,'revision === adapter.revision &&','true &&',embeddingSuite],
    ['context changed during read','/agent/dist/control-plane/context-permissions.js','!signal.aborted && matches(who, where) ? value : null','value','./context-permissions.mjs'],
    ['late rival revocation',discovery,'!await cleared(current.filter(row => row !== winner), abort)','false','./context-permissions.mjs'],
    ['live ranking authorization',discovery,'!await cleared(cards, signal)','false','./context-permissions.mjs'],
    ['cached label integrity',library,'card.appliesWhen === appliesWhen','true','./context-permissions.mjs'],
    ['reviewed answer release','/agent/dist/run-agent-turn.js','&& await stillApproved()', '&& true','./context-permissions.mjs'],
    ['unique comparison trial',comparison,'trials.has(row.trial)','false',compareSuite],
    ['observation trial',comparison,'event.trial !== row.trial','false',compareSuite],
    ['observation predecessor',comparison,'event.previous !== last.id','false',compareSuite],
    ['latest outcome status',comparison,'row.status === status','true',compareSuite],
    ['answer release','/agent/dist/run-agent-turn.js','&& await stillApproved()', '&& true','./record-connection.mjs'],
    ['server-only check','/backend/dist/api/routes/workspace-models.js',"destination !== 'browser' && !check", 'false','./record-connection.mjs'],
    ['device field read',record,'field === key','true','./record-connection.mjs'],
    ['device field write',record,'edit.key === key','true','./record-connection.mjs'],
    ['device field grant',record,'live.key !== key','false','./record-connection.mjs'],
    ['handoff destination',bridge,'where === destination','true',bridgeSuite],
    ['handoff partition',bridge,'origin.partition !== next.partition','false',bridgeSuite],
    ['live handoff sender',bridge,'sender?.binding === origin.binding','true',bridgeSuite],
    ['lease integrity',bridge,'proof.seal === seal','true',bridgeSuite],
    ['device revocation',bridge,'identity.id, identity.generation, writable','identity.id, 1, writable',bridgeSuite],
    ['publication refresh',bridge,'String(latest.revision)',"'1'",bridgeSuite],
    ['action ticket',verifier,'event.ticket !== action','false',verifySuite],
    ['action correlation',verifier,'event.correlation !== correlation','false',verifySuite],
    ['precondition before dispatch',verifier,'pre(record) !== true','false',verifySuite],
    ['precondition at commit',verifier,'pre(event.record) !== true','false',verifySuite],
    ['action origin',verifier,'event.source !== policy.actionSource','false',verifySuite],
    ['action authority',verifier,'event.authority !== policy.actionAuthority','false',verifySuite],
    ['outcome identity',verifier,'event.rule !== id','false',verifySuite],
    ['outcome source',verifier,'event.source !== source','false',verifySuite],
    ['outcome authority',verifier,'event.authority !== authority','false',verifySuite],
    ['outcome version',verifier,'event.version !== version','false',verifySuite],
    ['partial record',verifier,"read('record', key) == null",'false',verifySuite],
    ['early scheduled receipt',learning,'event.time < prior[0].time + effect.waitMs','false',verifySuite],
    ['shared action check',verifier,'first?.evidence !== anchor','false',verifySuite],
    ['workflow execution',verifier,'event.executionId === executionId','true',verifySuite],
    ['immutable snapshot digest',verifier,"await host.sign('verification-evidence-v1', event)","'a'.repeat(64)",verifySuite],
    ['exact draft observation',learning,'s.id === last.id','true',learnSuite],
    ['draft topic',learning,'policy.topic !== topic','false',learnSuite],
    ['concurrent correction',learning,'tail.records.length ||','false ||',learnSuite],
    ['private identity',learning,'memoryBinding({ ...member, scope: current.scope }) !== binding','false',learnSuite],
    ['case isolation',learning,"'learning-log-v1', binding, host.audience, run","'learning-log-v1', host.audience, run",learnSuite],
    ['learning session invalidation',learning,'closed = true','return false',learnSuite],
    ['application requires active revision',library,'active && snapshot.state.active !== spec.revision','false',learnSuite],
    ['prepared source',learning,'card.stamp !== versionKey','false',learnSuite],
    ['read-only assignment',learning,'!write || grant.writable','true',learnSuite],
    ['evidence origin',learning,'event.trial === trial','true',learnSuite],
    ['unchanged evidence',learning,'JSON.stringify(current) === JSON.stringify(event)','true',learnSuite],
    ['correction predecessor',learning,'event.previous === last?.id','true',learnSuite],
    ['unknown result',learning,"last.kind === 'applied' ? 'unknown'","last.kind === 'applied' ? 'passed'",learnSuite],
    ['harm overrides match',learning,"last.harm ? 'harm'","false ? 'harm'",learnSuite],
    ['immutable objective',learning,"cohort, spec, versionKey","cohort, spec.run, versionKey",learnSuite],
    ['catalog change',discovery,'current.length !== versions.size || new Set(current.map(identity)).size !== versions.size','false','./agent-smart-discovery.mjs'],
    ['revision stamp',discovery,'c.topic, c.stamp, c.revision','c.topic, c.revision','./agent-smart-discovery.mjs'],
    ['qualifier change',discovery,'c.appliesWhen, c.qualifiers]', 'c.appliesWhen]','./agent-smart-discovery.mjs'],
    ['required qualifier',discovery,'!picked.qualifiers.every(t => words.has(t))','false',discoverySuite],
    ['close ranks',discovery,'best.score - second.score < 0.08','false',discoverySuite],
    ['discovery threshold',discovery,'best.score < 0.45','false',discoverySuite],
    ['distinguishing token',discovery,'changed.length === 1 &&','false &&',discoverySuite],
    ['disabled skills',discovery,'!skillsOff &&','true &&',discoverySuite],
    ['granted skills',discovery,'input.skills.includes(card.skillId)','true',discoverySuite],
    ['published profile skills','/backend/dist/api/routes/workspace-harness.js','skills: skills.filter(s => options.knowledge.skills.includes(s.id)).map(s => s.id)','skills: options.knowledge.skills',discoverySuite],
    ['host destination','/backend/dist/api/routes/workspace-harness.js','binding.destination !== options.inferenceDestination','false',discoverySuite],
    ['final approval read','/agent/dist/run-agent-turn.js','const current = await source.read(recipient, destination, turnSignal).catch(() => null);','const current = {text:fragments.at(-1).text};',discoverySuite],
    ['history permission recheck',library,'for (const check of guards)','for (const check of [])',reviewSuite],
    ['nominated proposal',library,'source.nominated.draft !== ref.draft','false',reviewSuite],
    ['restricted destination',library,'!resolveMemoryAccess(await access(), destination)','false',reviewSuite],
    ['exact shared audience',library,'memoryBinding({ ...member, scope: source.audience }) !== binding','false',reviewSuite],
    ['same workspace',library,'owner.scope.workspace !== workspace','false',reviewSuite],
    ['reviewer source case',library,'return permit?.partition === grant.partition &&','return Boolean(permit) ||',reviewSuite],
    ['reviewer identity',library,'memoryBinding({ ...member, scope: owner.scope }) === permit.binding','true',reviewSuite],
    ['approval identity',library,'prior.op !== cmd.approval','false',reviewSuite],
    ['rejection gate',library,"prior.action !== 'approve'","false",reviewSuite],
    ['source withdrawal',library,'const latest = await origin(ref.source);','const latest = source;',reviewSuite],
    ['exact wording',library,'proof.seal !== entry.seal','false',reviewSuite],
    ['review expiry',library,'Date.now() < Math.min(entry.expiresAt, entry.decidedAt + retentionMs)','true',reviewSuite],
    ['opposing evidence',library,'sheet.suggestions.some(s => s.stance !== chosen.stance)','false',reviewSuite],
    ['matched source',library,'!supports.some(e => draft.matchingTasks.includes(e.task))','false',reviewSuite],
    ['clearance','/backend/dist/api/knowledge-redaction.js','JSON.stringify(item) === JSON.stringify(value.data)','true',reviewSuite],
    ['complete episode',proposals,"page.episode?.status !== 'complete'","page.episode?.status === 'complete'",draftSuite],
    ['proposal closure time',proposals,'close.time > Date.now()','false',draftSuite],
    ['proposal observation time',match,'answer.entry.eventTime > at','false',draftSuite],
    ['observations only',match,"answer.entry.basis !== 'observed'","false",draftSuite],
    ['proposal conditions',match,'r.equals === text','true',draftSuite],
    ['private author',proposals,"', author, ","', ",draftSuite],
    ['policy revision',proposals,"author, plan, projection.evidence","author, projection.evidence",draftSuite],
    ['submission basis',proposals,'state.basis !== item.basis','false',draftSuite],
    ['proposal evidence revision',proposals,'!await page.current()','false',draftSuite],
    ['rule origin',proposals,"item.origin === 'rule'","false",draftSuite],
    ['duplicate advice',proposals,'adviceKey(d.advice) === key','false',draftSuite],
    ['prior draft replay',proposals,'if (prior)','if (false)',draftSuite],
    ['legacy expiry',episodes,'if (page.evidence.some','if (false && page.evidence.some',intelligenceSuite],
    ['intelligence recipient',episodes,'memoryBinding(recipient)','binding',intelligenceSuite],
    ['intelligence destination',episodes,'await state(name, asOf, destination)','await state(name, asOf, undefined)',intelligenceSuite],
    ['profile revision',episodes,'if (!await check())','if (false)',intelligenceSuite],
    ['verified conflict',intelligence,'active.map(e => e.text)','active.map(e => 1)',intelligenceSuite],
    ['effective date',intelligence,'event.validFrom ?? event.time','event.time',intelligenceSuite],
    ['proposal cannot establish fact',intelligence,"basis === 'inferred' ? 'proposed'","false ? 'proposed'",intelligenceSuite],
    ['retired field write barrier','/backend/dist/api/offline-store.js','unlessRetired && await this.sign','false && await this.sign',intelligenceSuite],
    ['interrupted erase',episodes,'retired.has(event.field)','false',intelligenceSuite],
    ['episode partition',service,"'agent-episode-v1', initial.partition, task","'agent-episode-v1', task",episodeSuite],
    ['episode recipient',episodes,'memoryBinding(recipient)','binding',episodeSuite],
    ['episode destination',episodes,'permitted(false, destination)','permitted(false)',episodeSuite],
    ['episode revocation',episodes,'before !== await revision() || !await permitted(false, destination)','before !== await revision()',episodeSuite],
    ['episode grant before insert',service,'if (!await permitted(true))','if (false)',episodeSuite],
    ['episode revision',episodes,'before !== await revision()','false',episodeSuite],
    ['episode position',episodes,'String(event.order), event.id','String(1), event.id',episodeSuite],
    ['actor identity',policy,'principal(actorGrant.actor) !== actor','false'],
    ['published revision',policy,'[agent.id, agent.revision]','[agent.id]'],
    ['both assignments',policy,'partition(grant.scope) !== bucket','false'],
    ['personal owner',policy,"scope.preset === 'personal' && principal(scope.owner) !== actor",'false'],
    ['workspace key',policy,'scope.tenant, scope.workspace, scope.space','scope.tenant, scope.space'],
    ['case key',policy,'...prefix, scope.source, scope.entity, scope.record','...prefix, scope.source, scope.entity'],
    ['audience key',policy,'...prefix, scope.audience','...prefix'],
    ['recipient',service,'memoryBinding(recipient)','binding'],
    ['model boundary',policy,'!grant.destinations.includes(destination)','false'],
    ['selected transport','/backend/dist/api/routes/workspace-harness.js','binding.destination !== options.inferenceDestination','false'],
    ['authority change',service,'now.binding !== binding','false'],
    ['write grants',service,'!write || now.writable','true'],
    ['pre-commit revocation','/backend/dist/api/offline-store.js','await this.beforeCommit();','void 0;'],
    ['cached summary',service,'result?.revision !== before','!result'],
    ['recheck after read',service,'before !== await revision() || !await permitted(false, destination)','before !== await revision()'],
];

const cwd=fileURLToPath(new URL('.',import.meta.url));
const run=code=>spawnSync(process.execPath,['--input-type=module','-e',code],{
    cwd,encoding:'utf8',timeout:45000,env:{...process.env,FRONTBASE_TEST_POSTGRES_URL:''},
});
const baseline=run("await import('./agent-memory.mjs')");
assert.equal(baseline.status,0,baseline.stderr.slice(-600));
for(const [label,path,find,replacement,suite='./agent-memory.mjs'] of mutations){
    const job=run(`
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
console.log(mutations.length,'memory access mutations rejected');
