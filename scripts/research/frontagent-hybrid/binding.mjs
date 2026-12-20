// Research-only typed preflight for English, explicit two-operand requests.
const measures=[
  [/\b(price|cost|fee|bill|value|charge|fare|profit|revenue|money|dollars?|euros?)\b/i, /[$£€]|\b(priced|paid|spent|costs?|dollars?|euros?|pounds sterling|coins?|USD|GBP|EUR)\b/i],
  [/\b(weight|weigh|mass|heavy|kilograms?|grams?|pounds?)\b/i, /\b(weighs?|weighed|kilograms?|grams?|pounds?|ounces?|kg|lbs?|tonnes?)\b/i],
  [/\b(time|duration|minutes?|hours?|seconds?|days?)\b/i, /\b(minutes?|hours?|seconds?|days?|secs?|mins?|hrs?)\b/i],
  [/\b(distance|length|metres?|miles?|km|feet)\b/i, /\b(km|miles?|metres?|meters?|cm|feet)\b/i],
  [/\b(capacity|volume|litres?|liters?|gallons?)\b/i, /\b(litres?|liters?|gallons?|ml)\b/i]
];
export function bind(input,route){
 const text=input.text,choice=route.pick,leaf=choice.match(/^done(Count|Total)$/);
 if(leaf&&/\b(?:not|never|haven't|hasn't|aren't|isn't)\s+(?:(?:yet|been|already|marked)\s+)*(?:completed|finished|done|closed|resolved|settled)\b/i.test(text))return {input,op:'open'+leaf[1]};
 if(route.order.includes('pages')&&/^(?:(?:please )?(?:show|list|display|enumerate|give|find|fetch)(?: me)? )?(?:(?:the|my|all|our|workspace|available|current) )+pages[.!?]?$/i.test(text))return {input,op:'pages'};
 if(!['add','subtract','multiply','divide'].includes(choice))return {input,op:choice};
 const clauses=text.trim().split(/[.!;]\s+/);
 const goal=clauses.pop(),facts=clauses.join(' ');
 if(facts&&measures.some(([wanted,supplied])=>wanted.test(goal)&&!supplied.test(facts)))return {input,op:'ask'};
 // Preserve the original request. Reorder only an explicit total that follows a group count.
 if(choice==='divide'){
   const matches=Array.from(text.matchAll(/\b\d+\b/g));
   if(matches.length===2&&/\b(?:in total|altogether|overall)\b/i.test(text.slice(matches[1].index))&&/\bper\b/i.test(goal))
     return {input:{...input,text:matches[1][0]+' / '+matches[0][0]},op:choice};
 }
 return {input,op:choice};
}
