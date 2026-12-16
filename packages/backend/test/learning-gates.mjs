import {learningBank} from './learning-cases.mjs';
for(const name of (process.argv.includes('--pilot')?['pilot']:['pilot','first','replay']))await learningBank(name);
