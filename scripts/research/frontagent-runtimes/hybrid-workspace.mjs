import assert from 'node:assert/strict';
export async function prepare(client,origin,cookie){
    const response=await client.post(origin+'/api/edge-providers/',{headers:{origin,cookie},data:{
        name:'Test destination',provider:'openai_compatible',
        config:{base_url:'https://inference.example.org/v1',api_key:'test-only'}}});
    assert(response.ok(),String(response.status()));
    const {id}=await response.json();
    assert(id);
    const pair={source:'account:'+id,model:'test-primary'};
    return {pair,settings:{tools:[],context:{saveChats:true},generation:{maxOutputTokens:32,temperature:0,topP:null},
        loop:{mode:'direct',browserThreads:6,handoff:'ask',fallbackModels:[pair],
            recoveryModels:[{source:'account:gone',model:'missing'},{source:pair.source,model:'test-next'}]}}};
}

export async function exercise({page,context,origin,visit,turn,btn,pair}){
    const records=[];
    page.on('request',request=>{
        if(request.url()!==origin+'/api/edge-workspace-models/chat')return;
        const body=request.postDataJSON();
        if(body.hybrid!=='status')records.push(body);
    });
    await visit('/pages');
    await page.evaluate(()=>{
        new MutationObserver(list=>{
            for(const item of list)for(const node of [...item.addedNodes,item.target]){
                const m=node.textContent?.match(/Reading prompt on CPU · (\d+) threads?/);
                if(m)window.modelThreads=Number(m[1]);
            }
        }).observe(document.body,{subtree:true,characterData:true,childList:true});
    });
    const show=async()=>{if(!await btn('Send message').isVisible())await btn('Toggle Agent Chat').click();};
    await show();
    const summary=page.getByText('Ask a hosted model',{exact:true});
    const start=async text=>{
        const input=page.getByLabel('Message to send',{exact:true});
        if(!await input.isVisible())await summary.click();
        await page.getByLabel('Hosted destination',{exact:true}).selectOption(pair.source);
        const model=page.getByLabel('Hosted model',{exact:true});
        await model.selectOption(pair.model,{timeout:7000});
        await input.fill(text);
        await btn('Run in background').click({timeout:6000});
    };
    const visible=async text=>page.getByText(text,{exact:true}).waitFor({timeout:10000});
    const markers=['Blue','Amber','Red','Silver','Gold','White','Black','Green','Pink','Brown',
        'Orange','Purple','Yellow','Gray','Violet','Lime','Coral','Indigo','Azure','Rose'];
    let exact=0;
    const count=process.argv.includes('--quick')?2:markers.length;
    for(let i=0;i<count;i++){
        await page.evaluate(()=>{delete window.modelThreads});
        const answer=await turn('PRIVATE. Repeat only this word: '+markers[i],/\S/);
        assert.equal(await page.evaluate(()=>window.modelThreads),6);
        assert.match(await page.locator('body').innerText(),/\/4096 tokens/);
        if(answer.trim().toLowerCase()===markers[i].toLowerCase())exact++;
        assert.equal(records.length,0);
        await summary.waitFor();
        if(i===0){
            await context.setOffline(true);
            await summary.waitFor({state:'hidden',timeout:4000});
            assert.equal(records.length,0);
            await context.setOffline(false);
            await summary.waitFor({timeout:6000});
        }
        const text='approved-'+i;
        await start(text);
        await visible('test-primary received '+text);
        assert.equal(records.length,1);
        const sent=records.shift();
        assert.deepEqual(sent.targets,[pair]);
        assert.equal(sent.text,text);
        assert(!JSON.stringify(sent).includes('PRIVATE'));
        await btn('Clear result').click();
        await btn('Clear result').waitFor({state:'detached'});
        assert.equal(records.shift().hybrid,'clear');
        console.log('PASS scoped browser review',i+1);
    }
    await start('approved-stop');
    await btn('Cancel background run').click({timeout:4500});
    await visible('Background reply · cancelled');
    await btn('Clear result').click();
    await btn('Clear result').waitFor({state:'detached'});
    await start('approved-restart');
    await btn('Cancel background run').waitFor();
    await page.reload({waitUntil:'domcontentloaded'});
    await btn('Toggle Agent Chat').waitFor();
    await show();
    await visible('test-primary received approved-restart');
    assert.equal(records.filter(x=>x.text==='approved-restart').length,1);
    // Exercise the actual local failure path. A large user turn cannot be
    // silently handed off to a larger model, even after granting a prior send.
    await btn('Clear result').click();
    await btn('Clear result').waitFor({state:'detached'});
    if(await btn('New chat').isVisible())await btn('New chat').click();
    const previous=records.length;
    await page.locator('input[placeholder^="Ask "]').first().fill('PRIVATE '+'abcd '.repeat(4200));
    await page.locator('button[aria-label="Send message"]:enabled').click();
    const review=page.getByText('Review fallback models',{exact:true});
    await review.waitFor({timeout:17000});
    assert.match(await page.locator('.justify-start .whitespace-pre-wrap').last().innerText(),/context|fit|token|long|large|limit|shorter/i);
    await review.click();
    await page.getByLabel('Fallback message').fill('approved-999');
    assert.equal(records.length,previous);
    await btn('Send to approved models').click();
    await visible('test-next received approved-999');
    assert.equal(records.length,previous+1);
    const recovery=records.at(-1);
    assert.equal(recovery.mode,'recovery');
    assert.deepEqual(recovery.targets,[{source:'account:gone',model:'missing'},{source:pair.source,model:'test-next'}]);
    assert.equal(recovery.text,'approved-999');
    assert(!JSON.stringify(recovery).includes('PRIVATE'));
    console.log('PASS local context failure, no automatic send, edited recovery on second approved model');
    console.log('PASS offline, cancel and reload. Browser 4096 x 6. Transfers',count,'wrong source 0. Exact local echoes',exact);
}
