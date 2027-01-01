import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createProviderOAuth, oauthCallbackScript} from '../dist/provider-oauth.js';

const origin='https://localhost';
const app=createProviderOAuth({origin,clients:{}});
const code=await (await app.request(origin+'/api/provider-oauth/callback.js')).text();
assert.equal(code,oauthCallbackScript(false));
for(const ticket of [false,true]){
 const script=ticket?oauthCallbackScript(true,{},undefined,true):code;
 for(const [status,error,expected] of [
  [403,'relay_refused',/10 minutes/],[409,'oauth_account_changed',/credentials changed/],
  [409,'oauth_account_mismatch',/original account/],[409,'oauth_already_connected',/Reconnect account/],
  [403,'oauth_operator_required',/Sign in/],[502,'private-response',/could not be confirmed/],
  [200,null,/^$/],[0,null,/network/],[200,'unsafe',/could not be confirmed/],
  [null,'access_denied',/declined/],[null,null,/missing/]
 ]){
  const el={textContent:'',after(){}};
  let sent=0,returned='',scrubbed=false;
  const query=status===null?(error?'?error='+error:''):'?code=private-code&ticket=private-ticket&state=private-state';
  await vm.runInNewContext(script,{
   URL,history:{replaceState(){scrubbed=true}},
   location:{origin,href:origin+'/api/provider-oauth/cloudflare/callback'+query,replace(path){returned=path}},
   document:{getElementById:()=>el,createElement:()=>({after(){}})},
   fetch:async path=>{
    assert.ok(scrubbed);
    assert.equal(path,'/api/provider-oauth/cloudflare/'+(ticket?'relay-finish':'finish'));
    sent++;
    if(!status)throw Error('private-response');
    return Response.json({error,returnPath:error==='unsafe'?'//other.example/':'/ok'},{status});
   }
  });
  assert.equal(sent,status===null?0:1);
  assert.ok(scrubbed);
  assert.match(el.textContent,expected);
  assert.doesNotMatch(el.textContent,/private-/);
  assert.equal(returned,status===200&&!error?'/ok':'');
 }
}
console.log('22 OAuth callback scenarios passed');
