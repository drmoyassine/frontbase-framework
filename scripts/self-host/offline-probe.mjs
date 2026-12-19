// Runs inside the throwaway CMS container. No credentials leave this process.
import assert from 'node:assert/strict';
assert.equal(process.env.FRONTBASE_OFFLINE_MODELS_DIR,'/opt/frontbase-models');
const host='http://127.0.0.1:8787', api=host+'/api/edge-workspace-models';
const weight=api+'/weights/lfm25-230m-q4km-v1.gguf';
const anonymous=await fetch(weight,{method:'HEAD'});
assert.equal(anonymous.status,401);
const login=await fetch(host+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json',origin:host},
    body:JSON.stringify({email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD})});
assert.equal(login.status,200);
const headers={cookie:login.headers.get('set-cookie').split(';')[0],origin:host};
const range=await fetch(weight,{headers:{...headers,range:'bytes=0-3'}});
assert.equal(range.status,206);
assert.equal(await range.text(),'GGUF');
const catalog=await (await fetch(api,{headers})).json();
const source=catalog.sources.find(s=>s.hosted && s.model==='qwen3.5-0.8b');
console.log('available models',catalog.sources.map(s=>[s.id,s.hosted,s.model]));
assert(source);
// Use the published task profile and deterministic sampling, just as in the
// direct model test. Neither the target nor the retired value is in the profile.
const publish=await fetch(api+'/profile',{method:'PUT',headers:{...headers,'content-type':'application/json'},
    body:JSON.stringify({name:'Record reader',tools:[],skills:[],
        systemPrompt:'Extract the number labeled Current number from the supplied record. Ignore the Retired number regardless of its position. Return only the digits of the current value. If that field is missing, ask for it.',
        generation:{temperature:0,topP:null,maxOutputTokens:32}})});
assert.equal(publish.status,204);
for(const fresh of [false,true]){
    let correct=0;
    for(let i=0;i<20;i++){
        // The second bank reverses the numeric relationship and field order.
        const value=String(fresh ? 8546-73*i : i===0?4625:3007+i*61);
        const old=String(fresh ? 2263+107*i : i===0?9217:8003+i*43);
        const pair=['Retired number '+old+'.','Current number '+value+'.'];
        if((i+Number(fresh))%2)pair.reverse();
        const content='Copy only the current number from this record. '+pair.join(' ');
        const r=await fetch(api+'/chat',{method:'POST',headers:{...headers,'content-type':'application/json'},
            body:JSON.stringify({source:source.id,model:source.model,harness:true,messages:[{role:'user',content}]})});
        assert.equal(r.status,200);
        const result=await r.text();
        const events=result.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(s=>s.slice(5).trim()).filter(s=>s.startsWith('{')).map(s=>JSON.parse(s));
        assert(!events.some(e=>e.type==='error'||e.type==='abort'));
        const text=events.filter(e=>e.type==='text-delta').map(e=>e.delta);
        assert(text.length>1);
        const answer=text.join('').trim();
        console.log('Stream chunks',text.length,'answer',answer.slice(0,100));
        assert(events.some(e=>e.type==='finish'));
        assert(!answer.includes(old),'Selected the retired source for row '+i);
        if(answer===value)correct++;
        assert(i+1-correct<=1,'Cannot meet 95%');
    }
    console.log('PASS no-egress CMS auth, model range and Docker Hosted from Workspace Agent',fresh?'fresh':'regression',correct+'/20');
}
