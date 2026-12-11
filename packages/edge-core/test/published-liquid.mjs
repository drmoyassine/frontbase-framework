import assert from 'node:assert/strict';
import {liquid} from '../dist/ssr/lib/liquid.js';
import {compilePublishedLiquid,linkPublishedLiquid} from '../dist/ssr/lib/published-liquid.js';
for (const source of [
    ' before {%- if visible -%} {{- name | upcase -}} {%- else -%} hidden {%- endif -%} after ',
    '{% for item in items %}{{ forloop.index }}:{{ item }} {% endfor %}',
    '{% liquid\n assign text = name | upcase\n echo text \n %}',
    '{% raw %}{{ name }}{% endraw %}{% comment %}comment{% endcomment %}{{ name }}',
]) {
    const plan = JSON.parse(JSON.stringify(compilePublishedLiquid(source)));
    const linked = linkPublishedLiquid(source,plan);
    assert.ok(linked,'published instructions link without source tokenization');
    assert.equal(linkPublishedLiquid(source,plan),linked);
    for (const context of [{visible:true,name:'Frontbase',items:['one','two']},{visible:false,name:'عربي',items:[]}])
        assert.equal(await liquid.render(linked,context),await liquid.parseAndRender(source,context));
    for (const engine of ['10.27.0', '10.27.1']) {
        const legacy = {engine, tokens: []};
        const parsed = linkPublishedLiquid(source, legacy);
        assert.ok(parsed);
        assert.equal(linkPublishedLiquid(source, legacy), parsed);
        assert.equal(await liquid.render(parsed, {visible:true,name:'Frontbase'}),
            await liquid.parseAndRender(source, {visible:true,name:'Frontbase'}));
        assert.notEqual(linkPublishedLiquid(source + '!', legacy), parsed);
        assert.equal(linkPublishedLiquid('{% not_a_tag %}', legacy), undefined);
    }
    assert.equal(linkPublishedLiquid(source,{...plan,engine:'unknown'}),undefined);
}
assert.equal(compilePublishedLiquid('{% not_a_tag %}'),undefined);
console.log('Full Liquid tokens round-trip with current values and matching whitespace.');
