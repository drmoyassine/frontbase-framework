import {execFileSync} from 'node:child_process';
import {writeFileSync,readFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const root=process.argv[2],ctx=join(root,'tree'),tar=join(root,'source.tar');
const run=(bin,...args)=>execFileSync(bin,args,{encoding:'utf8',windowsHide:true,maxBuffer:16e6}).trim();
const name='fb-p13-restart-261221',tag=name+':local';
assert.equal(run('docker','context','show'),'desktop-linux');
assert.equal(run('docker','image','ls','--format','{{.ID}}',tag),'');
assert.equal(run('git','rev-parse','131b12c8^'),run('git','rev-parse','122676d0'));
mkdirSync(ctx);
run('git','archive','-o',tar,'131b12c8');
run('tar','-xf',tar,'-C',ctx);
for(const f of ['packages/backend/src/db/migrations.ts','packages/edge-infra/src/providers/types.ts','packages/edge-infra/src/providers/runners.ts']){
 writeFileSync(join(ctx,'old-'+f.split('/').pop()),execFileSync('git',['show','122676d0:'+f]));
}
const f=join(ctx,'Dockerfile');
const docker=readFileSync(f,'utf8').replace('FROM node:22-slim AS manifests','FROM node:22-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS manifests')
.replace('FROM manifests AS runtime-deps', [
'FROM build AS before',
'COPY old-migrations.ts packages/backend/src/db/migrations.ts',
'COPY old-types.ts packages/edge-infra/src/providers/types.ts',
'COPY old-runners.ts packages/edge-infra/src/providers/runners.ts',
'RUN pnpm --filter @frontbase/edge-infra --filter @frontbase/backend build && node examples/cf-full/build.mjs --target docker',
'FROM manifests AS runtime-deps'].join('\n'))
.replace('USER node',[
'COPY --from=before /app/examples/cf-full/dist/node.mjs ./examples/cf-full/dist/imports.mjs',
'COPY --from=before /app/packages/edge-infra/dist/providers/runners.js ./packages/edge-infra/dist/providers/before.js',
'USER node'].join('\n'));
assert(docker.includes('COPY --from=before')&&docker.includes('AS before'));
writeFileSync(f,docker);
for(const args of [['buildx','create','--name',name,'--driver','docker-container','--bootstrap'],['buildx','build','--platform','linux/amd64','--builder',name,'--progress=plain','--load','--provenance=false','-t',tag,ctx]]){
 execFileSync('docker',args,{windowsHide:true,stdio:'inherit'});
}
console.log(run('docker','image','inspect',tag,'--format','{{.Id}}'));
