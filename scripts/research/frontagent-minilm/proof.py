"""Quick checks of retained evidence using the standard library only."""

import io, contextlib, unittest
from unittest.mock import patch
import replay_wsp


class TestReplay(unittest.TestCase):
    def reject(self, stage, change):
        original = replay_wsp.table

        def mutated(name):
            data = original(name)
            if name == stage:
                change(data)
            return data

        with patch.object(replay_wsp, "table", side_effect=mutated), contextlib.redirect_stdout(
            io.StringIO()
        ):
            with self.assertRaises(AssertionError):
                replay_wsp.verify()

    def test_missing(self):
        self.reject("regress", lambda d: d.pop())

    def test_source(self):
        def flip(rows):
            row = next(r for r in rows if r["stock_source"] == "A")
            row["stock_source"] = "B"

        self.reject("final", flip)

    def test_gate(self):
        self.reject("final", lambda d: d[0].update(stock_missing=0 if d[0]["stock"] == "unknown" else 1))

    def test_graph(self):
        self.reject(
            "runs", lambda d: next(r for r in d if r["graph"] == "stock").update(sha256="mismatch")
        )

    def test_low_memory(self):
        self.reject("runs", lambda d: d[0].update(free=1900))


if __name__ == "__main__":
    unittest.main()
