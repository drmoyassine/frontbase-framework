// Typed operand binding, independent of any application-specific record names.
import {bind} from './binding.mjs';
export function withRoles(input,route){
 const first=bind(input,route);
 const s=input.text.toLowerCase();
 if(s.includes('@')){
   if(first.op==='rename'&&route.order.includes('title')&&/^(which|what)\b/.test(s)&&/\btitle\b/.test(s)&&!s.includes('"'))
     return {input,op:'title'};
   return first;
 }
 const pair=s.match(/\b\d+\b/g);
 if(pair?.length!==2||s.includes('"'))return first;
 const [a,b]=pair;
 let op=first.op,reverse=false;
 if(/\b(?:subtract|deduct|remove|take)\b.*\bfrom\b/.test(s)||
    /\b(?:spending|spend|spent|sold|lost|used|removed|giving|gave|used up)\s+\d+[^.]*\b(?:of|from|out of)\b[^.]*\d+/.test(s)||
    /\b\d+\s+(?:less than|subtracted from|fewer than)\s+\d+/.test(s)){
   op='subtract';reverse=true;
 }else if(/\b(divide|divided by|quotient)\b/.test(s)){
   op='divide';reverse=/\bdivide\s+\d+\s+into\s+\d+\b/.test(s);
 }else if(/\b(multiplied by|multiply|times|product of)\b/.test(s))op='multiply';
 else if(/\b(minus|difference between|reduced by|subtract|deduct|dropped out|decrease)\b/.test(s))op='subtract';
 else if(/\b(earned|gained|increased by|plus|added|deposited)\b/.test(s)&&!/\b(each|apiece|per)\b/.test(s))op='add';
 else return first;
 const checked=bind(input,{...route,pick:op});
 if(checked.op==='ask')return checked;
 return reverse?{input:{...input,text:b+' and '+a},op}:checked;
}
