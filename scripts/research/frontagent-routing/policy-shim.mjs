import {pathToFileURL} from 'node:url';export const {isolate}=await import(pathToFileURL((process.env.SOURCE_ROOT??process.cwd())+'/scripts/frontagent-selection-policy.mjs'));
export const {parseRead}=await import(pathToFileURL((process.env.SOURCE_ROOT??process.cwd())+'/packages/console/src/components/agent/system1Requests.ts'));
