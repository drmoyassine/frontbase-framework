import relay from './relay.mjs';
import { recovery } from './recovery.mjs';
export default {
  ...relay,
  fetch(request,env,ctx) {
    return recovery(request,env,()=>relay.fetch(request,env,ctx));
  },
};
