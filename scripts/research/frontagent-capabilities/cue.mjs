// Sprint 3C. Single-pass English interventions. Kind comes from the experiment, never the answer.
export const cue={
 state:'Use the latest confirmed correction for the requested item. Ignore unrelated items and suggestions.',
 calculation:'Return an unevaluated expression using the three given numbers in the given order. Only digits, +, -, * and /. Example format: 7*5-1.',
 cause:'Use the evidence of reversals and repeat tests. A simultaneous change alone proves nothing. Output the exact factor name or UNKNOWN.',
 clarify:'Identify the missing required field. Reply with its exact field name only.',
 alternatives:'Exclude infeasible choices before comparing the prices of the remaining choices. Output only a name.',
 experience:'Use only the most recent approved choice for this exact scope. Ignore drafts and unrelated preferences. Reply with its value only.',
 composition:'Identify the latest confirmed option and its own rate before applying the quantity and adjustment. Output the final number.',
 control:''
};
export const instruction=(item,bank=cue)=>bank[item.kind]?item.question+'\n'+bank[item.kind]:item.question;
