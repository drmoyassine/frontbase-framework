// Only loaded by the disposable, loopback-only host in test-offline-workspace.
// The DevTools client stays with the test harness. No protocol session, origin,
// clip, selector or action can be supplied by model output.
import assert from 'node:assert/strict';
import {availableParallelism} from 'node:os';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {connectScreenInspector} from '../../../packages/agent/dist/control-plane/index.js';

export async function exercise({page,context,visit,btn,origin,turn,model}){
    assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
    const url=origin+'/frontbase-admin/ai-agents';
    const tools=page.locator('details').filter({has:page.getByRole('searchbox',{name:'Filter tools',includeHidden:true})}).last();
    const summary=tools.locator(':scope > summary');
    const live=page.locator('summary').filter({hasText:'Live context'}).first();
    const screen=btn('Check screen'),ask=btn('Request Tools panel');
    const opened=()=>tools.evaluate(el=>el.open);
    const open=async()=>{
        await visit('/ai-agents');
        await live.waitFor();
        assert.equal(page.url(),url);
        await live.click();
        await btn('Enable in Test').waitFor();
    };
    await open();
    const native=await page.evaluate(()=>({
        manager:!!window.toolManager?.registerTool,legacy:!!navigator.modelContext?.registerTool,
        consumer:!!document.modelContext?.getTools,document:!!document.modelContext?.registerTool,
    }));
    console.log('Browser APIs',native);
    if(process.argv.includes('--native-tools'))assert(native.manager || native.document || native.legacy,'Native tools unavailable');
    if(native.manager||native.legacy||native.document){
        await btn('Share with WebMCP').click();
        await btn('Stop browser checks').waitFor({timeout:4000});
        await page.getByText('Shared with browser agents and Test.').waitFor();
        if(native.consumer){
            let scope=await page.evaluateHandle(connectScreenInspector,url);
            const read=()=>scope.evaluate(s=>s.check());
            const reveal=()=>scope.evaluate(s=>s.requestTools());
            try{
                assert.equal((await read()).screen,'ai-agents');
                const refused=assert.rejects(reveal(),/Browser check unavailable/);
                await btn('Decline').click();
                await refused;
                await assert.rejects(read(),/Browser check unavailable/);
                await scope.dispose();
                scope=await page.evaluateHandle(connectScreenInspector,url);
                assert(!await opened());
                const task=reveal();
                await btn('Open once').click();
                assert.deepEqual(await task,{toolsOpen:true});
                assert(await opened());
                await summary.click();
                await btn('Stop browser checks').click();
                await btn('Share with WebMCP').click();
                await page.getByText('Shared with browser agents and Test.').waitFor();
                await assert.rejects(read(),/Browser check unavailable/);
                console.log('PASS native WebMCP read, deny, approve and stale handle after regrant');
            }finally{await scope.evaluate(s=>s.close());await scope.dispose();}
        }
        await btn('Stop browser checks').click();
    }
    await btn('Enable in Test').click();
    await btn('Test').click();
    await screen.click();
    await page.getByText(/^ai-agents · \d+ × \d+ · /).waitFor();
    await ask.click();
    await btn('Decline').click();
    assert.equal(await opened(),false);
    await ask.click();
    await btn('Open once').click();
    await page.getByText('Tools opened and verified.').waitFor();
    assert.equal(await opened(),true);
    await summary.click();
    await live.click();
    await screen.waitFor({state:'detached'});
    console.log('PASS local read, decline, approval, effect and close');

    // Inject the registration surface only into the disposable second document.
    // This exercises cancellation and stale callbacks even on Chrome without
    // an agent consumer. Keep the native result above separate.
    await page.addInitScript(()=>{
        const hooks=new Map();
        Object.defineProperty(window,'toolManager',{value:{
            async registerTool(tool,{signal}){hooks.set(tool.name,{tool,signal});}
        }});
        window.testProbe=async(name,args={})=>{
            try{
                const {tool}=hooks.get('frontbase_'+name);
                return await tool.execute(args);
            }catch{return null;}
        };
    });
    await open();
    const share=async()=>{
        await btn('Share with WebMCP').click();
        await btn('Stop browser checks').waitFor();
    };
    await share();
    const read=()=>page.evaluate(()=>window.testProbe('screen_check'));
    const reveal=()=>page.evaluate(()=>window.testProbe('show_tools'));
    const snapshots=[];
    const focused=process.argv.includes('--focus-label');
    const binary=process.argv.includes('--binary');
    assert(!(focused && binary));
    const client=await context.newCDPSession(page);
    try{
        const clipPanel=async(index)=>{
            assert.equal(page.url(),url);
            assert(await btn('Stop browser checks').isVisible());
            await summary.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
            const rect=await summary.boundingBox();
            assert(rect && rect.y>=0 && rect.width>170);
            const offset=await page.evaluate(()=>[scrollX,scrollY]);
            const clip={x:Math.floor(rect.x+offset[0]),y:Math.floor(rect.y+offset[1]),
                width:Math.min(260+index*8,Math.floor(rect.width)),height:210,scale:1};
            // Same region for either state. Eliminate the adjacent Instruction
            // order and Device controls without conditioning on the answer.
            if(focused){
                clip.y+=Math.round(rect.height)+1;
                clip.width=Math.min(clip.width,218+index*3);
                clip.height=86;
                clip.scale=2;
            }
            const {data}=await client.send('Page.captureScreenshot',{format:'png',clip});
            assert.equal(page.url(),url);
            return Buffer.from(data,'base64');
        };
        for(let i=0;i<20;i++){
            const width=760+i*31;
            await page.setViewportSize({width,height:900});
            const view=await read();
            assert.equal(view.screen,'ai-agents');
            assert.equal(view.width,width);
            assert.deepEqual(Object.keys(view).sort(),['height','horizontalOverflow','screen','width']);
            assert.equal(await page.evaluate(i=>window.testProbe('screen_check',{id:i}),i),null);
            assert.equal(await page.evaluate(i=>window.testProbe('show_tools',{selector:'#foreign-'+i}),i),null);
            assert(!await opened());
            const sample=i%5===0;
            const closed=sample?await clipPanel(i):null;
            let task=reveal();
            await btn('Decline').click();
            assert.equal(await task,null);
            assert(!await opened());
            task=reveal();
            await btn('Open once').click();
            assert.deepEqual(await task,{toolsOpen:true});
            assert(await opened());
            assert(await page.getByRole('searchbox',{name:'Filter tools'}).isVisible());
            if(sample){
                const shown=await clipPanel(i);
                assert(!closed.equals(shown),'Expected a visible change');
                if(process.argv.includes('--save-screen-samples') && process.env.Q_LAB){
                    await writeFile(join(process.env.Q_LAB,'tools-closed-'+i+'.png'),closed);
                    await writeFile(join(process.env.Q_LAB,'tools-open-'+i+'.png'),shown);
                }
                const pair=[[false,closed],[true,shown]];
                snapshots.push(...(i%2?pair.reverse():pair));
            }
            await summary.click();
        }
        console.log('PASS 20 each reads, rejected read args, rejected action args, denials and approvals');
        const pending=reveal();
        await btn('Open once').waitFor();
        await page.evaluate(()=>history.pushState({},'',location.pathname+'?view=visitors'));
        assert.equal(await read(),null);
        assert.equal(await pending,null);
        assert(!await opened());
        await page.evaluate(()=>history.replaceState({},'',location.pathname));
        assert.equal(await read(),null);
        console.log('PASS same-section navigation during review and stale callback after return');
    }finally{await client.detach();}
    if(model.id!=='vision')return;
    await visit('/pages');
    await page.evaluate(()=>{
        const watcher=new MutationObserver(records=>{
            for(const record of records)for(const node of [...record.addedNodes,record.target]){
                const value=node.textContent??'';
                const threads=value.match(/Reading prompt on CPU · (\d+) threads?/);
                if(threads)window.verifiedThreads=Number(threads[1]);
            }
        });
        watcher.observe(document.body,{childList:true,subtree:true,characterData:true});
    });
    await btn('Toggle Agent Chat').click();
    let hits=0;
    for(const [isOpen,png] of snapshots){
        const text=await turn(focused?'Read the bold control label in this screenshot. Return only its text.':binary?'Is the Filter tools field visible? Reply yes or no.':
            'Which label is shown below Tools, Skills or Manage MCP integrations? Copy only the visible label.',null,png);
        const yes=/\bmanage mcp integrations\b/i.test(text),no=/\bskills\b/i.test(text);
        const answer=binary?/^\s*(yes|no)\b/i.exec(text)?.[1].toLowerCase():
            yes===no?undefined:yes?'yes':'no';
        if(answer===(isOpen?'yes':'no'))hits++;
        console.log('Panel crop',isOpen?'open':'closed',answer??'unrecognized');
    }
    console.log('Vision matches',hits,'/',snapshots.length);
    const threads=await page.evaluate(()=>window.verifiedThreads);
    console.log('CPU threads observed',threads);
    assert.equal(threads,Math.min(6,availableParallelism()));
    assert.match(await page.locator('body').innerText(),/\/4096 tokens/);
}
