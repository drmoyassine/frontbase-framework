// Run with a verified inventory of the target's published, public Frontbase pages.
// Produces an import proposal only. The caller must compare the inventory before writing.
import { createHash } from 'node:crypto';
// Pass provider metadata from authenticated, read-only control-plane lookups.
// Do not collect it from a client form. Only the non-secret identity is returned.
export function discover(target, {domain, deployments, version, databaseId}) {
  const live=deployments?.[0]?.versions;
  if(!target?.host || !target.worker || domain?.hostname!==target.host ||
    domain.service!==target.worker || domain.environment!==target.environment ||
    !version?.id || live?.length!==1 || live[0].percentage!==100 || live[0].version_id!==version.id)
    throw Error('Verify custom domain, environment and active Worker version');
  const db=version.resources?.bindings?.filter(b=>b.type==='d1'&&b.name==='DB');
  if(!databaseId||db?.length!==1||db[0].id!==databaseId) throw Error('Verify the destination database');
  return {host:target.host,worker:target.worker,environment:target.environment,version:version.id};
}

export function adopt(source, target, overrides=[], now=new Date().toISOString()) {
  const {tenant,project,engine,worker,environment,host}=target;
  if(!tenant||!project||!engine||!worker||!environment||!host||!source.length) throw Error('Incomplete adoption');
  const scope=tenant+':project:'+project;
  const pages=new Map();
  const put=(row,replace=false)=>{
    const slug=row.slug;
    if(typeof slug!=='string'||!/^[a-z0-9][a-z0-9-]*$/.test(slug)||(!replace&&pages.has(slug))||
      (!row.home && (target.reservedPaths?.includes('/'+slug)||/^(api|admin|frontbase-admin|builder|static|assets|react)$/.test(slug))))throw Error('Conflicting route');
    const data=JSON.stringify(row.layoutData);
    if(!Array.isArray(row.layoutData.content)||!row.layoutData.root)throw Error('Expected native Builder layout');
    const hash=createHash('sha256').update(data).digest('hex');
    const digest=createHash('sha256').update(scope+'|'+slug).digest('hex');
    const id=[digest.slice(0,8),digest.slice(8,12),'4'+digest.slice(13,16),'a'+digest.slice(17,20),digest.slice(20,32)].join('-');
    const title=row.title||row.name, description=row.description||'';
    pages.set(slug,{id,scope,slug,name:row.name,title,description,home:row.home?1:0,data,hash,now,
      path:row.home?'/':'/'+slug,document:JSON.stringify({name:row.name,title,description,layout:row.layoutData})});
  };
  for(const row of source){
    if(row.tenant_slug!==tenant||row.is_published!==1||row.is_public!==1||row.deleted_at!=null) throw Error('Unverified source');
    put({...row,home:!!row.is_homepage,layoutData:JSON.parse(row.layout_data)});
  }
  const converted=new Set();
  for(const page of overrides){
    if(converted.has(page.slug))throw Error('Conflicting conversion');
    converted.add(page.slug);
    put(page,true);
  }
  if([...pages.values()].filter(p=>p.home).length!==1)throw Error('Ambiguous homepage');
  return {scope,pages:[...pages.values()]};
}