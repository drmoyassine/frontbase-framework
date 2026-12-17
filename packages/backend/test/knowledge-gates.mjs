import {knowledgeCases} from './knowledge-cases.mjs';
for (const name of process.argv.includes('--pilot')?['pilot']:['first','replay']) await knowledgeCases(name);
