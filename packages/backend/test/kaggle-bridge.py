"""Exercise the deployed bridge over HTTP with a deliberately paused llama-server fixture."""
import base64
import http.server
import re
import subprocess
import threading
import time
import unittest
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[3]
class BridgeTest(unittest.TestCase):
    def test_incremental_response(self):
        finish = threading.Event()

        class Llama(http.server.BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Transfer-Encoding", "chunked")
                self.end_headers()
                for part in [b"data: first\n\n", b"data: [DONE]\n\n"]:
                    self.wfile.write(b"%x\r\n" % len(part) + part + b"\r\n")
                    self.wfile.flush()
                    finish.wait(8)
                self.wfile.write(b"0\r\n\r\n")

        llama = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Llama)
        self.addCleanup(llama.server_close)
        threading.Thread(target=llama.serve_forever, daemon=True).start()
        self.addCleanup(llama.shutdown)
        source = subprocess.check_output(["node", "--input-type=module", "-e",
            "import {kaggleBridge} from './packages/backend/dist/compat/routes/kaggle-bridge.js'; process.stdout.write(kaggleBridge)"], cwd=ROOT, text=True)
        env = dict(threading=threading, time=time, re=re, key="fixture", requests=requests)
        exec(source.replace("127.0.0.1:8080", "127.0.0.1:" + str(llama.server_port)), env)
        bridge = http.server.ThreadingHTTPServer(("127.0.0.1", 0), env["Bridge"])
        self.addCleanup(bridge.server_close)
        threading.Thread(target=bridge.serve_forever, daemon=True).start()
        self.addCleanup(bridge.shutdown)
        self.addCleanup(finish.set)
        url = "http://127.0.0.1:" + str(bridge.server_port) + "/v1/jobs"
        headers = {"Authorization": "Bearer fixture"}
        self.assertEqual(requests.post(url, json={}, timeout=3).status_code, 401)
        job = requests.post(url, headers=headers, json={"stream": True}, timeout=3).json()["id"]
        def poll():
            return requests.post(url + "/" + job + "/poll", headers=headers, timeout=5).json()["parts"]
        parts = poll()
        while not any("data" in p for p in parts):
            parts.extend(poll())
        self.assertEqual(parts[0], {"status": 200, "sse": True})
        self.assertEqual(base64.b64decode(next(p["data"] for p in parts if "data" in p)), b"data: first\n\n")
        self.assertNotIn({"done": True}, parts)
        finish.set()
        tail = []
        while {"done": True} not in tail:
            tail.extend(poll())
        self.assertEqual(b"".join(base64.b64decode(p["data"]) for p in tail if "data" in p), b"data: [DONE]\n\n")

if __name__ == "__main__":
    unittest.main()

