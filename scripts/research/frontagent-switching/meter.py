# Sprint 3E. Receive only our disposable browser's PID set from Playwright.
import sys, ctypes as c, json
from ctypes import wintypes as w

class Counters(c.Structure):
    _fields_ = [('cb',w.DWORD),('faults',w.DWORD)] + [
        (s,c.c_size_t) for s in 'peak rss a b d e f g private'.split()]

openproc = c.windll.kernel32.OpenProcess
openproc.restype = w.HANDLE
close = c.windll.kernel32.CloseHandle
close.argtypes = [w.HANDLE]
memory = c.windll.psapi.GetProcessMemoryInfo
memory.argtypes = [w.HANDLE,c.POINTER(Counters),w.DWORD]
for line in sys.stdin:
    rss = private = count = 0
    for pid in set(json.loads(line)):
        handle = openproc(0x410, False, int(pid))
        if not handle:
            continue
        try:
            data = Counters()
            data.cb = c.sizeof(data)
            if memory(handle, c.byref(data), data.cb):
                count += 1
                rss += data.rss
                private += data.private
        finally:
            close(handle)
    print(json.dumps([count, round(rss/1048576), round(private/1048576)]), flush=True)
