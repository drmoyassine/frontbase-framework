export async function publishedPaths(db, identity) {
  const {host,engine,environment,worker}=identity;
  const {results}=await db.prepare(`SELECT p.path FROM fb_public_pages p
    JOIN fb_project_target t ON t.engine=p.engine AND t.scope=p.scope AND t.host=p.host
    WHERE t.singleton=1 AND t.engine=? AND t.host=? AND t.environment=? AND t.worker=? ORDER BY p.path`)
    .bind(engine,host,environment,worker).all();
  return results.map(r=>r.path);
}

// No draft API, session or configuration arrives from the public request.
export async function readDeployment(db, identity, path) {
  const {host,engine,environment,worker}=identity;
  const row=await db.prepare(`SELECT p.document,p.hash FROM fb_public_pages p
    JOIN fb_project_target t ON t.engine=p.engine AND t.scope=p.scope AND t.host=p.host
    WHERE t.singleton=1 AND t.engine=? AND t.host=? AND t.environment=? AND t.worker=? AND p.path=?`)
    .bind(engine,host,environment,worker,path).first();
  if(!row)return null;
  return {...JSON.parse(row.document),slug:path.slice(1)||'home',hash:row.hash};
}