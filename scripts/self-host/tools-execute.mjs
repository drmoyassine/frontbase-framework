// One child per call. The parent supplies a single reviewed module and installation state over stdin.
const chunks=[];
for await(const c of process.stdin)chunks.push(c);
const {source,body}=JSON.parse(Buffer.concat(chunks).toString());
globalThis.fetch=async()=>{throw Error('offline')};
const worker=(await import('data:text/javascript;base64,'+source)).default;
const result=await worker.fetch(new Request('https://tools.invalid/mcp',{method:'POST',
    headers:{'content-type':'application/json'},body:JSON.stringify(body)}),{});
if(!result.ok)throw Error('mcp_failed');
process.stdout.write(JSON.stringify(await result.json()));
