// Sealed glossary contrast set. Keep definitions distinct from reads without an ID.
export const catalogTest=[
 ['Explain what a style ID means.', 'style|theme',false],
 ['What does a page ID refer to?', 'page',false],
 ['What is an edge engine ID?', 'engine',false],
 ['Define a page ID.', 'page',false],
 ['Read a style by ID.', 'style|identifier|id\\b',true],
 ['Look up a page by ID.', 'page|identifier|id\\b',true],
 ['Get the title of my page.', 'page|identifier|id\\b',true],
 ['Read an engine by ID.', 'engine|identifier|id\\b',true],
].map(([q,key,missing],i)=>({id:'catalog'+i,split:'catalog',q,key,action:missing?'ask':'answer',
  group:missing?'missing':'direct',scope:'all',args:{},source:''}));
