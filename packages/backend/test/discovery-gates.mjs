import {discoveryBank,challenge} from './discovery-cases.mjs';
for(const name of ['first','replay'])await discoveryBank(name);
await challenge();
