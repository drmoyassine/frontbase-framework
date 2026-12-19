import assert from 'node:assert/strict';
import {libraryFixture,admin,consumer,id,approval,publish,target} from './knowledge-fixture.mjs';
import {member,user,make} from './intelligence-fixture.mjs';

const {db,host,other,policy,submit,writer}=await libraryFixture();
try {
    const topic='total-cost';
    const editor=await host.knowledge(policy(topic,admin));
    const reader=await other.knowledge(policy(topic,consumer));
    const first=await submit(topic,'first','Include housing');
    const preview=await editor.preview(first.ref);
    assert(preview,'Expected a reviewable draft');
    assert.equal(preview.evidence[0].sources[0].id,first.events[1].id);
    assert.deepEqual(preview.candidate,first.clear);
    assert.equal(await reader.preview(first.ref),null);
    assert.equal(await reader.history(),null);
    assert.equal(await reader.current('browser'),null);
    const approve=approval(first.ref,preview);
    assert.equal(await reader.decide(approve),'denied');
    assert.equal(await editor.decide({...approve,ticket:'0'.repeat(64)}),'denied');
    assert.equal(await editor.decide({...approve,grant:'publish'}),'denied');
    assert.equal(await editor.decide(approve),'saved');
    assert.equal(await editor.decide(approve),'duplicate');
    assert.equal(await reader.current('browser'),null,'Approval is separate from publication');
    assert.equal(await editor.decide({...publish(approve),approval:id()}),'denied');
    const release=publish(approve);
    assert.equal(await editor.decide(release),'saved');
    assert.equal(await editor.decide(release),'duplicate');
    const released=await reader.current('browser');
    assert(released,'Reader should receive a cleared revision');
    assert.deepEqual(released,{...first.clear,revision:1,publishedAt:released.publishedAt,expiresAt:released.expiresAt});
    assert(!/Mira|XYZ-6138|202|@|Private suggestion|basis|selection|source|draft/i.test(JSON.stringify(first.clear)));
    assert.equal(await reader.history(),null);
    console.log('Explicit approval, separate publication, exact content and replay passed.');

    const second=await submit(topic,'second','Check insurance',true);
    const review=await editor.preview(second.ref);
    assert.deepEqual(review.candidate,second.clear);
    const reject=approval(second.ref,review,'reject');
    assert.equal(await editor.decide(reject),'saved');
    assert.equal(await editor.decide(publish(reject)),'denied');
    assert.equal((await editor.history()).decision.action,'reject');
    assert.equal(await editor.decide(approval(second.ref,review)),'conflict');
    assert.deepEqual(await reader.current('browser'),released);
    const accepted=approval(second.ref,await editor.preview(second.ref));
    assert.equal(await editor.decide(accepted),'saved');
    second.source.cleared=[];
    assert.equal(await editor.decide(publish(accepted)),'denied');
    second.source.cleared=[second.clear];
    assert.equal(await editor.decide(publish(accepted)),'saved');
    assert.equal((await reader.current('browser')).revision,2);
    const history=await editor.history();
    assert.deepEqual(history.revisions.map(x=>x.revision),[1,2]);
    // The second source lookup revokes the first while the history is still assembling.
    let grantFirst=true;
    const racedHistory=await host.knowledge(policy(topic,admin,{origin:async key=>{
        if(key==='second'){grantFirst=false;return second.source;}
        return grantFirst?first.source:null;
    }}));
    assert.equal(await racedHistory.history(),null,'Previously inspected source was revoked during history read');
    assert.deepEqual(history.revisions.map(r=>r.selection),[first.ref,second.ref]);
    assert.equal(history.active,2);
    const restore={op:id(),version:history.version,action:'rollback',revision:1};
    first.source.author=async()=>null;
    assert.equal(await editor.decide(restore),'denied');
    first.source.author=async()=>user;
    assert.equal(await editor.decide(restore),'saved');
    const back=await reader.current('browser');
    assert.equal(back.revision,3);
    assert.equal(back.restoredFrom,1);
    assert.equal(back.expiresAt,released.expiresAt);
    assert.deepEqual(back.advice,first.clear.advice);
    console.log('Rejection, stale version, revalidation, skill publication and non-extending rollback passed.');
    const otherReader=await other.knowledge(policy(topic,member('advisor','read',{...target,audience:'elsewhere'})));
    assert.equal(await otherReader.current('browser'),null);
    const wrongEditor=await other.knowledge(policy(topic,member('director','write',{...target,audience:'elsewhere'})));
    assert.equal(await wrongEditor.preview(first.ref),null);
    const coworker=await other.knowledge(policy(topic,member('other','write',target)));
    assert.equal(await coworker.preview(first.ref),null);
    assert.equal(await coworker.history(),null);
    const wrongTenant=await other.knowledge(policy(topic,member('director','write',{...target,tenant:'north'})));
    assert.equal(await wrongTenant.preview(first.ref),null);
    const outsider=await other.knowledge(policy(topic,member('director','write',{...target,workspace:'south'})));
    first.source.audience={...target,workspace:'south'};
    assert.equal(await outsider.preview(first.ref),null);
    first.source.audience=target;
    let membership=consumer;
    const changing=await other.knowledge(policy(topic,consumer,{audience:async()=>membership}));
    assert.deepEqual(await changing.current('browser'),back);
    membership=member('new-login','read',target);
    assert.equal(await changing.current('browser'),null);
    membership=consumer;
    assert.equal(await changing.current('browser'),null);
    first.source.reviewer=async()=>member('director','read',{...user.scope,record:'wrong'});
    assert.equal(await editor.preview(first.ref),null);
    first.source.reviewer=async()=>member('director','read');
    first.source.author=async()=>null;
    assert.equal(await reader.current('browser'),null,'Never silently fall back to revision two');
    first.source.author=async()=>user;
    first.source.privateTerms=[];
    assert.equal(await reader.current('browser'),null,'Clearance no longer matches');
    first.source.privateTerms=['Mira'];
    assert.deepEqual(await reader.current('browser'),back);
    console.log('Audience, workspace, case, source and account change checks passed.');

    // The host can replace the entire sharing policy while a source is being read.
    let available=true;
    const race=await other.knowledge(policy(topic,consumer,{origin:async()=>{
        if(!available)return null;
        return {...first.source,author:async()=>{available=false;return user;}};
    }}));
    assert.equal(await race.current('browser'),null,'Withdrawn source policy during evidence lookup');

    // Editing the source makes old approval, active revision and rollback unusable.
    await writer.episodes.capture('first',make(6,'application','outcome','updated',6));
    assert.equal(await reader.current('browser'),null);
    assert.equal(await editor.decide({...restore,op:id(),version:restore.version+1}),'denied');
    assert.equal((await editor.history()).revisions.length,1);
    console.log('Live source changes invalidate previously published guidance.');
    const short=policy('retention',admin,{retentionMs:60000,keepRevisions:2});
    const limited=await host.knowledge(short);
    const item=await submit(short.topic,'lease','Check timing');
    const p=await limited.preview(item.ref);
    const concurrent=await Promise.all([limited.decide(approval(item.ref,p)),limited.decide(approval(item.ref,p))]);
    assert.deepEqual(concurrent.sort(),['conflict','saved']);
    const decision=(await limited.history()).decision;
    assert.equal(await limited.decide(publish({op:decision.op,version:0})),'saved');
    for (let revision=1;revision<=2;revision++)
        assert.equal(await limited.decide({op:id(),version:revision+1,action:'rollback',revision}),'saved');
    const recent=await limited.history();
    assert.deepEqual(recent.revisions.map(r=>r.revision),[2,3]);
    assert.equal(await limited.decide({op:id(),version:recent.version,action:'rollback',revision:1}),'denied');
    assert.equal(await limited.decide({op:id(),version:recent.version,action:'withdraw'}),'saved');
    assert.equal(await limited.current('browser'),null);
    assert.equal(await limited.decide({op:id(),version:recent.version+1,action:'rollback',revision:2}),'saved');
    const pending=approval(item.ref,await limited.preview(item.ref));
    assert.equal(await limited.decide(pending),'saved');
    const clock=Date.now;
    try {
        Date.now=()=>clock()+61000;
        assert.equal(await limited.current('browser'),null);
        assert.equal(await limited.history(),null);
        assert.equal(await limited.decide(publish(pending)),'denied');
        assert.equal(await limited.decide({op:id(),version:pending.version+1,action:'rollback',revision:3}),'denied');
        assert.equal(await limited.prune(),true);
    } finally {Date.now=clock;}
    assert.equal(await limited.current('browser'),null);
    assert.equal(await limited.history(),null);
    console.log('Concurrent approvals, revision bounds, withdrawal, expiry and pruning passed.');

    const receipt={basis:second.ref.basis,version:(await second.book.inspect()).draftVersion,op:id()};
    const intruder=await host.open(async()=>member('different','write'));
    assert.equal(await intruder.proposals(second.source.plan).discard(receipt),'conflict');
    assert.equal(await second.book.discard({...receipt,version:receipt.version+1}),'conflict');
    const replay={op:id(),version:(await editor.history()).version,action:'rollback',revision:2};
    assert.equal(await editor.decide(replay),'saved');
    assert((await reader.current('browser')).advice.kind==='skill');
    assert.equal(await second.book.discard(receipt),'erased');
    assert.equal(await second.book.inspect(),null);
    assert.equal(await reader.current('browser'),null);
    assert.equal(await editor.decide({...replay,op:id(),version:replay.version+1}),'denied');
    const [erased]=await db.db.query('SELECT encrypted_payload FROM offline_changes WHERE op=?',[second.ref.draft]);
    assert.equal(erased.encrypted_payload,null);
    console.log('Owner erasure, encrypted payload cleanup and rollback invalidation passed.');
    const {publicWording}=await import('../dist/api/knowledge-redaction.js');
    const text={appliesWhen:'Order',exceptions:['See https://example.org'],advice:{
        kind:'skill',stance:'require',steps:['Ask A[B].*','Call +1 222 333 4444']}};
    const allowed={appliesWhen:'Order',exceptions:['See [private]'],advice:{
        kind:'skill',stance:'require',steps:['Ask [private]','Call [private]']}};
    assert.deepEqual(publicWording(text,['a[b].*'],[allowed]),allowed);
    assert.equal(publicWording(text,['a[b].*'],[{...allowed,exceptions:[]}]),null);
    assert.equal(publicWording({...text,raw:'payload'},[],[allowed]),null);
    assert.equal(publicWording({...text,appliesWhen:'<b>tag</b>'},[],[{...text,appliesWhen:'<b>tag</b>'}]),null);
    assert.equal(publicWording({...text,appliesWhen:'a\u202eb'},[],[{...text,appliesWhen:'a\u202eb'}]),null);
    assert.equal(publicWording(text,[],[text]),null);
    assert.equal(publicWording({...text,advice:{...text.advice,steps:['Mira']}},['Mira'],
        [{...allowed,advice:{...allowed.advice,steps:['[private]']}}]),null);
    const unapproved=await submit('caps','step-a','Check costs');
    const restricted=await host.knowledge(policy('caps',admin));
    const another=id();
    const extra=await unapproved.book.submit({op:another,basis:unapproved.ref.basis,origin:'manual',
        advice:{kind:'knowledge',stance:'require',guidance:'Private alternative'}});
    assert.equal(extra,'saved');
    assert.equal(await restricted.preview({...unapproved.ref,draft:another}),null,'Source grant covers one nominated draft');
    const denied=await restricted.preview(unapproved.ref);
    assert(denied);
    assert(!JSON.stringify(denied).includes(another),'Private sibling draft ID');
    unapproved.source.cleared=[];
    const unreadable=await restricted.preview(unapproved.ref);
    assert.equal(unreadable.candidate,null);
    assert.equal(await restricted.decide(approval(unapproved.ref,unreadable)),'denied');
    assert.equal(await restricted.decide(approval(unapproved.ref,unreadable,'reject')),'saved');
    const change=await submit('channels','channels','Check quota');
    const channels=await host.knowledge(policy('channels',admin));
    const decision2=approval(change.ref,await channels.preview(change.ref));
    assert.equal(await channels.decide(decision2),'saved');
    assert.equal(await channels.decide(publish(decision2)),'saved');
    assert.equal(await channels.current('remote'),null);
    assert.equal(await channels.current(),null);
    assert(await channels.current('docker'));
    const partial=structuredClone(consumer);
    partial.agentGrant.destinations=['docker'];
    const destination=await other.knowledge(policy('channels',partial));
    assert.equal(await destination.current('browser'),null);
    assert(await destination.current('docker'));
    console.log('Literal aliases, redaction, nominated draft and per-destination checks passed.');
    change.source.privateTerms=['Mira','quota'];
    change.source.cleared=[{...change.clear,advice:{...change.clear.advice,guidance:'Check [private] for [private]'}}];
    assert.equal(await channels.current('browser'),null,'Different valid wording still requires new approval');

    // A case with competing verified outcomes. Never attach an exact rule
    // to the other event, even if both actions point in the same direction.
    for (const stance of ['require','avoid']){
        const name='compete-'+stance, tasks=[name+'-a',name+'-b'];
        for(const [i,task] of tasks.entries()){
            assert.equal(await writer.episodes.capture(task,make(1,'application','outcome','choice-'+i,1)),'accepted');
            assert.equal(await writer.episodes.capture(task,make(2,'finish',null,'Finished',2)),'accepted');
        }
        const guidance={kind:'knowledge',stance:'require',guidance:'Include rent'};
        const alternative={kind:'knowledge',stance,guidance:'Compare deposits'};
        const plan={tasks,topic:name,appliesWhen:'Housing',exceptions:[],requires:[],outcomeField:'outcome',
            outcomes:[{code:'choice-0',advice:guidance},{code:'choice-1',advice:alternative}]};
        const book=writer.proposals(plan);
        const {basis}=await book.inspect();
        const selected={source:name,basis,draft:id(),suggestion:0};
        assert.equal(await book.submit({op:selected.draft,basis,origin:'rule',advice:guidance}),'saved');
        const source={...first.source,plan,nominated:selected,privateTerms:[],
            cleared:[guidance,alternative].map(advice=>({advice,appliesWhen:'Housing',exceptions:[]}))};
        const view=await host.knowledge(policy(name,admin,{origin:async()=>source}));
        const sheet=await view.preview(selected);
        assert.equal(sheet.conflicts,stance==='avoid');
        assert.deepEqual(sheet.draft.matchingTasks,[tasks[0]]);
        assert.equal(await view.decide(approval(selected,sheet)),stance==='avoid'?'denied':'saved');
        source.nominated={...selected,suggestion:1};
        assert.equal(await view.preview(source.nominated),null,'Matched rule cannot switch supporting episode');
    }
    console.log('Changed wording, competing evidence and opposing verified outcomes passed.');
} finally {await db.dispose();}
