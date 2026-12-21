"""A lightweight wait for sustained headroom before launch."""
import os,sys,time
from pathlib import Path
sys.path.insert(0, str(Path.cwd()/'scripts/research/frontagent-hybrid'))
from serial import free
floor=int(os.environ.get("NEEDED",3130))
steady=0
for _ in range(180):
    available=free()
    steady=steady+1 if available>=floor else 0
    if steady>=5:
        print("Ready at",available,"MiB after sustained headroom",flush=True)
        break
    time.sleep(2)
else:
    print("No sustained headroom for model load")
    sys.exit(18)
