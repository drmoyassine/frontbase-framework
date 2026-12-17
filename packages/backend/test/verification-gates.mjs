import {verificationBank} from './verification-cases.mjs';
for(const name of process.argv.includes('--pilot')?['pilot']:['documents','delivery','support'])await verificationBank(name,{fresh:process.argv.includes('--fresh')});
