import json,pathlib,requests,hashlib,time,os
P=pathlib.Path
data=json.load(open('metadata.json'))
for idx,name in [(0,'koar'),(1,'thinking'),(2,'stock')]:
 m=data[idx]
 for f in m['siblings']:
    src=f['rfilename']
    if src not in ('LFM2.5-350M-Thinking-Q4_K_M.gguf','config.json','model.safetensors','tokenizer.json','chat_template.jinja','tokenizer_config.json','README.md'): continue
    dst=P(name+'.gguf' if idx==0 and src.endswith('.gguf') else name+'.'+src)
    sha=f.get('lfs',{}).get('sha256')
    url='https://huggingface.co/'+m['id']+'/resolve/'+m['sha']+'/'+src
    for attempt in range(5):
      try:
        if not dst.exists():
          tmp=dst.with_suffix(dst.suffix+'.partial')
          offset=tmp.stat().st_size if tmp.exists() else 0
          with requests.get(url+'?download=true',stream=True,timeout=60,headers={'Range':f'bytes={offset}-'} if offset else {}) as response:
            if response.status_code not in (200,206):raise RuntimeError(response.status_code)
            with tmp.open('ab' if response.status_code==206 else 'wb') as out:
              for part in response.iter_content(524288):out.write(part)
          assert tmp.stat().st_size==f['size']
          tmp.replace(dst)
        with dst.open('rb') as srcfile:h=hashlib.file_digest(srcfile,'sha256').hexdigest()
        assert dst.stat().st_size==f['size'] and (not sha or h==sha)
        print(dst,h,flush=True)
        break
      except Exception as e:
        print(type(e),str(e)[:100],flush=True)
        if attempt==4:raise RuntimeError(dst) from None
        time.sleep(2)
