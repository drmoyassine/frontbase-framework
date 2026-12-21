"""Recreate B.8 from the checkout root. By default no weights or browser are needed."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

src = Path(__file__).resolve().parent
hybrid = src.parent / 'frontagent-hybrid'
transfer = src.parent / 'frontagent-transfer'
runs = [('pilot', m) for m in ('literal', 'guided', 'steps', 'analog', 'typed')]
runs += [('transfer', 'typed'), ('fresh', 'typed')]


def run(*args):
    subprocess.run([str(x) for x in args], check=True)


def measure(tmp):
    # The B.6 helper reads argv at import, so import with no queued jobs.
    sys.path.insert(0, str(hybrid))
    saved = sys.argv
    sys.argv = saved[:1]
    from serial import free
    sys.argv = saved
    weights = Path(os.environ['B_MODELS'])/'lfm350.gguf'
    with weights.open('rb') as f:
        assert hashlib.file_digest(f, 'sha256').hexdigest() == '7e6f72643caafc9a68256686638c4d7916f2cec76d1df478d4c3ddcd95a6aed4'
    os.environ.update(WSP_MODELS=str(weights.parent), GOMAXPROCS='2', RAYON_NUM_THREADS='2',
                      OMP_NUM_THREADS='1', OPENBLAS_NUM_THREADS='1', MKL_NUM_THREADS='1')
    run('node', tmp/'materials.mjs', 'pilot', 'dev')
    run(sys.executable, '-B', tmp/'retrieve.py')
    shutil.copy(hybrid/'launch.mjs', tmp)
    for bank, mode in runs + [('paired','guided')]:
        if bank == 'paired':
            run('node', tmp/'score.mjs', 'fresh', 'typed')
            run('node', tmp/'paired.mjs')
        for _ in range(210):
            if free() >= 3650:
                break
            time.sleep(3)
        else:
            raise SystemExit('Waiting for at least 3650 MiB available. No new model loaded.')
        run('node', '--expose-gc', tmp/'launch.mjs', weights, bank, mode)


def main():
    args = argparse.ArgumentParser()
    args.add_argument('--export', type=Path)
    args.add_argument('--measure', action='store_true')
    opts = args.parse_args()
    if not __debug__ or (opts.measure and not opts.export):
        raise SystemExit('Use assertions and supply a new --export directory for live measurements.')
    for line in (src/'freeze.sha256').read_text().splitlines():
        expected, filename = line.split()
        assert hashlib.sha256((src/filename).read_bytes().replace(b'\r\n', b'\n')).hexdigest() == expected, filename
    with tempfile.TemporaryDirectory() as temp:
        tmp = Path(temp)
        if opts.export:
            opts.export.mkdir()
            tmp = opts.export.resolve()
        for file in [*src.glob('*.mjs'), src/'retrieve.py',src/'prepare.py']:
            shutil.copy(file, tmp)
        run(sys.executable, '-B', transfer/'replay.py', '--export', tmp/'reference')
        run(sys.executable, '-B', tmp/'prepare.py')
        run('node', tmp/'fresh.mjs')
        if opts.measure:
            measure(tmp)
        else:
            for f in [src/'matches.json', src/'paired-guided.jsonl', *[src/f'{bank}-{mode}.jsonl' for bank,mode in runs]]:
                shutil.copy(f,tmp)
        for task in [('ceiling',), *runs]:
            print(*task, flush=True)
            run('node', tmp/'score.mjs', *task)
        run('node', tmp/'audit.mjs')
        run('node', tmp/'paired.mjs', '--score')


if __name__ == '__main__':
    main()
