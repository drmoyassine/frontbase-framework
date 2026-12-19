import assert from 'node:assert/strict';
import {compileInterpolation,renderCompiledInterpolation} from '../dist/liquid-core/sync.js';
import {escapeHtml} from '../dist/ssr/components/lib/utils.js';
import {compilePublishedRenderPlan, renderPage} from '../dist/index.js';
import {linkRowInstructions} from '../dist/ssr/row-instructions.js';

const rows = Array.from({length:12}, (_, i) => ({
    id:i+1, title:'A & B '+i, path:'/item-'+i+'/', amount:12345+i, show:i%2===0,
}));
const binding = {
    componentId:'list', dataSourceId:'frontbase:publication', tableName:'courses',
    source:{kind:'publication',hash:'a'.repeat(64)}, pagination:{enabled:true,pageSize:12,page:0},
    sorting:{enabled:true,column:'title',direction:'asc'}, filtering:{searchEnabled:true,filters:{}}, columnOverrides:{},
};
const template = [{id:'card',type:'Container',props:{},children:[
    {id:'title',type:'Link',props:{href:'{{ record.path }}',text:'{{ record.title }}'}},
    {id:'group',type:'Container',props:{},visibilityCondition:'record.show == true',children:[
        {id:'amount',type:'Text',props:{text:'{{ record.amount | number }}'}},
    ]},
    {id:'label',type:'Text',props:{text:'Tuition'},styles:{fontWeight:600}},
]}];
const layout = (children=template) => ({root:{},content:[{id:'list',type:'Repeater',props:{binding},children}]});
const plan = JSON.parse(JSON.stringify(compilePublishedRenderPlan(layout())));
const code = plan.lists[0][1].row;
assert.deepEqual(code,[[5,false],[2,true],[4,false],[4,true],[5,false]]);
assert.equal(linkRowInstructions(code,template).length,5);
const legacy = structuredClone(plan);
delete legacy.lists[0][1].row;
async function parity(children=template,data=rows,instructions=plan,observe=undefined) {
    const live = layout(children);
    live.content[0].props.initialRows = data;
    const before = JSON.stringify(live);
    const context = {app:{},system:{env:'edge'},page:{},user:null};
    const render = (p,watch) => renderPage(live,context,watch,undefined,undefined,undefined,p);
    const result = await render(instructions,observe);
    assert.equal(result,await render(legacy));
    assert.equal(JSON.stringify(live),before);
    return result;
}
const html = await parity();
assert.equal((html.match(/data-fb-template-instance="list--row-\d+-1"/g)??[]).length,11);
assert.match(html,/list--row-11-5/);
assert.doesNotMatch(html,/data-fb-template-instance="list--row-11-4"/);
assert.match(html,/data-fb-template-instance="list--row-10-4"/);
await parity(template,[]);
await parity(template,rows.slice(0,1));
const ar = structuredClone(template);
ar[0].children[2].props.text='الرسوم';
const localized = await parity(ar,rows.map(r=>({...r,title:'عنوان '+r.id})));
assert.ok(localized.includes('الرسوم') && localized.includes('عنوان 12'));
assert.ok(!(await parity()).includes('الرسوم'));
const observed = [];
await parity(template,rows,plan,component=>observed.push(component.id));
assert.ok(observed.includes('list--row-11-5'));
for (const change of [
    n=>{n.props.text='{{ record.title }}';},
    n=>{n.props.actionBindings=[{targetId:'group'}];},
    n=>{n.props.href='#card';},
    n=>{n.visibilityCondition='url.mode == "full"';},
    n=>{n.stylesData={values:{color:'red'}};},
    n=>{n.versions=[{id:'other',name:'Other',overrides:{props:{text:'B'}}}];},
]) {
    const copy=structuredClone(template);
    change(copy[0].children[2]);
    assert.equal(linkRowInstructions(code,copy),undefined);
    if (!copy[0].children[2].versions) await parity(copy);
}
const bad=structuredClone(plan);
bad.lists[0][1].row[1][0]=1;
assert.equal(linkRowInstructions(bad.lists[0][1].row,template),undefined);
await parity(template,rows,bad);
const refs=structuredClone(template);
refs[0].children[0].props.href='#label';
assert.equal(compilePublishedRenderPlan(layout(refs)).lists[0][1].row,undefined);
const wide = Array.from({length:512},(_,i)=>({id:'wide-'+i,type:'Text',props:{text:'static'}}));
assert.equal(compilePublishedRenderPlan(layout(wide)).lists[0][1].row.length,512);
assert.equal(compilePublishedRenderPlan(layout([...wide,{id:'overflow',type:'Divider'}])).lists[0][1].row,undefined);
const duplicate = structuredClone(template);
duplicate[0].children[2].id = 'title';
assert.equal(linkRowInstructions(code,duplicate),undefined);
const shifted = structuredClone(template);
shifted[0].children[2].props.href = '/items/';
assert.equal(linkRowInstructions(code,shifted),undefined);
await parity(shifted);
const changedRows = structuredClone(rows);
changedRows[11].title = '<Updated>';
const changedHtml = await parity(template,changedRows);
assert.ok(changedHtml.includes('&lt;Updated&gt;') && !changedHtml.includes('<Updated>'));
console.log('Published Repeater instructions: 12 rows, localized values, conditions, ID offsets and fallbacks passed');

// Exercise the optimized path against the clone-only path on the same draft.
const cards = [{id:'card', type:'Container', props:{}, styles:{display:'flex'}, children:[
    {id:'heading',type:'Heading',props:{text:'{{ record.title }}'}},
    {id:'description',type:'Paragraph',props:{text:'Learn more'}},
    {id:'intakes',type:'Badge',props:{splitValues:true,text:'{{ record.intakes }}',variant:'outline'}},
    {id:'label',type:'Text',props:{text:'{{ record.title }}'},visibilityCondition:'record.show == true'},
]}];
const published = JSON.parse(JSON.stringify(compilePublishedRenderPlan(layout(cards))));
const units = published.lists[0][1];
assert.deepEqual(units.shells.map(p=>p.slice(0,2)),[['children',''],['text','title'],['text',''],['badges','intakes'],['text','title']]);
for (const p of units.shells) Object.freeze(p);
assert.ok(linkRowInstructions(units.row,cards,units.shells).every(n=>n.shell));
const courses = rows.map((r,i)=>({...r,intakes:i%2 ? 'يناير،فبراير' : '["June","<July>"]'}));
const rendered = await parity(cards,courses,published);
assert.match(rendered,/list--row-11-4--value-1/);
assert.ok(rendered.includes('&lt;July&gt;') && rendered.includes('فبراير'));
const updated = structuredClone(cards);
updated[0].children[1].props.text = 'المزيد <تفاصيل>';
courses[11].title = 'عنوان & {{ record.id }}';
const next = await parity(updated,courses,published);
assert.ok(next.includes('المزيد &lt;تفاصيل&gt;') && next.includes('عنوان &amp; {{ record.id }}'));
assert.equal(next.includes('Learn more'),false);
const stale = structuredClone(cards);
stale[0].styles.display='grid';
stale[0].children[0].props.text='{{ record.amount }}';
stale[0].children[1].props.inlineBefore='New';
const linked = linkRowInstructions(units.row,stale,units.shells);
assert.ok(linked.slice(0,3).every(n=>!n.shell));
await parity(stale,courses,published);
const forged=structuredClone(published);
forged.lists[0][1].shells[1][2]='<script>bad()</script>';
assert.ok(!(await parity(cards,courses,forged)).includes('bad()'));
const unsupported=[{id:'protected',type:'Text',props:{text:'{{ record.constructor }}'}}];
assert.equal(compilePublishedRenderPlan(layout(unsupported)).lists[0][1].shells,undefined);
const collision=[{id:'collision',type:'Text',props:{text:'Plain',className:'FBROWIDPLACEHOLDER'}}];
assert.equal(compilePublishedRenderPlan(layout(collision)).lists[0][1].shells,undefined);
console.log('Row HTML shells: live slots, badge splitting, localized edits, stale and forged plans passed');

const dynamic = compileInterpolation("{{ record.school.name }}: {{ record.title || 'missing' }} / {{ record.count }} / {{ record.open }}");
const scope = {record:{school:{name:'Nested'},'school.name':'Flat',title:'  ',count:0,open:false}};
assert.equal(renderCompiledInterpolation(dynamic,scope),'Flat: missing / 0 / false');
delete scope.record['school.name'];
scope.record.title = 'جامعة';
assert.equal(renderCompiledInterpolation(dynamic,scope),'Nested: جامعة / 0 / false');
scope['record.school.name'] = 'Outer';
assert.equal(renderCompiledInterpolation(dynamic,scope),'Outer: جامعة / 0 / false');
assert.equal(renderCompiledInterpolation(compileInterpolation('{{ record.name }}'),{record:Object.create({name:'inherited'})}),'');
assert.equal(escapeHtml('جامعة'),'جامعة');
assert.equal(escapeHtml(`<&>"'`),'&lt;&amp;&gt;&quot;&#039;');
