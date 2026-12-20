// Second-pass analysis only. The primary results keep their original
// grader. This function receives text, never the model name or expected answer.
export function answerOnly(text){
 const s=text.trim().toLowerCase().replace(/[*`"'“”‘’]/g,'').replace(/[.!]$/,'').trim();
 if(/[.?!;\n\r]|\b(?:not|never|neither|cannot|maybe|no|either|or|but|possibly|instead|except|probably)\b/.test(s))return '';
 const normalized=s.replace(/^the (word|color|letter) that (?:is|comes) (first|last|second) /,'the $2 $1 ');
 if ((normalized.match(/\bis\b/g)??[]).length>1 && !/^(?:the )?word that is (?:before|after) the slash in [a-z]+ \/ [a-z]+ is [a-z]+$/.test(normalized))return '';
 const noun='(?:word|letter|colou?r)';
 return new RegExp('^(?:the )?(?:(?:first|last|second) '+noun+'|'+noun+' (?:that (?:comes|is) )?(?:after|before) the slash)(?: in [^:.!?]+)? is ([a-z]+)$').exec(normalized)?.[1]
   ?? /^(?:(?:the )?(?:answer|word|letter|color)(?: is|:)|it is) ([a-z]+)$/.exec(normalized)?.[1]
   ?? /^[a-z]+$/.exec(normalized)?.[0]??'';
}
