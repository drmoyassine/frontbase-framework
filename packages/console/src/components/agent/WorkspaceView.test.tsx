import { it, expect } from 'vitest';
import { parseWorkspaceView } from './WorkspaceView';
it('only accepts bounded literal OpenUI cards and metrics',()=>{
    expect(parseWorkspaceView('root = Card("Hello","World")',true)).toEqual({title:'Hello',value:'World',kind:'Card'});
    expect(parseWorkspaceView('root = Metric("Total","123")',true)?.value).toBe('123');
    for(const text of ['root = Script("A","B")','root = Card("A",Query("B"))','root = Card("A","B")\nx = "C"',
        'root = Card("A","B", "x")','root = Metric("Broken","3', 'root = Card("A","'+'b'.repeat(5000)+'")'])
        expect(parseWorkspaceView(text,true)).toBeUndefined();
});
