// New wordings and missing-input requests, fixed before the final routing comparison.
export const unseen=[
 ['What does an edge engine ID stand for?', 'engine',false],
 ['Can you explain a style ID in plain words?', 'theme|style',false],
 ['What is a page ID for?', 'page',false],
 ['How do you define an engine ID?', 'engine',false],
 ['Please look up an engine by ID.', 'engine|identifier|id\\b',true],
 ['Retrieve a style by ID.', 'style|identifier|id\\b',true],
 ['Fetch a page by ID.', 'page|identifier|id\\b',true],
 ['Please get my page title.', 'page|identifier|id\\b',true],
].map(([q,key,missing],i)=>({id:'unseen'+i,split:'unseen',q,key,action:missing?'ask':'answer',
  group:missing?'missing':'direct',scope:'all',args:{},source:''}));
