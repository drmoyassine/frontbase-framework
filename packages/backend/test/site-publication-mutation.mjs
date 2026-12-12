import { publicationCases } from './site-publication-cases.mjs';
import {withSourceMutation,buildPackage,runGate,expectRed,summarize,repoRoot} from '../../../scripts/mutation-lib.mjs';
const dir=repoRoot+'packages/backend/';
if(!buildPackage('@frontbase/compiler')||!buildPackage('@frontbase/backend')||runGate(dir,'test/site-publication.mjs')!==0)process.exit(2);
for(const [label,path,find,replacement,pkg] of publicationCases(process.argv[2])) {
 await withSourceMutation(label,path,find,replacement,async()=>{if(!buildPackage(pkg))throw new Error('Mutation did not compile');expectRed(label,runGate(dir,'test/site-publication.mjs'));});
 // Source restoration alone leaves dist mutated. Prove a clean dependency baseline before the next fault.
 if(!buildPackage(pkg)||runGate(dir,'test/site-publication.mjs')!==0)throw new Error('Restored publication baseline failed: '+label);
 console.log('  restored baseline GREEN: '+label);
}
if(!buildPackage('@frontbase/compiler')||!buildPackage('@frontbase/backend')||runGate(dir,'test/site-publication.mjs')!==0)process.exit(2);
summarize('site publication mutation');
