import assert from 'node:assert/strict';
import {createGoogle,discoverGoogle,googleCreation} from '../dist/api/google-resources.js';

const admin='https://analyticsadmin.googleapis.com/v1beta';
const sites='https://www.googleapis.com/webmasters/v3/sites';
const summaries=admin+'/accountSummaries?pageSize=200';
const streams=admin+'/properties/20/dataStreams';
const token='private-test-token';
const both={analytics:true,search:true};
const account={account:'accounts/10',name:'accountSummaries/10',displayName:'Main',
    propertySummaries:[{property:'properties/20',displayName:'Main property',parent:'accounts/10',private:token}]};
const other={account:'accounts/11',displayName:'Main',propertySummaries:[{property:'properties/21',displayName:'Main property'}]};
const entries=[
    {siteUrl:'https://school.test/',permissionLevel:'siteOwner',private:token},
    {siteUrl:'https://school.test/',permissionLevel:'siteOwner'},
    {siteUrl:'sc-domain:school.test',permissionLevel:'siteUnverifiedUser'},
    {siteUrl:'https://blog.school.test/',permissionLevel:'siteRestrictedUser'},
    {siteUrl:'http://school.test/',permissionLevel:'siteOwner'},
    {siteUrl:'https://school.test/private/',permissionLevel:'siteFullUser'},
    {siteUrl:'sc-creator-profile:platform.test/user/123',permissionLevel:'siteOwner'}
];
const calls=[];
const send=async(url,init)=>{
    calls.push([url,init]);
    const n=calls.length;
    if(n===1)return {accountSummaries:[account],nextPageToken:'private &page=1'};
    if(n===2)return {accountSummaries:[account,other]};
    if(n===3)return {siteEntry:entries};
    throw Error('unexpected');
};
const inventory=await discoverGoogle(send,token,both);
assert.deepEqual(calls.map(([url])=>url),[summaries,summaries+'&pageToken=private+%26page%3D1',sites]);
for(const [,init] of calls){
    assert.equal(init.method,'GET');
    assert.equal(init.headers.authorization,'Bearer '+token);
    assert(!init.body);
}
assert.deepEqual(inventory,{
    accounts:[{id:'10',name:'Main'},{id:'11',name:'Main'}],
    properties:[{id:'20',account:'10',name:'Main property'},{id:'21',account:'11',name:'Main property'}],
    sites:[{url:'https://school.test/',permission:'siteOwner'},{url:'sc-domain:school.test',permission:'siteUnverifiedUser'},
        {url:'https://blog.school.test/',permission:'siteRestrictedUser'}],partial:false
});
assert.doesNotMatch(JSON.stringify(inventory),/private|pageToken|platform/);
const empty={accounts:[],properties:[],sites:[],partial:false};
for(const services of [{analytics:false,search:true},{analytics:true,search:false},{analytics:false,search:false}]){
    const requests=[];
    assert.deepEqual(await discoverGoogle(async url=>{requests.push(url);return {}},token,services),empty);
    assert.deepEqual(requests,services.analytics?[summaries]:services.search?[sites]:[]);
}
const analyticsOnly={analytics:true,search:false};
const malformed=await discoverGoogle(async()=>({accountSummaries:[account,{...other,account:'accounts/1?secret'},
    {account:'accounts/12',displayName:'Other',propertySummaries:[{property:'properties/22',displayName:'Bad',parent:'accounts/10'}]}]}),
    token,analyticsOnly);
assert(malformed.partial);
assert.deepEqual(malformed.properties,[inventory.properties[0]]);
const conflict=await discoverGoogle(async()=>({siteEntry:[entries[0],{...entries[0],permissionLevel:'siteUnverifiedUser'},entries[0]]}),
    token,{analytics:false,search:true});
assert(conflict.partial);
assert.deepEqual(conflict.sites,[]);
for(const repeat of [true,false]){
    let pages=0;
    const capped=await discoverGoogle(async()=>{
        pages++;
        return {accountSummaries:[account],nextPageToken:repeat?'repeat':String(pages)};
    },token,analyticsOnly);
    assert.equal(pages,repeat?2:5);
    assert.equal(capped.accounts.length,1);
    assert(capped.partial);
}
for(const message of ['denied','quota',token]){
    await assert.rejects(discoverGoogle(async()=>{throw Error(message)},token,both),
        {message:message===token?'unavailable':message});
}

const property={kind:'property',account:'10',name:'New property',currency:'USD',timeZone:'America/New_York'};
const stream={kind:'stream',property:'20',name:'Admissions',url:'https://Apply.School.test/'};
const site={kind:'site',url:'sc-domain:apply.school.test'};
const invalidUrls=['http://school.test/','https://admin@school.test/','https://school.test:443','https://school.test:8443/',
    'https://school.test/x','https://school.test//','https://school.test/?x','https://school.test#section',
    'https://127.0.0.1','https://localhost','https://foo.local','https://[::1]','https://foo-.test','https://school.test\\'];
for(const input of [
    ...invalidUrls.flatMap(url=>[{...stream,url},{...site,url}]),
    {...site,url:'sc-domain:example.test/'},{...site,url:'sc-domain:user@school.test'},{...stream,url:site.url},
    {...property,account:'0'},{...stream,property:'20/../21'},{...property,account:'1'.repeat(21)},
    {...property,timeZone:'New/York'},{...property,currency:'ZZZ'},{...property,currency:'usd'},
    {...property,name:'x'.repeat(101)},{...stream,name:'y'.repeat(256)},{...stream,name:' '},
    {...property,name:'A\u0000B'},{...property,track:true},{...stream,measurementId:'G-HIDDEN'},{...site,verify:true}
])assert(!googleCreation.safeParse(input).success,JSON.stringify(input));
assert(googleCreation.safeParse({...property,timeZone:'UTC',currency:'EUR'}).success);
const noCall=async()=>{throw Error('unexpected request')};
for(const [input,reason] of [
    [{...property,account:'19'},'denied'],[{...stream,property:'30'},'denied'],
    [{...property,name:' MAIN  PROPERTY '},'duplicate'],[{...site,url:'https://SCHOOL.test'},'duplicate'],
    [{...site,url:'sc-domain:school.test'},'duplicate'],[{...stream,url:'http://school.test'},'invalid']
])await assert.rejects(createGoogle(noCall,token,input,inventory),{message:reason});
for(const input of [property,stream,site])
    await assert.rejects(createGoogle(noCall,token,input,{...inventory,partial:true}),{message:'incomplete'});

const writes=[];
const create=async(url,init)=>{
    writes.push({url,init});
    if(url===admin+'/accounts/10')return {name:'accounts/10'};
    if(init.method==='GET')return {dataStreams:[{type:'ANDROID_APP_DATA_STREAM',displayName:stream.name}]};
    if(init.method==='PUT')return {};
    if(url===streams)return {name:'properties/20/dataStreams/42',type:'WEB_DATA_STREAM',
        webStreamData:{measurementId:'G-ABC1234567',private:token},private:token};
    return {name:'properties/31',parent:'accounts/10',private:token};
};
assert.deepEqual(await createGoogle(create,token,property,inventory),{kind:'property',id:'31'});
assert.deepEqual(await createGoogle(create,token,stream,inventory),{kind:'stream',id:'42',measurementId:'G-ABC1234567'});
for(const url of [site.url,'https://apply.school.test/']){
    assert.deepEqual(await createGoogle(create,token,{kind:'site',url},inventory),{kind:'site',id:url,verificationRequired:true});
}
assert.deepEqual(writes.map(({url,init})=>[url,init.method,init.body&&JSON.parse(init.body)]),[
    [admin+'/accounts/10','GET',undefined],
    [admin+'/properties','POST',{parent:'accounts/10',displayName:'New property',timeZone:'America/New_York',currencyCode:'USD'}],
    [streams+'?pageSize=200','GET',undefined],
    [streams,'POST',{type:'WEB_DATA_STREAM',displayName:'Admissions',webStreamData:{defaultUri:'https://apply.school.test'}}],
    [sites+'/sc-domain%3Aapply.school.test','PUT',undefined],
    [sites+'/https%3A%2F%2Fapply.school.test%2F','PUT',undefined]
]);
for(const {init} of writes)assert.equal(init.headers.authorization,'Bearer '+token);
// A visible property or even an account read does not confer edit rights.
for(const unavailable of [{},{name:'accounts/11'},{name:'accounts/10',deleted:true}]){
    const methods=[];
    await assert.rejects(createGoogle(async(url,init)=>{
        methods.push(init.method);
        return unavailable;
    },token,property,inventory),{message:'denied'});
    assert.deepEqual(methods,['GET']);
}
for(const reason of ['denied','quota']){
    const methods=[];
    await assert.rejects(createGoogle(async(url,init)=>{
        methods.push(init.method);
        if(init.method==='GET')return {name:'accounts/10'};
        throw Error(reason);
    },token,property,inventory),{message:reason});
    assert.deepEqual(methods,['GET','POST']);
}
for(const [displayName,defaultUri] of [['Elsewhere',stream.url],[' admissions ','https://other.test']]){
    const urls=[];
    await assert.rejects(createGoogle(async url=>{
        urls.push(url);
        return urls.length===1?{nextPageToken:'2'}:{dataStreams:[{type:'WEB_DATA_STREAM',displayName,webStreamData:{defaultUri}}]};
    },token,stream,inventory),{message:'duplicate'});
    assert.deepEqual(urls,[streams+'?pageSize=200',streams+'?pageSize=200&pageToken=2']);
}
for(const page of [{nextPageToken:'loop'},{dataStreams:[{}]},{dataStreams:'not an array'}]){
    let posts=0;
    await assert.rejects(createGoogle(async(url,init)=>{if(init.method==='POST')posts++;return page},token,stream,inventory),{message:'incomplete'});
    assert.equal(posts,0);
}
// A missing or mismatched acknowledgement must not trigger a retry or expose private data.
for(const [input,reply] of [[property,{name:'properties/20'}],[property,{name:'properties/99',parent:'accounts/11'}],
    [stream,{name:'properties/21/dataStreams/42'}],[stream,{name:'properties/20/dataStreams/42',webStreamData:{measurementId:token}}],
    [site,{error:{details:token}}],[property,null]]){
    let posts=0;
    await assert.rejects(createGoogle(async(url,init)=>{
        if(init.method==='GET')return input.kind==='property'?{name:'accounts/10'}:{};
        posts++;
        if(!reply)throw Error(token);
        return reply;
    },token,input,inventory),{message:'uncertain'});
    assert.equal(posts,1);
}
console.log('PASS Google discovery, pagination, validation, duplicate and partial guards, explicit writes, redaction and uncertain outcomes');
