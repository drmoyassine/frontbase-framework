"""Public, pinned byte ranges only. No credentials or model code."""
from pathlib import Path
import urllib.request as u, json, struct, hashlib, time
if not __debug__:raise RuntimeError('Re-enable assertions for pinned downloads')
src='https://huggingface.co/Qwen/Qwen3.5-0.8B/resolve/2fc06364715b967f1860aea9cf38778875588b17/model.safetensors-00001-of-00001.safetensors'
git='https://raw.githubusercontent.com/RikiyaT/lm_understand-logs/main/exp8_math/runs/p50c/edit/'
def get(a,b):
    for i in range(3):
        try:
            request=u.Request(src+f'?location={a}-{b}',headers={'Range':f'bytes={a}-{b}'})
            with u.urlopen(request,timeout=40) as res:
                assert res.status==206 and res.headers['Content-Range'].startswith(f'bytes {a}-{b}/'),res.status
                data=res.read(b-a+2)
                assert len(data)==b-a+1
                return data
        except Exception as e:
            print(str(e)[:110],flush=True)
            time.sleep(2)
    raise RuntimeError('range failed')
pins={'manifest.json':'83185c1db46e3dafb34af645f8c5ce033c09cc99d4512b9e1b8e3aba9d269225','edit.npz':'e92a92aafd1f1068b4fd94aa0fbe081ba3ddea2047ee7bcac7161d861be299e7'}
for name,sha in pins.items():
    data=Path(name).read_bytes() if Path(name).exists() else u.urlopen(git+name,timeout=30).read(4000000)
    assert hashlib.sha256(data).hexdigest()==sha
    if not Path(name).exists(): Path(name).write_bytes(data)
data=get(0,499999)
n=struct.unpack_from('<Q',data)[0]
assert n+8<=len(data)
idx=json.loads(data[8:8+n])
for layer in (15,19,12,13,14):
    suffix='mlp.down_proj.weight' if layer in (15,19) else 'linear_attn.A_log'
    entry=idx[f'model.language_model.layers.{layer}.{suffix}']
    a,b=entry['data_offsets']
    print(layer,entry,flush=True)
    assert 0<b-a<=7340032
    w=get(n+8+a,n+7+b)
    print('sha',hashlib.sha256(w).hexdigest(),flush=True)
    Path('bf'+str(layer)+'.bin').write_bytes(w)

for file,link,digest in [
    ('math500.raw','https://huggingface.co/datasets/HuggingFaceH4/MATH-500/resolve/main/test.jsonl','35dc41080a3680858b27fa7e0533d2d547825316fc5dafe5d316f4ccc5a06132'),
    ('gsm8k.raw','https://raw.githubusercontent.com/openai/grade-school-math/master/grade_school_math/data/test.jsonl','3730d312f6e3440559ace48831e51066acaca737f6eabec99bccb9e4b3c39d14')]:
    dest=Path(file)
    with (dest.open('rb') if dest.exists() else u.urlopen(link,timeout=50)) as srcfile:
        bank=srcfile.read(4000000)
    assert hashlib.sha256(bank).hexdigest()==digest
    if not dest.exists(): dest.write_bytes(bank)
