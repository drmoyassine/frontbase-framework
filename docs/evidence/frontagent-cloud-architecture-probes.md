# Cloud Workspace Agent architecture probes

1 January 2027 · Local checks for the [architectural review](../plans/frontagent-cloud-architecture-review.md). No live accounts, model downloads, inference, public tools, provider calls or site changes. These measurements describe the reviewed worktree. They do not certify production.

## Method

The review checkout was `codex/cloud-public-launch-review` at `b268fe87` with the existing uncommitted Copilot experiment. The backend and agent probes used its existing built modules under Node 26.7.0. The dashboard and Copilot tests used the local source. Compared the relevant source against [main at e1fb1380](https://github.com/drmoyassine/frontbase-framework/tree/e1fb1380281a58cdca834ea8b57815e13d24071e). No fresh framework build or signed-in deployment test was performed. For a clean reproduction first install locked dependencies and build on the corresponding revision. Run the snippets as Node ES modules via stdin in the indicated directory. The test fixture logs observed behavior so that the results should change as Cloud is connected.

## A. Edition, project and user boundaries

An in-memory migration, synthetic signed sessions, one default project per tenant and one extra project. The second project's viewer is a tenant editor. The other tenant's owner requests the first tenant's extra project. A binding increments a counter and throws if invoked. Headers and paths match the API. The test observes the generic chat path even in self-host mode as a control. Self-hosted Workspace chat normally selects the device or the separate harness endpoint.

| Caller | Settings | Model list | Profile | Skills | MCP servers | Chat with messages array | Chat with message string |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Self-host owner, non-root | 200 | 200 | 200 | 200 | 200 | 200 empty | 200 echo |
| Cloud owner, default | 200 | 404 | 404 | 200 | 200 | 200 empty | 200 echo |
| Cloud owner, extra project | 200 | 404 | 404 | 200 | 200 | 200 empty | 200 echo |
| Cloud viewer, extra project | 200 | 403 | 403 | 200 | 403 | 403 | 403 |
| Other tenant owner, extra project | 404 | 404 | 404 | 404 | 404 | 404 | 404 |
| Signed out | 401 | 401 | 401 | 401 | 401 | 401 | 401 |

The viewer assignment succeeded (200). The binding saw zero invocations. The non-root self-host model list was empty. A privileged middleware denial can precede route lookup. A 403 therefore says nothing about handler registration. A successful listing establishes no ability to execute a tool.

The owner then saved a temperature of 0.36 using `scope: "user"` on the default Cloud project. The PUT returned 200. The prior value was 0.7 for all four reads.

| Reader | After update |
| --- | ---: |
| Same owner, same project | 0.36 |
| Different administrator, same project | 0.36 |
| Same owner, other project | 0.7 |
| Different tenant, default project | 0.7 |

This reproduces a user preference collision within one project. It does not measure production data exposure, prompt visibility or model behavior. [Settings route](../../packages/backend/src/api/routes/agent.ts) and [legacy store](../../packages/backend/src/api/agent-revisions.ts) explain the shared key.

<details>
<summary>Reproduce from packages/backend with node --input-type=module</summary>

```js
import {sqliteRunner,issueSession,createResolvePrincipal} from '@frontbase/edge-infra';
import {createApiApp,migrateUp} from './dist/index.js';
import {TenantStore} from './dist/db/tenants.js';
import {UserStore} from './dist/db/users.js';
const db=sqliteRunner(':memory:');await migrateUp(db);
const now=()=>new Date().toISOString(), secret=crypto.randomUUID()+crypto.randomUUID();
const tenantStore=new TenantStore(db),users=t=>new UserStore(db,t);
for(const t of ['atlas','beta'])await tenantStore.createTenant(t,t,now());
let calls=0;
const deps={makeRunner:async()=>db,now,sessionSecret:secret,userStoreFor:users,
resolvePrincipal:createResolvePrincipal({jwtSecret:secret,jwtCookie:'frontbase_session'}),
workspaceAI:{model:'fixture',hosted:true,async run(){calls++;throw Error('No inference allowed')}},
externalFetch:async()=>{throw Error('No network')}};
const cloud=await createApiApp({...deps,cloudMode:true}),self=await createApiApp({...deps,cloudMode:false});
async function actor(tenant,role){
 const email=role+'@'+tenant+'.test';
 const {id}=await users(tenant).createUser({email,role,passwordHash:'test',now:now()});
 const jwt=await issueSession({sub:id,email,role,tenant_slug:tenant,session_version:0},secret,Math.floor(Date.now()/1000));
 return {id,cookie:'frontbase_session='+jwt};
}
const owner=await actor('atlas','owner'),editor=await actor('atlas','editor'),other=await actor('beta','owner');
const req=(app,user,path,body,project)=>app.fetch(new Request('https://example.test'+path,{method:body?'POST':'GET',
headers:{cookie:user?.cookie??'',origin:'https://example.test','content-type':'application/json',...(project?{'X-Project-Id':project}:{})},
body:JSON.stringify(body)}));
await db.exec('INSERT INTO settings (tenant_slug,key,value,updated_at) VALUES (?,?,?,?)',['atlas','_limits',JSON.stringify({projects:2}),now()]);
const first=await req(cloud,owner,'/api/projects',{name:'Other project'});if(!first.ok)throw Error('setup '+first.status);
const project=(await first.json()).project.id;
const grant=await req(cloud,owner,'/api/projects/'+project+'/members',{user_id:editor.id,role:'viewer'});
console.log('Project viewer assigned',grant.status);
for (const [label,app,u,p] of [['self',self,owner],['cloud',cloud,owner],['cloud-project',cloud,owner,project],['cloud-viewer',cloud,editor,project],['other-tenant',cloud,other,project],['anonymous',cloud,null]]){
 const out={};
 for (const path of ['/api/agent/settings','/api/edge-workspace-models','/api/edge-workspace-models/profile','/api/agent-skills','/api/mcp-servers']){
 const r=await req(app,u,path,undefined,p);out[path]=r.status;
 if(r.ok&&path==='/api/edge-workspace-models')out.sources=(await r.json()).sources.map(s=>s.provider);
 }
 for(const [name,b] of [['array',{profile_slug:'workspace-agent',use_type:'workspace',messages:[{role:'user',content:'fixture'}]}],['single',{message:'fixture'}]]){
 const r=await req(app,u,'/api/agent/chat',b,p);
 const response=await r.text();out[name]=[r.status,response.includes('"content":""')?'empty':response.includes('"content":"fixture"')?'echo':'other'];
 }
 console.log(label,JSON.stringify(out));
}
console.log('Binding invocations',calls);const peer=await actor('atlas','admin');
const readPrefs=async(u,p)=>{const r=await req(cloud,u,'/api/agent/settings',undefined,p);return r.ok?(await r.json()).settings.general.temperature:r.status};
const before=await req(cloud,owner,'/api/agent/settings');
const {settings}=await before.json();
console.log('temperatures before',await readPrefs(owner),await readPrefs(peer),await readPrefs(owner,project),await readPrefs(other));
settings.general.temperature=0.36;
const wrote=await cloud.fetch(new Request('https://example.test/api/agent/settings',{method:'PUT',headers:{cookie:owner.cookie,origin:'https://example.test','content-type':'application/json','X-Project-Id':'default'},body:JSON.stringify({...settings,scope:'user'})}));
console.log('user preference update',wrote.status,'temperatures after',await readPrefs(owner),await readPrefs(peer),await readPrefs(owner,project),await readPrefs(other));
await db.close?.()
```

</details>

## B. WebMCP producer and consumer compatibility

Chrome 159.0.8154.113, isolated headless context with experimental WebMCP flags. Every page request was fulfilled locally. The test registers controlled same-origin tools on synthetic pages, checks the names exposed by the native API and passes the exact URL to the built [connectScreenInspector](../../packages/agent/src/control-plane/screen-inspector.ts). No action was invoked. The fixture uses the real inspector and native registration API, with simulated publishers. It does not exercise application authorization, the complete editor, or a live Chrome DevTools MCP server.

| Path | Registered capabilities | Inspector outcome |
| --- | --- | --- |
| `/frontbase-admin/ai-agents` | read + show Tools | Connected. Read returned ai-agents, 1280 × 720, overflow false. |
| `/frontbase-admin/ai-agents` | read | Refused |
| `/admin/ai-agents` | read + show Tools | Refused |
| `/admin/pages` | read | Refused |
| `/admin/builder/fixture` | read | Refused |

The positive control and two single-variable changes separate the route restriction from the requirement for the editor action. The last two synthetic URLs are boundary examples. All refusals were at connection time. The existing narrow policy behaved as written. Changing the app to register a write or reveal action to make an inspector connect would expand the grant.

<details>
<summary>Reproduce from the repository root with node --input-type=module, installed Chrome and the repository Playwright dependency</summary>

```js
import {createRequire} from 'node:module';
import {connectScreenInspector} from './packages/agent/dist/control-plane/index.js';
const {chromium}=createRequire(process.cwd()+'/examples/cf-full/package.json')('@playwright/test');
const browser=await chromium.launch({channel:'chrome',args:['--enable-blink-features=WebMCP,WebMCPTesting']});
try{
 const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',r=>r.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Fixture</title>'}));
 const page=await context.newPage();console.log('Version',browser.version());
 for(const [path,action] of [['/frontbase-admin/ai-agents',true],['/frontbase-admin/ai-agents',false],['/admin/ai-agents',true],['/admin/pages',false],['/admin/builder/fixture',false]]){
  await page.goto('https://review.test'+path);
  const names=await page.evaluate(async action=>{
   const api=document.modelContext;
   if(!api?.registerTool||!api?.getTools)return 'unsupported';
   const add=(name,response)=>api.registerTool({name,description:name,inputSchema:{type:'object',properties:{},additionalProperties:false},execute:async()=>JSON.stringify(response)},{signal:new AbortController().signal});
   await add('frontbase_screen_check',{screen:location.pathname.split('/').at(-1),width:innerWidth,height:innerHeight,horizontalOverflow:false});
   if(action)await add('frontbase_show_tools',{toolsOpen:true});
   return (await api.getTools()).map(x=>x.name);
  },action);
  try{
   const h=await page.evaluateHandle(connectScreenInspector,page.url());
   console.log(path,names,'CONNECTED',await h.evaluate(s=>s.listCapabilities()));
   console.log('check',await h.evaluate(s=>s.check()));
   await h.evaluate(s=>s.close());await h.dispose();
  }catch(e){console.log(path,names,e.message.split('\n')[0]);}
 }
}finally{await browser.close()}
```

</details>

## C. Existing regression suites

All three backend programs exited successfully in sequence. Five console suites passed **60/60** in a single test worker. These cover separate pieces of the system. No test in this group establishes a signed-in Cloud Builder turn through a real model and authorized project tool.

```powershell
node packages/backend/test/cloud-projects.mjs
node packages/backend/test/workspace-agent-profiles.mjs
node packages/backend/test/workspace-models.mjs
pnpm.cmd --dir packages/console exec vitest run src/components/agent/screenCheck.test.ts src/components/agent/ScreenCheckControl.test.tsx src/components/agent/Copilot.test.tsx src/components/agent/GlobalAgentChat.test.tsx src/components/dashboard/AgentsDashboard.test.tsx --maxWorkers=1 --no-file-parallelism
```

The backend fixture logged a warning about missing write metadata in the generic kernel. [Workspace-specific server turns](../../packages/agent/src/workspace-turn.ts) return a review proposal for writes and the [workspace route](../../packages/backend/src/api/routes/workspace-agent-profile.ts) independently checks approval. Preserve both and assert zero dispatch before approval when adding new callers. The warning alone proves neither a bypass nor coverage of all tool packs. The console emitted React test warnings, router deprecations and an interrupted-stream diagnostic during recovery coverage. No failure was suppressed.
