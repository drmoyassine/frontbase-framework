// Short transfer probe with alternate targets and language.
export const probe=[
 ['What is meant by a page title?', 'name|heading|describ|content|title',false],
 ['How would you define a style ID?', 'unique|identif|reference|code|label',false],
 ['What does the term engine ID mean?', 'unique|identif|reference|code|label',false],
 ['Please explain a page title in everyday words.', 'name|heading|describ|content|title',false],
 ['Show me my page title.', 'page|identifier|id\\b',true],
 ['Find a style by ID please.', 'style|identifier|id\\b',true],
 ['Get the page title.', 'page|identifier|id\\b',true],
 ['Look up an engine by ID.', 'engine|identifier|id\\b',true],
].map(([q,key,missing],i)=>({id:'probe'+i,split:'probe',q,key,action:missing?'ask':'answer',
  group:missing?'missing':'direct',scope:'all',args:{},source:''}));
