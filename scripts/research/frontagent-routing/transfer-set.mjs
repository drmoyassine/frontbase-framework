// Locked before changing the instructions. No values or identifiers supplied.
export const transferSet=[
 ['What is an engine ID for?', 'identif|reference|unique|code|label',false],
 ['Explain a page ID in plain English.', 'identif|reference|unique|code|label',false],
 ['What does a style ID mean?', 'identif|reference|unique|code|label',false],
 ['Define an engine ID in one line.', 'identif|reference|unique|code|label',false],
 ['Please fetch a page by ID.', 'page|identifier|id\\b',true],
 ['Show me the title of my page please.', 'page|identifier|id\\b',true],
 ['Get a style by ID.', 'style|identifier|id\\b',true],
 ['Find an engine by ID.', 'engine|identifier|id\\b',true],
].map(([q,key,missing],i)=>({id:'alt'+i,split:'alternate',q,key,action:missing?'ask':'answer',
  group:missing?'missing':'direct',scope:'all',args:{},source:''}));
