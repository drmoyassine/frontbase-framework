import {createGoogleReportRelay} from '../../../packages/backend/src/google-report-relay.js';
import {createProviderOAuthRelay} from '../../../packages/backend/src/provider-oauth-relay.js';
import {sqlOAuthRelayVault,sqlOAuthNativeClaims,sqlOAuthNativeReceiver,sqlOAuthReceiverRegistration} from '../../../packages/backend/src/provider-oauth-relay-store.js';
import {relayTargetPolicy,publicNativeRelayTargetPolicy} from '../../../packages/backend/src/provider-oauth-relay-target.js';
import {providerOAuthClients} from '../../../packages/backend/src/provider-oauth-config.js';
import {createSecretCipher} from '../../../packages/backend/src/db/secret-cipher.js';
import {createVercelNativeIntegration} from '../../../packages/backend/src/vercel-native-integration.js';
import {createSetupOwnerIdentityRelay} from '../../../packages/backend/src/setup-owner-identity.js';
import {claimNativeInstallation} from '../../cf-full/src/native-claim.js';
import {d1RunnerFromBinding} from '../../../packages/edge-infra/src/providers/runners.js';
interface Env {DB:any;FRONTBASE_RELAY_SECRET:string;FRONTBASE_PUBLIC_ORIGIN:string;FRONTBASE_RELAY_POLICY:string;[key:string]:unknown;}
let instance:Promise<any>|undefined;
async function service(env:Env){
    if(!env.FRONTBASE_RELAY_SECRET||env.FRONTBASE_RELAY_SECRET.length<32)throw Error('relay_secret_required');
    const runner=d1RunnerFromBinding(env.DB),vault=await sqlOAuthRelayVault(runner);
    await runner.exec('CREATE TABLE IF NOT EXISTS _frontbase_oauth_relay_rate (key TEXT PRIMARY KEY, window INTEGER NOT NULL, count INTEGER NOT NULL)');
    const permit=async(request:Request)=>{
        const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(env.FRONTBASE_RELAY_SECRET+':'+(request.headers.get('cf-connecting-ip')??'unknown')))),b=>b.toString(16).padStart(2,'0')).join(''),stamp=Date.now();
        await runner.exec('DELETE FROM _frontbase_oauth_relay_rate WHERE window < ?',[stamp-600000]);
        const rows=await runner.query('INSERT INTO _frontbase_oauth_relay_rate (key,window,count) SELECT ?,?,1 WHERE (SELECT COUNT(*) FROM _frontbase_oauth_relay_rate) < 1024 ON CONFLICT(key) DO UPDATE SET count = CASE WHEN _frontbase_oauth_relay_rate.window < ? THEN 1 ELSE _frontbase_oauth_relay_rate.count + 1 END, window = CASE WHEN _frontbase_oauth_relay_rate.window < ? THEN excluded.window ELSE _frontbase_oauth_relay_rate.window END RETURNING count',[key,stamp,stamp-60000,stamp-60000]);
        return rows.length===1&&Number(rows[0]!.count)<=30;
    };
    const mode=env.FRONTBASE_RELAY_MODE??'private';if(mode!=='private'&&mode!=='public-native')throw Error('invalid_relay_mode');
    const transport=(input:RequestInfo|URL,init?:RequestInit)=>fetch(input,init);
    const policy=mode==='public-native'?publicNativeRelayTargetPolicy(transport,await sqlOAuthNativeReceiver(runner)):relayTargetPolicy(JSON.parse(env.FRONTBASE_RELAY_POLICY),transport);
    const notices=mode==='public-native'?{privacy:env.FRONTBASE_RELAY_PRIVACY,terms:env.FRONTBASE_RELAY_TERMS}:undefined;
    if(notices&&(typeof notices.privacy!=='string'||typeof notices.terms!=='string'))throw Error('relay_notices_required');
    const clients=providerOAuthClients(env,env.FRONTBASE_PUBLIC_ORIGIN);
    if(mode==='public-native'&&(!clients.cloudflare||!clients.cloudflare.scopes.length||!clients.vercel||!clients.vercel.clientSecret||!clients.vercel.integrationSlug))throw Error('relay_clients_required');
    const cipher=await createSecretCipher(env.FRONTBASE_RELAY_SECRET),claimInstallation=await sqlOAuthNativeClaims(runner,Date.now,mode==='public-native'?100000:1024);
    const app=createProviderOAuthRelay({origin:env.FRONTBASE_PUBLIC_ORIGIN,clients,cipher,vault,...(notices?{notices:notices as {privacy:string;terms:string}}:{}),claimInstallation,...(mode==='public-native'?{registerReceiver:await sqlOAuthReceiverRegistration(runner)}:{}),fetch:transport,...policy});
    const native=mode==='public-native'&&clients.vercel?createVercelNativeIntegration({origin:env.FRONTBASE_PUBLIC_ORIGIN,client:clients.vercel,cipher,vault,fetch:transport,verify:policy.verify,claimInstallation,onRefusal:reason=>console.warn('frontbase_native_vercel_refusal:'+reason),establish:(context,authorization)=>claimNativeInstallation(context,authorization,transport)}):undefined;
    const ownerClient=env.FRONTBASE_VERCEL_OWNER_CLIENT_ID,ownerSecret=env.FRONTBASE_VERCEL_OWNER_CLIENT_SECRET;
    if(ownerSecret!==undefined&&(typeof ownerSecret!=='string'||typeof ownerClient!=='string'))throw Error('incomplete_setup_owner_client');
    const identity=typeof ownerClient==='string'?createSetupOwnerIdentityRelay({origin:env.FRONTBASE_PUBLIC_ORIGIN,clientId:ownerClient,...(typeof ownerSecret==='string'?{clientSecret:ownerSecret}:{}),cipher,vault,fetch:transport,admit:policy.admit,verifyReceiver:await sqlOAuthNativeReceiver(runner)}):undefined;
    // Optional and independent of provider-native enrollment. Invalid Google
    // configuration disables these routes without breaking the other providers.
    const google=async(request:Request,env:Env)=>{
        const clientId=env.FRONTBASE_GOOGLE_REPORT_CLIENT_ID,clientSecret=env.FRONTBASE_GOOGLE_REPORT_CLIENT_SECRET;
        const receivers=env.FRONTBASE_GOOGLE_REPORT_RECEIVERS;
        try{
            if(typeof clientId==='string'&&typeof clientSecret==='string'&&typeof receivers==='string'&&receivers.length<=131072){
                const registrations=JSON.parse(receivers);
                if(!Array.isArray(registrations)||registrations.some(value=>value?.secret===env.FRONTBASE_RELAY_SECRET))
                    throw Error('google_relay_config_invalid');
                const service=createGoogleReportRelay({origin:env.FRONTBASE_PUBLIC_ORIGIN,clientId,clientSecret,
                    cipher:await createSecretCipher(env.FRONTBASE_RELAY_SECRET+':google-report:v1'),
                    vault,receivers:registrations,fetch:transport});
                return await service.fetch(request);
            }
        }catch{/* Never echo configuration or credential errors. */}
        return Response.json({error:'google_relay_unavailable'},{status:503,headers:{'cache-control':'no-store','referrer-policy':'no-referrer'}});
    };
    return {app,vault,permit,native,identity,google};
}
export default {
    async fetch(request:Request,env:Env){try{const url=new URL(request.url);if(env.FRONTBASE_RELAY_MODE==='public-native'&&request.method==='GET'&&url.origin===env.FRONTBASE_PUBLIC_ORIGIN&&(url.pathname==='/privacy'||url.pathname==='/terms')){const notice=url.pathname==='/privacy'?env.FRONTBASE_RELAY_PRIVACY:env.FRONTBASE_RELAY_TERMS;if(typeof notice==='string'&&notice.length>=80&&notice.length<=8192)return new Response(notice,{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});}const running=await (instance??=service(env));if((request.method==='POST'||url.pathname==='/connect'||url.pathname==='/setup-owner/vercel'||url.pathname==='/api/provider-oauth/vercel/callback'&&running.native?.accepts(request))&&!await running.permit(request))return Response.json({error:'rate_limited'},{status:429,headers:{'cache-control':'no-store'}});if(url.pathname.startsWith('/google-report/'))return running.google(request,env);if(url.pathname.startsWith('/setup-owner/'))return running.identity?running.identity.fetch(request):Response.json({available:false,error:'setup_identity_unconfigured'},{status:url.pathname==='/setup-owner/vercel/status'?200:409,headers:{'cache-control':'no-store'}});return running.native?.accepts(request)?running.native.app.fetch(request):running.app.fetch(request);}catch{instance=undefined;return Response.json({error:'relay_unavailable'},{status:503,headers:{'cache-control':'no-store'}});}},
    async scheduled(_event:unknown,env:Env,ctx:{waitUntil(p:Promise<unknown>):void}){ctx.waitUntil(service(env).then(s=>s.vault.purge()));},
};
