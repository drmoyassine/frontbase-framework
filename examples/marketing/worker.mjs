// Bundle with the previously active entry point under legacy.mjs.
import legacy from './legacy.mjs';
import { dispatch } from './managed.mjs';
export default {
  ...legacy,
  fetch(req, env, ctx) {
    return dispatch(req, env, () => legacy.fetch(req,env,ctx));
  },
};
