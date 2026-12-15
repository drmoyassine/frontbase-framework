import {it,expect,vi} from 'vitest';
import {registerScreenCheck,type PageTools} from './screenCheck';

it('restricts a temporary WebMCP diagnostic to the approved section',async()=>{
    const registerTool=vi.fn<PageTools['registerTool']>();
    let screen='settings';
    expect(()=>registerScreenCheck({registerTool},'unknown',()=>screen)).toThrow();
    const control=registerScreenCheck({registerTool},screen,()=>screen);
    const [tool,options]=registerTool.mock.calls[0];
    expect(options.signal).toBe(control.signal);
    expect(Object.keys(JSON.parse(await tool.execute({}))).sort()).toEqual(['height','horizontalOverflow','screen','width']);
    screen='data-studio';
    await expect(tool.execute({})).rejects.toThrow();
    expect(control.signal.aborted).toBe(true);
    screen='settings';
    await expect(tool.execute({})).rejects.toThrow();
});
