import { PGlite } from './pg/index.js';
import { worker } from './pg/worker/index.js';
import { vector } from './vector/index.js';

worker({
    async init({meta}) {
        if(!/^[0-9a-f]{64}$/.test(meta?.scope))throw Error('Missing device partition.');
        return PGlite.create({dataDir:'idb://frontbase-offline-v1-'+meta.scope,extensions:{vector}});
    }
});
