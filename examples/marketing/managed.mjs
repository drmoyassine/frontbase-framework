// The only administrative host is the console. Never trust a workspace name,
// user role, preview URL, HTML or deployment identifier supplied by a browser.
import { render, starter, publicPage } from './site.mjs';

const consoleOrigin = 'https://app.frontbase.dev';
const slug = 'frontbase-marketing-home';
const api = '/api/platform-site/';
const json = (data, status = 200) => Response.json(data, { status, headers:{
  'cache-control':'private, no-store', 'x-content-type-options':'nosniff',
}});
const table = 'frontbase_marketing_release_v1';
const deny = () => json({error:'Unavailable'},403);

export function blocks(layout) {
  const rows = layout?.content;
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 32) return;
  const result = [];
  for (const item of rows) {
    if (!['Heading','Text'].includes(item?.type) || typeof item.props?.content !== 'string') return;
    const text = item.props.content.trim();
    if (!text || text.length > (item.type === 'Heading' ? 100 : 680)) return;
    result.push([item.type,text]);
  }
  if (result[0][0] !== 'Heading' || result[1][0] !== 'Text') return;
  return result;
}

async function active(db) {
  return await db.prepare('SELECT id,content FROM '+table+' ORDER BY id DESC LIMIT 1').first()
    ?? {id:0,content:JSON.stringify(starter)};
}

async function manage(req, env, path) {
  if (req.headers.get('X-Project-Id') && req.headers.get('X-Project-Id') !== 'default') return deny();
  if (req.method !== 'GET' && req.method !== 'POST') return deny();
  if (req.method === 'POST' && (req.headers.get('origin') !== consoleOrigin ||
      req.headers.get('content-type')?.split(';')[0] !== 'application/json')) return deny();
  const session = (req.headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('frontbase_session='));
  if (session.length !== 1) return deny();
  const cloud = async (url, body) => {
    const res = await env.CLOUD.fetch(new Request(consoleOrigin+url,{
      method:body?'POST':'GET', headers:{cookie:session[0],origin:consoleOrigin,'content-type':'application/json'},
      body:body ? JSON.stringify(body) : undefined,redirect:'manual',
    }));
    return res.ok ? await res.json() : null;
  };
  const {user} = await cloud('/api/auth/me') ?? {};
  if (!user || user.tenant_slug !== '_root' ||
      !(user.is_master === true && user.role === 'master' || user.role === 'owner')) return deny();
  const db=env.DB;
  const live = await active(db);
  const action=path.slice(api.length);
  const pages = async () => {
    const result=await cloud('/api/pages/');
    if (!Array.isArray(result?.data)) throw Error('Cannot confirm root pages');
    return result.data.find(p=>p.slug===slug);
  };
  if (req.method === 'GET' && action === 'status') {
    const draft=await pages();
    const history=await db.prepare('SELECT id,created,operation FROM '+table+' ORDER BY id DESC LIMIT 12').all();
    return json({worker:'frontbase-site',domain:'frontbase.dev',version:env.SITE_VERSION?.id,
      revision:live.id,legacy:live.content===null,history:history.results,pageId:draft?.id??null});
  }
  if (req.method !== 'POST') return deny();
  const body = await req.json().catch(()=>null);
  if (!body || body.revision !== live.id) return json({error:'The release changed. Refresh and try again.'},409);
  if (action==='open') {
    const page=await pages();
    if(page) return json({id:page.id});
    const content=JSON.parse(live.content??JSON.stringify(starter)).map(([type,content],i)=>({
      id:'marketing-'+i,type,props:type==='Heading'?{content,level:i?'h2':'h1'}:{content},
    }));
    const result=await cloud('/api/pages/',{name:'Frontbase homepage',slug,isPublic:false,layoutData:{root:{},content}});
    return result?.data?.id ? json({id:result.data.id}) : json({error:'Cannot create the private site draft.'},409);
  }
  let value=null;
  if(action==='publish'||action==='preview') {
    const page=await pages();
    if (!page || body.id!==page.id || page.isPublic !== false) return deny();
    const copy = blocks(page.layoutData);
    if(!copy) return json({error:'Start with a heading and a paragraph. Use only headings and text, up to 32 blocks. Headings can have 100 characters and paragraphs 680.'},422);
    value=JSON.stringify(copy);
    if(action==='preview') return json({html:render(copy),updatedAt:page.updatedAt});
    if(!page.updatedAt||page.updatedAt!==body.updatedAt) return json({error:'The page changed. Preview it again.'},409);
  } else if(action==='restore') {
    if(!Number.isSafeInteger(body.id) || body.id<0 || body.id>=live.id) return deny();
    const saved=body.id===0?{content:JSON.stringify(starter)}:await db.prepare('SELECT content FROM '+table+' WHERE id=?').bind(body.id).first();
    if(!saved) return deny();
    value=saved.content;
  } else if(action!=='legacy') return deny();
  const result=await db.prepare('INSERT INTO '+table+' (created,operation,content) SELECT ?,?,? WHERE (SELECT COALESCE(MAX(id),0) FROM '+table+')=?')
    .bind(new Date().toISOString(),action,value,live.id).run();
  if(result.meta.changes!==1) return json({error:'Release changed. Reload before retrying.'},409);
  return json({ok:true});
}

export async function dispatch(req,env,legacy) {
  const url=new URL(req.url);
  if(url.hostname==='app.frontbase.dev'){
    if(url.origin!==consoleOrigin||!url.pathname.startsWith(api)) return deny();
    try{return await manage(req,env,url.pathname)}catch{return json({error:'Management unavailable'},503)}
  }
  if(url.hostname==='www.frontbase.dev') {
    url.host='frontbase.dev';url.protocol='https:';url.port='';
    return Response.redirect(url.href,308);
  }
  if((url.hostname!=='frontbase.dev'&&!/^[a-f0-9]{8}-frontbase-site\.frontbase\.workers\.dev$/.test(url.hostname))||!['GET','HEAD'].includes(req.method)) return legacy();
  if(url.pathname==='/'){
    let state;
    try { state=await active(env.DB); } catch { return legacy(); }
    if(state.content===null) return legacy();
    return publicPage(req,JSON.parse(state.content));
  }
  return publicPage(req) ?? legacy();
}
