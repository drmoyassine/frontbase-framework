// Sprint 3E. The route sees the question before the test driver checks the answer.
import {readFileSync} from 'node:fs';
import {train,normal} from '../frontagent-calibration/controller.mjs';
import {pilot} from '../frontagent-calibration/bank.mjs';
import {tuning} from '../frontagent-calibration/tuning.mjs';
import {revised} from '../frontagent-calibration/revised.mjs';
import {prepare} from '../frontagent-calibration/context.mjs';
import {routeWorkspaceTurn} from '../../../packages/agent/dist/control-plane/index.js';
const traces=JSON.parse(readFileSync(new URL('../frontagent-calibration/results.json',import.meta.url),'utf8'));
export async function planner(registry){
    const fit=train(await prepare([...pilot,...tuning]),traces.filter(t=>t.model==='horizon'&&/^(pilot|tune)/.test(t.id)));
    return async(query,ms)=>{
        const valid=()=>true;
        const base=await routeWorkspaceTurn({query,profile:registry.profile,tools:registry.tools,
            scope:'lab',current:valid,signal:AbortSignal.timeout(2000),read(){throw Error('Unexpected read');}});
        return revised({query,host:{smart:true,arithmetic:true,valid},base},fit,{...normal,availableMs:ms});
    };
}
