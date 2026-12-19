"""Retry a single interrupted job after memory pressure has cleared."""

import sys, os, subprocess, ctypes, time


def free():
    if os.name != "nt":
        return os.sysconf("SC_AVPHYS_PAGES") * os.sysconf("SC_PAGE_SIZE") // 1048576
    b = (ctypes.c_uint64 * 8)()
    b[0] = 64
    assert ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(b))
    return b[2] // 1048576


for spec in sys.argv[1:]:
    for attempt in range(4):
        for _ in range(60):
            if free() >= 2770:
                break
            time.sleep(4)
        else:
            raise SystemExit("waiting for at least 2770 MiB free")
        print(spec, "free MiB", free(), flush=True)
        p = subprocess.run(
            [sys.executable, "-B", "-u", *spec.split(":")],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
        print(p.stdout, flush=True)
        if not p.returncode:
            break
        if "RAM guard" not in p.stdout and "need 2650" not in p.stdout:
            sys.exit(p.returncode)
        time.sleep(6)
    else:
        raise SystemExit("memory pressure")
