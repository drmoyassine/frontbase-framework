import assert from 'node:assert/strict';
import {renderLayoutComponent} from '../dist/ssr/layoutRenderer.js';
import {createBookingDetail, addBookingDetailActions} from '../dist/directory/starter.js';
for (const role of ['institution','program']) {
    const layout = { root: { bookingForX: {role, version: 1} }, content: createBookingDetail(role) };
    const detail = layout.content[0].children[0].children[0];
    const original = detail.children.findIndex(n => n.props._layerName === 'Actions row');
    assert.ok(original > 0);
    assert.equal(detail.children[original].children.length, 3);
    detail.children.splice(original,1);
    const sidebar = detail.children[original].children[1];
    const tabIndex = sidebar.children.findIndex(n => n.type === 'Tabs');
    const expectedTabs = role === 'institution' ? ['inquiry', 'consultation'] : ['inquiry', 'application', 'consultation'];
    assert.deepEqual(sidebar.children[tabIndex].children.slice(1).map(n => n.props.tabKey), expectedTabs);
    const form = {type:'Form',id:'my.form',props:{publicFormDraft:{}}};
    sidebar.children[tabIndex] = form;
    const upgraded = addBookingDetailActions(layout, {consultation:'https://example.org/schedule'});
    const nodes = upgraded.content[0].children[0].children[0].children;
    const row = nodes[original], sections = nodes[original+1], tabs = sections.children[1].children[tabIndex];
    assert.equal(sections.props.firstColumnPercent, 60);
    assert.equal(tabs.children[1].children[0],form);
    for (const [index,key] of (role === 'institution' ? ['inquiry','browse','consultation'] : ['application','inquiry','consultation']).entries()) {
        if (key === 'browse') { assert.equal(row.children[index].props.href, '#bfx-institution-related'); continue; }
        const config = row.children[index].props.actionBindings[0].config;
        assert.equal(config.variableValue,key);
        assert.equal(config.sectionId,'#'+tabs.id);
        assert.equal(config.variableName,tabs.props.stateVariable);
    }
    assert.deepEqual(tabs.children.slice(1).map(n => n.props.tabKey), expectedTabs);
    assert.equal(tabs.children.at(-1).children[0].props.href,'https://example.org/schedule');
    assert.equal(addBookingDetailActions(upgraded), undefined);
}
const child='<span>Icon</span><h2>Title</h2>';
const html=renderLayoutComponent('Row','row',{gap:'12px',align:'center',justify:'between',stackOnMobile:false,wrap:true},{},child);
for(const value of ['gap:12px','align-items:center','justify-content:space-between','flex-wrap:wrap','flex-row',child])assert.ok(html.includes(value),value);
assert.ok(!html.includes('md:flex-row'));
const defaults=renderLayoutComponent('Row','default',{}, {},child);assert.ok(defaults.includes('flex-col md:flex-row'));
for (const type of ['Row','Container']) {
    const split = renderLayoutComponent(type,'split',{firstColumnPercent:60},{gap:'28px'},child);
    assert.ok(split.includes('--fb-column-tracks:minmax(0,60fr) minmax(0,40fr)'));
    assert.ok(split.includes('@media(min-width:1024px)'));
    assert.ok(split.includes('gap:28px'));
    for (const value of [null,0,100,-10,42.5,'60']) {
        assert.ok(!renderLayoutComponent(type,'auto',{firstColumnPercent:value},{},child).includes('data-fb-split-columns'));
    }
}
const column=renderLayoutComponent('Column','col',{gap:'8px'}, {}, child);assert.ok(column.includes('gap:8px'));
const custom=renderLayoutComponent('Row','custom',{gap:'12px'}, {gap:'20px'},child);assert.ok(custom.indexOf('gap:20px')>custom.indexOf('gap:12px'));
const escaped=renderLayoutComponent('Row','safe',{gap:'" onmouseover="alert(1)'},{},child);assert.ok(!escaped.includes('gap:"'));assert.ok(escaped.includes('&quot;'));
console.log('Visual Row/Column props, defaults, style precedence and attribute escaping PASS');

const {renderStaticComponent}=await import('../dist/ssr/components/static.js');
for(const size of ['24px','1.5rem','120%','0'])assert.ok(renderStaticComponent('Text','text',{content:'Text',size},'').includes('font-size:'+size+';'));
assert.ok(renderStaticComponent('Text','text',{content:'Text',size:'base'},'').includes('font-size:var(--fb-text-base, 1rem)'));
assert.ok(!renderStaticComponent('Text','text',{content:'Text',size:'24px\" onmouseover=\"alert(1)'},'').includes('onmouseover'));
console.log('Text explicit CSS sizes and safe token fallback PASS');

const {buildInlineStyles,buildResponsiveCSS}=await import('../dist/ssr/styleHelpers.js');
assert.equal(buildInlineStyles({}, {values:{maxWidth:{value:1360,unit:'px'}}}), 'max-width:1360px');
assert.match(buildResponsiveCSS('detail',{viewportOverrides:{mobile:{maxWidth:{value:100,unit:'%'}}}}), /max-width:100%/);
assert.equal(buildInlineStyles({}, {maxWidth:{value:'none',unit:'px'}}), 'max-width:none');
assert.equal(buildInlineStyles({}, {maxWidth:{value:1360,unit:'unrecognized'}}), '');
const mobile=Object.freeze({padding:Object.freeze({top:8})});
const authored=Object.freeze({padding:Object.freeze({top:4}),viewportOverrides:Object.freeze({mobile})});
assert.match(buildInlineStyles({width:'40%'},authored),/width:40%/);
assert.match(buildInlineStyles({width:'70%'},authored),/width:70%/,'reused authored styles never retain request props');
assert.match(buildResponsiveCSS('row-1',authored),/\[id="row-1"\].*padding-top:8px/);
assert.match(buildResponsiveCSS('row-2',authored),/\[id="row-2"\].*padding-top:8px/,'reuse keeps the current component selector');
const padding={top:10},editable=Object.freeze({padding});
assert.match(buildInlineStyles({},editable),/padding-top:10px/);
padding.top=20;
assert.match(buildInlineStyles({},editable),/padding-top:20px/,'a shallow frozen builder object cannot retain stale nested styles');
