import assert from 'node:assert/strict';
import { directoryLayoutQueries, projectDirectoryRecords, projectRelativeSiteLinks } from '../dist/directory/configuration.js';
import { renderPage } from '../dist/index.js';
import { createBookingDetail, upgradeBookingDetail } from '../dist/directory/starter.js';
const layout = { root: { siteConfiguration: { version: 1, role: 'directory' }, custom: 'retained' }, content: [
    { id: 'custom', type: 'Text', props: { text: 'Custom content' } },
    { id: 'cards', type: 'Repeater', props: { directoryQuery: { version: 1, queryId: 'directory.institution.list', params: { limit: 12 } } }, children: [
        { id: 'card', type: 'Container', props: {}, styles: { padding: '24px' }, children: [
            { id: 'title', type: 'Heading', props: { text: 'Template', content: 'old override', recordBindings: { text: 'title' } } },
            { id: 'image', type: 'Image', props: { src: '', recordBindings: { src: 'cover', alt: 'title' } } },
            { id: 'path', type: 'Link', props: { text: 'Details', recordBindings: { href: 'originalPath' } } },
        ] },
    ] },
] };
const before = JSON.stringify(layout);
const navigation = {content: [{id:'navigation',type:'Container',children:[
    ...['https://site.test/explore/?type=program#results', '/already-relative/', 'https://external.test/help',
        'https://site.test.evil.test/', 'https://user:password@site.test/path/', 'https://site.test//external.test/',
        'https://site.test/%2Fexternal.test/', 'https://site.test/%5Cexternal.test/', 'mailto:help@site.test', 'https://site.test/%E0%A4%A'].map((href,i)=>({id:String(i),type:'Link',props:{href}})),
    {id:'media',type:'Image',props:{src:'https://site.test/image.png'}},
]}]};
const navigationBefore=JSON.stringify(navigation), portable=projectRelativeSiteLinks(navigation,'https://site.test');
assert.equal(portable.content[0].children[0].props.href,'/explore/?type=program#results');
for(let i=1;i<10;i++)assert.equal(portable.content[0].children[i].props.href,navigation.content[0].children[i].props.href);
assert.equal(portable.content[0].children[10].props.src,'https://site.test/image.png');
assert.equal(JSON.stringify(navigation),navigationBefore);
const rows = [{ title: '<script>evil()</script>{{ user.private }}', cover: 'javascript:alert(1)', originalPath: '//evil.example/' },
    { title: 'Second campus', cover: 'https://media.example.test/campus.jpg', originalPath: '/old-campus/' }];
const projected = projectDirectoryRecords(layout, new Map([['cards', rows]]));
assert.equal(JSON.stringify(layout), before); assert.deepEqual(projected.root, layout.root);
assert.equal(projected.content[0].props.text, 'Custom content');assert.equal(projected.content[1].type, 'Container');
const cards = projected.content[1].children; assert.equal(cards.length, 2);
assert.equal(cards[0].id, 'card');assert.equal(cards[1].id, 'card-preview-1');
assert.equal(cards[0].children[1].props.src, '');assert.equal(cards[0].children[2].props.href, '');
assert.equal(cards[1].children[1].props.src, 'https://media.example.test/campus.jpg');assert.equal(cards[1].children[2].props.href, '/old-campus/');
assert.ok(!JSON.stringify(projected).includes('recordBindings'));assert.ok(!JSON.stringify(projected).includes('directoryQuery'));
const html = await renderPage(projected, { user: { private: 'PRIVATE_CONTEXT_CANARY' }, page: {}, app: {}, visitor: {}, url: {}, system: {}, cookies: {}, local: {}, session: {} });
assert.ok(html.includes('Second campus'));assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>evil'));assert.ok(!html.includes('PRIVATE_CONTEXT_CANARY'));
assert.ok(html.includes('href="/old-campus/"'));assert.ok(!html.includes('javascript:'));
assert.throws(() => projectDirectoryRecords(layout, new Map()), /unavailable/);
assert.throws(() => projectDirectoryRecords(layout, new Map([['cards', Array(49).fill(rows[0])]])), /unavailable/);
assert.ok(JSON.stringify(projectDirectoryRecords(layout, new Map([['cards', []]]))).includes('No records matched'));
for (const mutate of [
    l => { l.content[1].props.directoryQuery.params.sql = 'SELECT private'; },
    l => { l.content[1].props.directoryQuery.params.country = 99; },
    l => { l.content[1].children[0].children[0].props.recordBindings.text = 'provider_id'; },
    l => { l.content[1].children.push(structuredClone(l.content[1])); },
    l => { l.content[1].type = 'Text'; },
    l => { l.content[1].props.binding = { tableName: 'private' }; },
    l => { l.content[0].props.recordBindings = { text: 'title' }; },
]) { const bad = structuredClone(layout);mutate(bad);assert.throws(() => directoryLayoutQueries(bad)); }
const detail = structuredClone(layout);detail.content[1].type='Container';detail.content[1].props.directoryQuery={version:1,queryId:'directory.program.detail',params:{path:'/parent/original-program/'}};
assert.equal(directoryLayoutQueries(detail)[0].binding.params.path, '/parent/original-program/');
assert.throws(() => projectDirectoryRecords(detail,new Map([['cards',rows]])),/unavailable/);
const article = {root:{siteConfiguration:{version:1,role:'article'}},content:[{id:'article',type:'Container',props:{directoryQuery:{version:1,queryId:'directory.article.detail',params:{path:'/blog/original/'}}},children:[{id:'body',type:'Container',props:{recordBindings:{blocks:'body'}}}]}]};
const articleBody=[{kind:'heading',level:1,runs:[{text:'Section'}]},{kind:'paragraph',runs:[{text:'<script>bad()</script>{{ user.private }}'},{text:'Guide',href:'https://example.test/guide/'}]}];
const articleProjection=projectDirectoryRecords(article,new Map([['article',[{body:articleBody}]]]));
assert.equal(articleProjection.content[0].children[0].children[0].props.level,'2');
assert.ok(JSON.stringify(articleProjection).includes('{\u200b{'));
assert.equal(article.content[0].children[0].children,undefined);
const articleHtml=await renderPage(articleProjection,{user:{private:'ARTICLE_PRIVATE_CANARY'},page:{},app:{},visitor:{},url:{},system:{},cookies:{},local:{},session:{}});
assert.ok(articleHtml.includes('&lt;script&gt;'));assert.ok(!articleHtml.includes('<script>bad'));assert.ok(!articleHtml.includes('ARTICLE_PRIVATE_CANARY'));assert.ok(articleHtml.includes('href="https://example.test/guide/"'));
for (const body of [[{kind:'html',runs:[{text:'bad'}]}],[{kind:'paragraph',runs:[{text:'bad',href:'javascript:bad()'}]}],[{kind:'paragraph',runs:[{text:'bad',html:'<b>'}]}],[]]) assert.throws(()=>projectDirectoryRecords(article,new Map([['article',[{body}]]])));
const wrongArticle=structuredClone(article);wrongArticle.content[0].props.directoryQuery.queryId='directory.program.detail';assert.throws(()=>directoryLayoutQueries(wrongArticle));
console.log('directory-bindings: strict requests/fields, bounded safe semantic articles, immutable projection, nested/legacy refusal and engine HTML passed');

const booking = { root: { bookingForX: { version: 1, role: 'program' } }, content: createBookingDetail('program') };
const bfxNode = (nodes, id) => {
    for (const node of nodes) {
        if (node.id === 'bfx-program-' + id) return node;
        const child = bfxNode(node.children ?? [], id);
        if (child) return child;
    }
};
assert.deepEqual(directoryLayoutQueries(booking).map(query=>query.binding.queryId), ['directory.program.detail', 'directory.institution.detail']);
const program = { id: 1, title: 'Advertising', tuition: 25702.5, currency: 'USD', intakes: '["Jan","Aug"]', requirements: 'Secondary school diploma',
    updatedAt: '2026-11-21T12:00:00.123456+00:00', cover: 'https://media.example/program.jpg', gallery: '["https://media.example/gallery.jpg"]' };
const institution = { id: 2, title: 'Washington State University', originalPath: '/washington-state-university/', location: 'Pullman', country: 'United States', cover: 'https://media.example/campus.jpg' };
const bookingHtml = (program, institution, locale='en') => renderPage(projectDirectoryRecords(booking, new Map([
    ['bfx-program-1', [program]], ['bfx-program-related', institution ? [institution] : []],
]), { locale }), { user: null, page: {}, app: {}, visitor: {}, url: {}, system: {}, cookies: {}, local: {}, session: {} });
const programHtml = await bookingHtml(program, institution);
assert.match(programHtml, /href="\/washington-state-university\/" target="_blank" rel="noopener noreferrer">Washington State University/);
for(const value of ['Pullman','United States','25,702.5','Secondary school diploma','November 21, 2026']) assert.ok(programHtml.includes(value),value);
assert.doesNotMatch(programHtml, /Offered by/);
assert.match(programHtml, /id="bfx-program-text-intakes--value-0"[^>]*>Jan</);
assert.match(programHtml, /id="bfx-program-text-intakes--value-1"[^>]*>Aug</);
const localizedProgram = await bookingHtml({...program, intakes: 'يناير، أغسطس', updatedAt: '2026-11-21T12:00:00.123456'}, institution, 'ar');
assert.match(localizedProgram, /id="bfx-program-text-intakes--value-0"[^>]*>يناير</);
assert.match(localizedProgram, /id="bfx-program-text-intakes--value-1"[^>]*>أغسطس</);
assert.match(localizedProgram, /id="bfx-program-last-updated-date"[^>]*>[^<]*21[^<]*2026/);
assert.doesNotMatch(await bookingHtml({...program, updatedAt: '2026-02-30T12:00:00'}, institution), /Last updated:/);
assert.ok(programHtml.indexOf('src="https://media.example/program.jpg"') > -1);
assert.ok(programHtml.indexOf('src="https://media.example/program.jpg"') < programHtml.indexOf('src="https://media.example/gallery.jpg"'));
const fallbackHtml = await bookingHtml({...program, cover: '', requirements: null, updatedAt: null}, institution, 'ar');
assert.match(fallbackHtml, /src="https:\/\/media.example\/campus.jpg"/);
assert.doesNotMatch(fallbackHtml, /Secondary school diploma|Last updated:|Entry requirements/);
assert.doesNotMatch(await bookingHtml({...program, cover: 'javascript:alert(1)', gallery: ''}, null), /javascript:|media\.example\/campus|class="fb-gallery/);
const badSource = structuredClone(booking);
bfxNode(badSource.content, '3').props.recordBindings.fallbackSrcQuery = 'bfx-program-1';
assert.throws(()=>directoryLayoutQueries(badSource), /invalid_related_record_query/);

const legacyBooking = structuredClone(booking), oldLink = bfxNode(legacyBooking.content, 'institution-link');
const related = bfxNode(legacyBooking.content, 'related'), titleGroup = bfxNode(legacyBooking.content, 'title-group');
titleGroup.children.splice(1,2,{id:'bfx-program-subtitle',type:'Text',props:{recordBindings:{text:'institutionName'}}});
oldLink.styles = {color:'#123456'};
delete oldLink.props.recordBindings.relatedQuery;
related.children = [{id:'bfx-program-institution-panel',type:'Container',children:[{id:'bfx-program-institution-heading',type:'Heading',props:{text:'Offered by'}},oldLink]}];
const legacyIntakes = bfxNode(legacyBooking.content, 'text-intakes'); legacyIntakes.type = 'Text'; legacyIntakes.props = {recordBindings:{text:'intakes'}};
const detailCard = bfxNode(legacyBooking.content,'2'); detailCard.children = detailCard.children.filter(node=>node.id !== 'bfx-program-last-updated');
const custom = {id:'program-custom-copy',type:'Text',props:{text:'Owner content'}};detailCard.children.push(custom);
const legacyCover = bfxNode(legacyBooking.content,'3'); legacyCover.type='Image'; legacyCover.props={src:'',recordBindings:{src:'cover',alt:'title',hideWhenEmpty:true}};
const upgradedBooking = upgradeBookingDetail(legacyBooking);
assert.ok(upgradedBooking); directoryLayoutQueries(upgradedBooking);
assert.equal(upgradeBookingDetail(upgradedBooking),undefined);
assert.ok(bfxNode(upgradedBooking.content,'2').children.some(node=>node.id===custom.id));
assert.equal(bfxNode(upgradedBooking.content,'institution-link').styles.color,'#123456');
assert.equal(bfxNode(upgradedBooking.content,'3').type,'Gallery');
assert.equal(related.children.length,1);
console.log('booking program detail: related identity, safe cover fallback, badges, fees, requirements, timestamp and preserved draft upgrade');

const covered=structuredClone(article);covered.content[0].children.push({id:'cover',type:'Image',props:{recordBindings:{src:'cover',alt:'coverAlt'}}});
const coveredProjection=projectDirectoryRecords(covered,new Map([['article',[{body:articleBody,cover:'https://media.test/campus.jpg',coverAlt:'Campus <gardens> {{ user.private }}'}]]]));
assert.equal(coveredProjection.content[0].children[1].props.src,'https://media.test/campus.jpg');
const coverHtml=await renderPage(coveredProjection,{user:{private:'COVER_CANARY'},page:{},app:{},visitor:{},url:{},system:{},cookies:{},local:{},session:{}});
assert.ok(coverHtml.includes('Campus &lt;gardens&gt;'));assert.ok(!coverHtml.includes('COVER_CANARY'));
const optionalCover=structuredClone(covered);optionalCover.content[0].children[1].props.recordBindings.hideWhenEmpty=true;
const missingCover=projectDirectoryRecords(optionalCover,new Map([['article',[{body:articleBody,cover:null}]]]));
assert.equal(missingCover.content[0].children[1].type,'Container');assert.equal(missingCover.content[0].children[1].styles.display,'none');assert.deepEqual(missingCover.content[0].children[1].children,[]);
const presentCover=projectDirectoryRecords(optionalCover,new Map([['article',[{body:articleBody,cover:'https://media.test/campus.jpg'}]]]));assert.equal(presentCover.content[0].children[1].type,'Image');
const invalidOptionalCover=structuredClone(optionalCover);delete invalidOptionalCover.content[0].children[1].props.recordBindings.src;assert.throws(()=>directoryLayoutQueries(invalidOptionalCover));

// Fallback is opt-in: preserve decorative empty alt in existing saved layouts.
const fallbackCover=structuredClone(covered);fallbackCover.content[0].children[1].props.recordBindings.altFallback='title';
const imageAlt=(template,row)=>projectDirectoryRecords(template,new Map([['article',[{body:articleBody,cover:'https://media.test/campus.jpg',...row}]]])).content[0].children[1].props.alt;
assert.equal(imageAlt(covered,{coverAlt:'',title:'Record title'}),'');
assert.equal(imageAlt(fallbackCover,{coverAlt:'Dedicated campus description',title:'Record title'}),'Dedicated campus description');
assert.equal(imageAlt(fallbackCover,{coverAlt:null,title:'Campus {{ user.private }}'}),'Campus {\u200b{ user.private }}');
assert.equal(imageAlt(fallbackCover,{coverAlt:'',title:'Record title'}),'Record title');
assert.equal(imageAlt(fallbackCover,{coverAlt:'',title:null}),'');
for(const recordBindings of [{alt:'title',altFallback:'title'},{altFallback:'title'},{alt:'coverAlt',altFallback:'provider_id'}]) {
 const bad=structuredClone(covered);bad.content[0].children[1].props.recordBindings=recordBindings;assert.throws(()=>directoryLayoutQueries(bad));
}
const wrongFallbackComponent=structuredClone(fallbackCover);wrongFallbackComponent.content[0].children[1].type='Text';assert.throws(()=>directoryLayoutQueries(wrongFallbackComponent));
assert.equal(covered.content[0].children[1].props.recordBindings.altFallback,undefined);

// Additive optional-contact projection: source/root/custom nodes remain intact.
const {emptyDirectoryConfiguration,projectSharedDirectoryPreview}=await import('../dist/directory/configuration.js');
const config=emptyDirectoryConfiguration();config.site.name='Visible brand';
const chrome={root:{custom:'KEEP_ROOT'},content:[{id:'brand',type:'Link',props:{text:'Brand',href:'/',siteBindings:{text:'site.name'}}},{id:'email',type:'Link',props:{text:'Email',siteBindings:{href:'contacts.email',hideWhenEmpty:true}}},{id:'wa',type:'Link',props:{text:'WhatsApp',siteBindings:{href:'contacts.whatsapp',hideWhenEmpty:true}}},{id:'legacy-contact',type:'Link',props:{text:'Legacy',siteBindings:{href:'contacts.email'}}},{id:'custom',type:'Text',props:{text:'KEEP_CUSTOM'}}]};
const originalChrome=JSON.stringify(chrome),emptyChrome=projectSharedDirectoryPreview(chrome,config);
assert.equal(emptyChrome.content[0].props.text,'Visible brand');assert.equal(emptyChrome.content[0].props.href,'/');
assert.deepEqual(emptyChrome.content[1],{id:'email',type:'Container',props:{},styles:{display:'none'},children:[]});
assert.equal(emptyChrome.content[2].styles.display,'none');assert.equal(emptyChrome.content[3].type,'Link');assert.equal(emptyChrome.content[3].props.href,'');
assert.deepEqual(emptyChrome.root,chrome.root);assert.equal(emptyChrome.content[4].props.text,'KEEP_CUSTOM');assert.equal(JSON.stringify(chrome),originalChrome);
config.contacts={email:'counselor@example.test',whatsapp:'https://wa.me/123456789'};
const fullChrome=projectSharedDirectoryPreview(chrome,config);assert.equal(fullChrome.content[1].props.href,'mailto:counselor@example.test');assert.equal(fullChrome.content[2].props.href,'https://wa.me/123456789');
for(const binding of [{text:'site.name',hideWhenEmpty:true},{hideWhenEmpty:false},{href:'contacts.email',hideWhenEmpty:true,unknown:true}]) {
 const bad={root:{},content:[{id:'invalid',type:'Link',props:{siteBindings:binding}}]};assert.throws(()=>projectSharedDirectoryPreview(bad,config));assert.throws(()=>directoryLayoutQueries(bad));
}
assert.throws(()=>directoryLayoutQueries({root:{},content:[{id:'invalid',type:'Text',props:{siteBindings:{href:'contacts.email',hideWhenEmpty:true}}}]}));

const dateLayout={root:{},content:[{id:'dates',type:'Repeater',props:{directoryQuery:{version:1,queryId:'directory.article.list',params:{}}},children:[{id:'date',type:'Paragraph',props:{content:'old override',recordBindings:{text:'publishedAt',format:'date'}}}]}]};
const showDate=(value,locale)=>projectDirectoryRecords(dateLayout,new Map([['dates',[{publishedAt:value}]]]),{locale}).content[0].children[0];
assert.equal(showDate('2025-04-19').props.text,'April 19, 2025');assert.equal(showDate('2025-04-19T23:30:00-02:00').props.text,'April 20, 2025');
assert.equal(showDate('2024-02-29','en-GB').props.text,'29 February 2024');
assert.equal(showDate('2025-04-19','fr').props.text,'19 avril 2025');
for(const locale of [undefined,'','<script>','xx-XX','en-US-u-ca-islamic']) assert.equal(showDate('2025-04-19',locale).props.text,'April 19, 2025');
for(const value of [null,undefined,'','bad','2025-02-29','2025-04-31','2025-13-01','2025-01-00','0000-01-01','2025-01-01T24:00:00Z','2025-01-01T00:60:00Z','2025-01-01T00:00:00+99:00','2025-01-01T00:00:00','04/19/2025','<script>bad()</script>']) assert.equal(showDate(value).styles.display,'none');
const raw=structuredClone(dateLayout);delete raw.content[0].children[0].props.recordBindings.format;
assert.equal(projectDirectoryRecords(raw,new Map([['dates',[{publishedAt:'raw date'}]]])).content[0].children[0].props.text,'raw date');
for(const binding of [{text:'title',format:'date'},{format:'date'},{text:'publishedAt',format:'expression'}]) {const bad=structuredClone(dateLayout);bad.content[0].children[0].props.recordBindings=binding;assert.throws(()=>directoryLayoutQueries(bad));}
assert.equal(dateLayout.content[0].children[0].props.content,'old override');
console.log('optional contacts and explicit UTC date projection passed');

const descriptiveLinks=structuredClone(layout);
descriptiveLinks.content[1].children[0].children[2].props.recordBindings.ariaLabel='title';
const namedRows=[{title:'Campus "A" <gate> {{ user.private }}',originalPath:'/campus-a/'},{title:'Campus B',originalPath:'/campus-b/'}];
const namedProjection=projectDirectoryRecords(descriptiveLinks,new Map([['cards',namedRows]]));
assert.equal(namedProjection.content[1].children[0].children[2].props.text,'Details');
assert.equal(namedProjection.content[1].children[1].children[2].props.ariaLabel,'Details: Campus B');
const namedHtml=await renderPage(namedProjection,{user:{private:'LINK_PRIVATE_CANARY'},page:{},app:{},visitor:{},url:{},system:{},cookies:{},local:{},session:{}});
assert.ok(namedHtml.includes('aria-label="Details: Campus &quot;A&quot; &lt;gate&gt;'));assert.ok(!namedHtml.includes('LINK_PRIVATE_CANARY'));
assert.ok(!html.includes('aria-label="Details:'));
const emptyLabel=projectDirectoryRecords(descriptiveLinks,new Map([['cards',[{originalPath:'/campus-a/',title:null}]]]));assert.equal(emptyLabel.content[1].children[0].children[2].props.ariaLabel,'');
for(const binding of [{ariaLabel:'title'},{href:'originalPath',ariaLabel:'provider_id'}]) {
 const bad=structuredClone(layout);bad.content[1].children[0].children[2].props.recordBindings=binding;assert.throws(()=>directoryLayoutQueries(bad));
}
const badLabelComponent=structuredClone(descriptiveLinks);badLabelComponent.content[1].children[0].children[2].type='Paragraph';assert.throws(()=>directoryLayoutQueries(badLabelComponent));
assert.equal(layout.content[1].children[0].children[2].props.recordBindings.ariaLabel,undefined);
const labelOnly=structuredClone(descriptiveLinks);delete labelOnly.content[1].children[0].children[2].props.text;labelOnly.content[1].children[0].children[2].props.label='Read more';
assert.equal(projectDirectoryRecords(labelOnly,new Map([['cards',namedRows]])).content[1].children[1].children[2].props.ariaLabel,'Read more: Campus B');

// Native visitor controls: authoring placement, transient state, literal search and safe targets.
const { projectDirectoryBrowsing } = await import('../dist/directory/configuration.js');
const browseLayout={root:{siteConfiguration:{version:1,role:'directory'}},content:[{id:'browse',type:'Container',props:{directoryBrowsing:{version:1,tabs:true,search:true,pagination:true}},children:[]}]};
directoryLayoutQueries(browseLayout);
for(const mutate of [a=>a.content[0].props.directoryBrowsingState=[],a=>a.content[0].type='Link',a=>a.content[0].children.push({id:'custom',type:'Text',props:{text:'Do not overwrite'}}),a=>a.root.siteConfiguration.role='program',a=>a.content.push(structuredClone(a.content[0])),a=>a.content[0].props.directoryBrowsing.extra='bad']){
 const invalid=structuredClone(browseLayout);mutate(invalid);assert.throws(()=>directoryLayoutQueries(invalid));
}
const browsingContext={user:{private:'BROWSING_PRIVATE_CANARY'},page:{},app:{},visitor:{},url:{},system:{},cookies:{},local:{},session:{}};
const browsingState=[{path:'/explore/',collection:'program',q:'{{ user.private }} "><img src=x>',searchEnabled:true,page:2,hasNext:true}];
const browsingHtml=await renderPage(projectDirectoryBrowsing(browseLayout,browsingState),browsingContext);
assert.ok(browsingHtml.includes('method="get"'));assert.ok(browsingHtml.includes('action="/explore/"'));
assert.ok(browsingHtml.includes('value="{{ user.private }} &quot;&gt;&lt;img src=x&gt;"'));assert.ok(!browsingHtml.includes('BROWSING_PRIVATE_CANARY'));assert.ok(!browsingHtml.includes('<img src=x>'));
assert.ok(browsingHtml.includes('type=program'));assert.ok(browsingHtml.includes('page=3'));assert.ok(browsingHtml.includes('>Previous</a>'));assert.ok(browsingHtml.includes('aria-current="page"'));
assert.equal(browseLayout.content[0].props.directoryBrowsingState,undefined);
const firstBrowsing=await renderPage(projectDirectoryBrowsing(browseLayout,[{...browsingState[0],q:'',page:1,hasNext:false}]),browsingContext);
assert.ok(!firstBrowsing.includes('>Next</a>'));assert.ok(!firstBrowsing.includes('>Previous</a>'));
// Disabled search is governed by the saved placement (the builder control surface), which also
// wins over a conflicting runtime flag — a placement with search on keeps its form.
const noSearchLayout=structuredClone(browseLayout);noSearchLayout.content[0].props.directoryBrowsing={version:1,tabs:true,search:false,pagination:true};
const noSearch=await renderPage(projectDirectoryBrowsing(noSearchLayout,[{...browsingState[0],searchEnabled:false}]),browsingContext);assert.ok(!noSearch.includes('<form'));
const placementSearch=await renderPage(projectDirectoryBrowsing(browseLayout,[{...browsingState[0],searchEnabled:false}]),browsingContext);assert.ok(placementSearch.includes('<form'));
const articleBrowsing=await renderPage(projectDirectoryBrowsing(browseLayout,[{...browsingState[0],collection:null}]),browsingContext);assert.ok(!articleBrowsing.includes('<nav aria-label="Directory collections"'),'article browsing renders no collection tabs (the section wrapper label stays)');
for(const path of ['//evil.test','/../evil','/explore/?bad=1','/explore/%0a','https://evil.test'])assert.throws(()=>projectDirectoryBrowsing(browseLayout,[{...browsingState[0],path}]));
const privateBrowsing=await renderPage(projectDirectoryBrowsing(browseLayout,[{...browsingState[0],previewHash:'a'.repeat(64)}]),browsingContext);
assert.ok(privateBrowsing.includes('action="/api/project/site-configuration/publication/render/"'));assert.ok(privateBrowsing.includes('name="hash"'));assert.ok(privateBrowsing.includes('name="path"'));
console.log('directory browsing: saved placement/role/options, literal escaping, native GET, pager boundaries and private version context passed');

const styledBrowsing=structuredClone(browseLayout);
styledBrowsing.content[0].styles={padding:'24px',viewportOverrides:{mobile:{padding:'8px'}}};
styledBrowsing.content[0].visibility={mobile:false,tablet:true,desktop:true};
const styledBrowsingHtml=await renderPage(projectDirectoryBrowsing(styledBrowsing,browsingState),browsingContext);
assert.ok(styledBrowsingHtml.includes('fb-layout fb-container'));assert.ok(styledBrowsingHtml.includes('padding:24px'));
assert.ok(styledBrowsingHtml.includes('padding:8px'));assert.ok(styledBrowsingHtml.includes('[id="browse"]{display:none!important}'));
console.log('directory browsing retains the existing Container responsive styles and viewport visibility');
const institutionLayout = {content:createBookingDetail('institution')};
const renderInstitution = async (fields, total) => renderPage(projectDirectoryRecords(institutionLayout,new Map([
    ['bfx-institution-1',[{id:2,title:'Campus',...fields}]],['bfx-institution-related',[{id:5,title:'Program',originalPath:'/program/'}]]
]),{locale:'en',totals:new Map([['bfx-institution-related',total]])}),{user:null,page:{},app:{},visitor:{},url:{},system:{},cookies:{},local:{},session:{}});
const richInstitution = await renderInstitution({students:18500,latitude:'42',longitude:'-71',socialProfiles:{LinkedIn:'https://example.com/campus'},founded:1900,tagline:'Learn together',institutionType:'Public university',location:'Boston',country:'USA'},108);
for (const value of ['18,500','openstreetmap.org/export/embed.html','https://example.com/campus','>108<','1900','Learn together','Public university','Boston','USA']) assert.ok(richInstitution.includes(value),value);
const profiles = await renderInstitution({socialProfiles: {
    X: 'https://x.com/campus', Facebook: 'https://facebook.com/campus', Alumni: 'https://alumni.example.org/profile', Invalid: 'javascript:void(0)'
}},0);
function profileIcon(href, name) {
    const link = profiles.match(new RegExp('<a [^>]*href="' + href + '"[^>]*>(.*?)</a>', 's'));
    assert.ok(link, name);
    assert.match(link[0], /rel="noopener noreferrer"/);
    assert.match(link[1], /<svg aria-hidden="true"/);
    assert.ok(link[0].includes('aria-label="'+name+'"'));
    assert.ok(link[1].endsWith('</svg>'));
    return link[1].split('</svg>')[0];
}
assert.equal(new Set([profileIcon('https://x.com/campus', 'X'), profileIcon('https://facebook.com/campus', 'Facebook'), profileIcon('https://alumni.example.org/profile', 'Alumni')]).size, 3);
assert.ok(profiles.includes(' data-fb-social-profiles '));
assert.ok(!profiles.includes('javascript:void(0)'));
const websiteOnly = await renderInstitution({website:'https://campus.example.org/',socialProfiles:'malformed'},0);
assert.match(websiteOnly, /aria-label="Institution website" title="Institution website"><svg/);
const sparseInstitution = await renderInstitution({latitude:'',longitude:42,socialProfiles:{invalid:'not a URL'}},0);
assert.doesNotMatch(sparseInstitution,/data-fb-social-profiles|openstreetmap.org|Iframe URL not set|>Students<|>Founded<|>Tagline</);
