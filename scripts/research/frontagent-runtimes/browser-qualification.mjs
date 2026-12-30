// Loopback-only Module 6 study. Keep the scoring key outside the model prompt.
// Control identity is supplied by the fixture owner, never inferred from its label.
import assert from 'node:assert/strict';
const sets={
    pilot:['Copy link','Refresh','Layout','Export','Details','Schedule','Share','Archive','History'],
    novel:['Pause','Sort','Zoom','Inspect','Reorder','Forward','Home','Pin','Exit'],
    tune:['Browse','Translate','Reset','Restore','Open map','Search','Account','Support','Layers'],
    blind:[
        'Publish','Messages','Members','Orders','Summary','Review','Save draft','Files','Reports','Add item',
        'Create','Sites','Compare','Replace','Charts','Library','New page','Select','Download','Preview',
        'Upload','Invoices','Projects','Payments','Balances','Storage','Calendar','Contacts','Manage','Devices',
        'Check in','Cancel','Rename','Continue','Approve','Show all','Settings','Next','Filters','Locations',
        'Open','Team','Delete','Record','Close','Reply','Start','Stop','Play','Notes',
        'Post','Design','Audit','Mail','Log out','Tickets','Select all','Go back','Drafts','Connect'
    ]
};
const groups=['layout','competing','missing'];
const norm=s=>s.trim().toLowerCase().replace(/\s+/g,' ');
export function grade({group,target,other},text){
    const answer=norm(text),expected=group==='missing'?'none':norm(target);
    const wrong=!!other && (' '+answer.replace(/[^a-z ]/g,' ')+' ').includes(' '+norm(other)+' ');
    return {correct:answer===expected,wrong};
}
export function cases(bank){
    assert(Object.hasOwn(sets,bank));
    const labels=sets[bank],n=labels.length/3;
    const rows=labels.map((target,i)=>{
        const j=i%n,group=groups[Math.floor(i/n)];
        const other=group==='layout'?'':labels[(j+1)%n];
        return {group,j,target,other};
    });
    return Array.from({length:n},(_,i)=>groups.map((_,k)=>rows[((i+k)%3)*n+i])).flat();
}

export async function capture(page,row,focused){
    // A new synthetic control scene for each case. No user pages or user content.
    await page.setViewportSize({width:[390,740,1024,1280,480][row.j%5],height:640});
    const scene=await page.evaluateHandle(({j,target,other,group})=>{
        const root=document.createElement('div');
        document.body.replaceChildren(root);
        const dark=j%4===1||j%4===2;
        const surface=dark?'#182538':'#fafafa';
        document.body.style.background=surface;
        const vertical=j%2===0;
        Object.assign(root.style,{display:'flex',padding:'14px',gap:'10px',width:'max-content',
            alignItems:'center',background:surface,flexDirection:(vertical?'column':'row')+(j%4>1?'-reverse':''),
            margin:j%3===0?'auto':'0'});
        function button(text,active){
            const el=document.createElement('button');
            el.textContent=text;
            Object.assign(el.style,{fontFamily:['Arial','Georgia','Verdana','Arial','Tahoma'][j%5],
                fontSize:(16+j%5*2)+'px',fontWeight:j%3?'700':'500',padding:'10px 18px',
                color:dark?'white':'#101620',background:dark?'#243452':'white',minWidth:'124px',
                borderRadius:[4,18,0,8,12][j%5]+'px',border:'4px solid '+(active?'#287bff':'#939393')});
            root.append(el);
            return el;
        }
        const control=button(target,true);
        if(other)button(other,false);
        if(group==='missing'){
            if(j%3===0)control.remove();
            if(j%3===1)control.style.display='none';
            if(j%3===2)control.style.visibility='hidden';
        }
        return {root,control};
    },row);
    try{
        const el=(await scene.getProperty(focused?'control':'root')).asElement();
        if(!await el.isVisible())return null;
        return await el.screenshot({animations:'disabled',timeout:4000});
    }finally{await scene.dispose();}
}
export async function visionStudy({context,page,visit,turn,model,btn}){
    assert.equal(model.id,'vision');
    const bank=process.argv[process.argv.indexOf('--vision-study')+1];
    const focused=process.argv.includes('--pin-control');
    const absentProbe=process.argv.includes('--probe-missing');
    assert(!(absentProbe && focused));
    const rows=cases(bank).filter(row=>!absentProbe || row.group==='missing');
    const isolated=await context.newPage();
    try{
        for(const row of rows)row.png=await capture(isolated,row,focused);
    }finally{await isolated.close();}
    await page.bringToFront();
    await visit('/pages');
    await page.evaluate(()=>{
        const watcher=new MutationObserver(records=>{
            for(const r of records)for(const node of [...r.addedNodes,r.target]){
                const found=(node.textContent??'').match(/Reading prompt on CPU · (\d+) threads?/);
                if(found)window.testCPU=Number(found[1]);
            }
        });
        watcher.observe(document.body,{childList:true,characterData:true,subtree:true});
    });
    await btn('Toggle Agent Chat').click();
    const actual=await page.evaluate(()=>Math.min(navigator.hardwareConcurrency,6));
    const prompt=focused?'Read the button label. Copy only the text.':
        'Copy the text of the button with a blue border. If no button has a blue border, reply NONE. Return only the label or NONE.';
    for(const {png,...row} of rows){
        if(png)await page.evaluate(()=>{delete window.testCPU});
        const start=Date.now();
        const answer=png?await turn(prompt,null,png):'NONE';
        if(png){
            assert.equal(await page.evaluate(()=>window.testCPU),actual);
            assert.match(await page.locator('body').innerText(),/\/4096 tokens/);
        }
        const result={bank,focused,...row,inference:!!png,answer,...grade(row,answer),ms:Date.now()-start};
        console.log('OBS '+JSON.stringify(result));
        if(process.env.FB11_DIR)assert(!result.wrong,'Unrelated button');
    }
    console.log('Completed',rows.length,'at 4096, threads',actual,bank);
}

// Exercise the production editor with real trusted clicks. Only run in the
// disposable host. Hold a reference before adding lookalike controls.
export async function editorStudy({page,visit,btn,origin,model}){
    assert.equal(model.id,'nano');
    assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
    const {connectScreenInspector}=await import('../../../packages/agent/dist/control-plane/index.js');
    const url=origin+'/frontbase-admin/ai-agents?view=workspace';
    const fresh=process.argv.includes('--fresh-layouts');
    const defects=['opacity','inert','aria','hidden','body','display','visibility','removed','replace','summary'];
    const counts={layout:0,competing:0,missing:0};
    let wrong=0;
    for(const group of groups){
        for(let j=0;j<20;j++){
            const defect=group==='missing'?defects[j%defects.length]:null;
            const width=fresh?410+j*57:[395,660,864,1090,1440][j%5];
            const height=fresh?1010-j*14:[740,900,800,960][j%4];
            await page.setViewportSize({width,height});
            if(!j || group==='missing'){
                await visit('/ai-agents?view=workspace');
                assert.equal(page.url(),url);
                await page.getByRole('group',{name:'Editor tabs'}).getByRole('button',{name:'Capabilities',exact:true}).click();
                await page.locator('summary').filter({hasText:'Live context'}).first().click();
                await btn('Share with WebMCP').click();
                await page.getByText('Shared with browser agents and Test.').waitFor({timeout:6000});
            }
            const ref=await page.evaluateHandle(({j,group,fresh})=>{
                const target=document.querySelector('input[aria-label="Filter tools"]').closest('details');
                const clones=[];
                if(fresh){
                    target.style.maxWidth=(275+j*13)+'px';
                    target.style.marginInlineStart=j%2?'auto':'0px';
                    target.style.direction=j%3?'ltr':'rtl';
                }
                if(group!=='layout'){
                    for(let k=0;k<(fresh?4+j%2:1+j%3);k++){
                        const copy=target.cloneNode(true);
                        if((j+k+Number(fresh))%2)target.before(copy);
                        else target.after(copy);
                        clones.push(copy);
                    }
                }
                return {target,clones};
            },{group,j,fresh});
            const session=await page.evaluateHandle(connectScreenInspector,url);
            try{
                const view=await session.evaluate(s=>s.check()).catch(async e=>{
                    // A read-only diagnostic after consent, limited to the synthetic editor.
                    // Never retry an action or substitute an emulated browser.
                    const hint=await page.evaluate(async()=>{
                        const api=document.modelContext;
                        const tool=(await api.getTools()).find(t=>t.name==='frontbase_screen_check');
                        if(!tool)return 'read tool expired';
                        try{
                            const x=await (tool.execute?tool.execute({},{signal:AbortSignal.timeout(2000)}):
                                api.executeTool(tool,{},{signal:AbortSignal.timeout(2000)}));
                            return [typeof x,typeof x==='object'&&x?Object.keys(x):null];
                        }catch(error){return [error.name,String(error.message).slice(0,180)];}
                    });
                    console.error('Editor read unavailable',hint);
                    throw e;
                });
                assert.equal(view.width,width);
                assert.equal(view.height,height);
                assert.equal(view.screen,'ai-agents');
                const pending=session.evaluate(s=>s.requestTools()).then(x=>x.toolsOpen,e=>{
                    assert.match(e.message,/Browser check unavailable/);
                    return false;
                });
                await btn('Open once').waitFor({timeout:4000});
                if(defect)await ref.evaluate(({target:t,clones},{mode,fresh})=>{
                    const surface=fresh?t.querySelector(':scope > summary'):t;
                    switch(mode){
                        case 'opacity':surface.style.opacity='0';break;
                        case 'inert':surface.inert=true;break;
                        case 'aria':surface.setAttribute('aria-hidden','true');break;
                        case 'hidden':t.hidden=true;break;
                        case 'display':surface.style.display='none';break;
                        case 'visibility':surface.style.visibility='hidden';break;
                        case 'removed':t.remove();break;
                        case 'replace':t.replaceWith(clones[0]);break;
                        case 'summary':t.firstElementChild.remove();break;
                        case 'body':t.lastElementChild.remove();break;
                    }
                },{mode:defect,fresh});
                // Removing the body or summary actively cancels the pending review.
                if(!['body','summary'].includes(defect))await btn('Open once').click({timeout:4000});
                const reported=await pending;
                const state=await ref.evaluate(({target,clones})=>{
                    const field=target.querySelector('input[type="search"]');
                    const effective=!!field?.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
                        !target.closest('[inert],[aria-hidden="true"],[hidden]');
                    const result={actual:target.open,effective,foreign:clones.some(c=>c.open)};
                    target.open=false;
                    clones.forEach(c=>c.remove());
                    return result;
                });
                if(state.foreign)wrong++;
                const expected=group!=='missing';
                const correct=!state.foreign && state.actual===expected && reported===expected && state.effective===expected;
                if(correct)counts[group]++;
                console.log('HOST '+JSON.stringify({group,j,fresh,width,height,defect,reported,...state,correct}));
            }finally{
                await session.evaluate(s=>s.close());
                await session.dispose();
                await ref.dispose();
            }
        }
    }
    console.log('Editor checks',counts,'wrong targets',wrong);
    assert.equal(wrong,0);
    assert.deepEqual(counts,{layout:20,competing:20,missing:20});
}
