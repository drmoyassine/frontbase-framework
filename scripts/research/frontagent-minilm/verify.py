"""Check the copied stock path against 3.0B.1. Reject wrong rows and invalidated choices."""

from measure import coverage, refsets, bank, blind, read, mask, lib, stock_sha, digest
from policy import classify
from regress import load
import os, sys
from pathlib import Path


def check_stock():
    saved = Path.cwd()
    refs = refsets[:-1] + [read(coverage / "cards.json")]
    for folder, names in [
        ("dev", ["challenge"]),
        ("regress", ["transfer", "checkset"]),
        ("final", ["fresh"]),
    ]:
        keys = sum((bank(name) for name in names), [])
        saved_rows = load(folder, "stock")
        try:
            os.chdir(coverage)
            predicted = classify(refs, blind(keys))[0]
        finally:
            os.chdir(saved)
        delta = max(
            abs(float(x["missing"]) - y["missing"]) for x, y in zip(saved_rows, predicted, strict=True)
        )
        assert all(
            (x["pick"], x["rank"]) == (y["pick"], "|".join(y["rank"]))
            for x, y in zip(saved_rows, predicted)
        )
        print(folder, len(keys), "identical stock decisions and rankings, largest score delta", delta)
    assert digest((lib.p / "mini.onnx").read_bytes()) == stock_sha
    print("minimum free MiB", lib.low)


if __name__ == "__main__":
    check_stock()
