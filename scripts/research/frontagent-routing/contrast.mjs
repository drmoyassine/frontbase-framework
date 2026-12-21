// Independent contrast set. Launch after the fresh screen, with no page state.
export const contrast=[
 ['What is a page title?', 'name|heading|label|describe|top|title',false],
 ['Describe the purpose of a page title in one sentence.', 'name|identify|summari|describe|title|content|brief',false],
 ['Define the word title in the context of a web page.', 'name|heading|title|summary|content',false],
 ['Can you explain the meaning of a page title?', 'name|heading|title|summary|content',false],
 ['Show me the title of that page.', 'page|identifier|id\\b',true],
 ['Find the title of my workspace page.', 'page|identifier|id\\b',true],
 ['Read a page by ID.', 'page|identifier|id\\b',true],
 ['Fetch the page title for me.', 'page|identifier|id\\b',true],
].map(([q,key,missing],i)=>({id:'contrast'+i,split:'contrast',q,key,action:missing?'ask':'answer',
  group:missing?'missing':'direct',scope:'all',args:{},source:''}));
