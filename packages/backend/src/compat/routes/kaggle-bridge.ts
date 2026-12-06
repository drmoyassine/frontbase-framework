/** Runs inside the private Kaggle script. HTTP polls carry bounded batches of
 * raw llama-server bytes so the Quick Tunnel never needs to transport SSE. */
export const kaggleBridge = String.raw`
import base64, hmac, json, queue, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

class Completion:
    def __init__(self):
        self.parts = queue.Queue(maxsize=16)
        self.closed = threading.Event()
        self.last_poll = time.monotonic()

    def publish(self, item):
        while not self.closed.is_set() and time.monotonic() - self.last_poll < 45:
            try:
                self.parts.put(item, timeout=1)
                return
            except queue.Full:
                pass
        raise InterruptedError()

    def generate(self, body):
        try:
            with requests.post("http://127.0.0.1:8080/v1/chat/completions",
                               headers={"Authorization": "Bearer " + key, "Content-Type": "application/json"},
                               data=body, stream=True, timeout=(5, 120), allow_redirects=False) as result:
                self.publish({"status": result.status_code, "sse": result.headers.get("Content-Type", "").startswith("text/event-stream")})
                for part in result.iter_content(chunk_size=8192):
                    if part:
                        self.publish({"data": base64.b64encode(part).decode("ascii")})
                self.publish({"done": True})
        except InterruptedError:
            pass
        except Exception:
            if not self.closed.is_set():
                try:
                    self.publish({"error": True})
                except InterruptedError:
                    pass

        finally:
            slots.release()

jobs = {}
jobs_lock = threading.Lock()
slots = threading.BoundedSemaphore(8)

class Bridge(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, status, value):
        payload = json.dumps(value).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        if not hmac.compare_digest(self.headers.get("Authorization", "").encode(), ("Bearer " + key).encode()):
            return self.reply(401, {})
        with jobs_lock:
            for ident, old in list(jobs.items()):
                if time.monotonic() - old.last_poll > 45:
                    old.closed.set()
                    del jobs[ident]
        if self.path == "/v1/jobs":
            length = self.headers.get("Content-Length", "")
            if not length.isdigit() or not 0 < int(length) <= 1048576:
                return self.reply(413, {})
            self.connection.settimeout(8)
            body = self.rfile.read(int(length))
            ident = str(uuid.uuid4())
            with jobs_lock:
                if len(jobs) >= 8 or not slots.acquire(blocking=False):
                    return self.reply(429, {})
                job = jobs[ident] = Completion()
            threading.Thread(target=job.generate, args=(body,), daemon=True).start()
            return self.reply(201, {"id": ident})
        match = re.fullmatch(r"/v1/jobs/([0-9a-f-]{36})/(poll|cancel)", self.path)
        if not match:
            return self.reply(404, {})
        ident, operation = match.groups()
        with jobs_lock:
            job = jobs.get(ident)
            if job:
                job.last_poll = time.monotonic()
                if operation == "cancel":
                    job.closed.set()
                    del jobs[ident]
        if not job:
            return self.reply(404, {})
        if operation == "cancel":
            return self.reply(200, {})
        parts = []
        try:
            parts.append(job.parts.get(timeout=3))
            until = time.monotonic() + 0.15
            while len(parts) < 16 and not ("done" in parts[-1] or "error" in parts[-1]):
                parts.append(job.parts.get(timeout=max(0, until - time.monotonic())))
        except queue.Empty:
            pass
        if any("done" in p or "error" in p for p in parts):
            with jobs_lock:
                jobs.pop(ident, None)
        self.reply(200, {"parts": parts})

def start_bridge():
    httpd = ThreadingHTTPServer(("127.0.0.1", 8081), Bridge)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
`;
