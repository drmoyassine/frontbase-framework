// Share the isolated launcher, changing only the callback for the generation probe.
import {registerHooks} from 'node:module';
const entry=new URL('launch.mjs',import.meta.url).href;
registerHooks({load(url,ctx,next){
 const o=next(url,ctx);
 if(url!==entry)return o;
 const source=String(o.source).replace("new URL('extra.mjs'","new URL('direct.mjs'");
 return {...o,source};
}});
await import(entry);
