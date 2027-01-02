import assert from 'node:assert/strict';
import {verifyWorkerDashboard} from './verify-dashboard-origin.mjs';

const account='a'.repeat(32),zone='b'.repeat(32),worker='dashboard';
const primary='https://dashboard.example.workers.dev',alias='https://apps.example.org';
const params={account,zone,worker,primary,alias,token:'test-only'};
const route={pattern:alias+'/*',script:worker};
function check({zones={},routes=[route],origin=primary,options={},status=401}={}){
    return verifyWorkerDashboard({...params,...options},async(url,init)=>{
        assert.equal(init.redirect,'error');
        if(!url.startsWith('https://api.cloudflare.com/')){
            assert.equal(init.headers,undefined);
            return Response.json({},{status});
        }
        assert.equal(init.headers.Authorization,'Bearer test-only');
        const result=url.endsWith('/routes')?routes:url.endsWith('/settings')?
            {bindings:[{type:'plain_text',name:'FRONTBASE_PUBLIC_ORIGIN',text:origin}]}:
            {account:{id:account},id:zone,name:'example.org',status:'active',...zones};
        return Response.json({success:true,result});
    });
}
assert.equal(await check(),'FRONTBASE_OAUTH_DASHBOARD_ORIGINS='+alias);
for(const test of [{zones:{status:'pending'}},{zones:{account:{id:zone}}},{zones:{name:'other.org'}},
    {origin:alias},{status:200},{routes:[]},{routes:[{...route,script:'other'}]},
    {routes:[route,{pattern:alias+'/api/*'}]},{routes:[route,{pattern:'*.example.org/*',script:'other'}]},
    {options:{alias:'https://*.example.org'}},{options:{alias:'http://apps.example.org'}},
    {options:{alias:alias+'/path'}},{options:{alias:'https://owner@apps.example.org'}}]){
    await assert.rejects(check(test));
}
console.log('PASS Worker dashboard ownership, route overlap, origin, TLS and token isolation');
