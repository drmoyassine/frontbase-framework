import { kaggleBridge } from './kaggle-bridge.js';
/** Private Kaggle script. Only a deployment-scoped heartbeat capability enters the source. */
export function kaggleNotebook(callback: string, capability: string, file: string, minutes: number): string {
    return `import hashlib, os, re, secrets, signal, subprocess, tarfile, tempfile, threading, time
from pathlib import Path
import requests
${kaggleBridge}

CALLBACK = ${JSON.stringify(callback)}
AUTH = {"Authorization": "Bearer " + ${JSON.stringify(capability)}}
FILE = ${JSON.stringify(file)}
work = Path(tempfile.mkdtemp())
os.chdir(work)
processes = []
stop = threading.Event()
phase = {"phase": "starting"}
session_deadline = time.monotonic() + ${minutes * 60}

from collections import deque
events = deque(maxlen=80)
event_lock = threading.Lock()

def note(event):
    with event_lock:
        events.append({"at": int(time.time() * 1000), "event": event})

def read_server_log(pipe):
    for line in pipe:
        text = line.lower()
        if "model loaded" in text or "server is listening" in text:
            note("Model loaded")
        elif "post /v1/chat/completions" in text:
            note("Inference completed" if " 200" in text else "Inference error")

note("Starting notebook")
def heartbeat():
    with event_lock:
        payload = {**phase, "events": list(events)}
    response = requests.post(CALLBACK, headers=AUTH, json=payload, timeout=8, allow_redirects=False)
    response.raise_for_status()
    return response.json()["stop"]

def monitor():
    last = time.monotonic()
    while not stop.wait(8):
        if time.monotonic() >= session_deadline:
            stop.set()
            return
        try:
            if heartbeat():
                stop.set()
            last = time.monotonic()
        except requests.RequestException:
            if time.monotonic() - last > 90:
                stop.set()

def launch(args, **kwargs):
    proc = subprocess.Popen(args, start_new_session=True, **kwargs)
    processes.append(proc)
    return proc

def check():
    if stop.is_set():
        raise InterruptedError()
    if any(p.poll() not in (None, 0) for p in processes):
        raise RuntimeError("A runtime process failed")

def download(url, path, expected):
    digest = hashlib.sha256()
    with requests.get(url, stream=True, timeout=(15, 60)) as response, path.open("wb") as out:
        response.raise_for_status()
        for block in response.iter_content(1 << 20):
            check()
            out.write(block)
            digest.update(block)
    if digest.hexdigest() != expected:
        raise RuntimeError("Unexpected download checksum for " + path.name)

def cuda_server():
    release = "b13000"
    root = work / "runtime"
    root.mkdir()
    for prefix, expected in [
        ("llama", "3e3a493a2fd0457285b2e33d1dd6d2f04f348e1518bdad491144993ea01ece28"),
        ("cudart-llama", "3ead9dc8ccddc31ef2018fac595f0d973cb8bc4ae95b9cccc4bea0295e15e6e8"),
    ]:
        name = prefix + "-" + release + "-bin-ubuntu-cuda-12.8-x64.tar.gz"
        archive = work / name
        print("Installing " + name, flush=True)
        download("https://github.com/ggml-org/llama.cpp/releases/download/" + release + "/" + name, archive, expected)
        with tarfile.open(archive) as package:
            package.extractall(root, filter="data")
        archive.unlink()
    binary, = root.rglob("llama-server")
    dirs = sorted({str(p.parent) for p in root.rglob("*.so*")})
    env = {**os.environ, "LD_LIBRARY_PATH": os.pathsep.join([*dirs, os.environ.get("LD_LIBRARY_PATH", "")])}
    devices = subprocess.run([str(binary), "--list-devices"], env=env, capture_output=True, text=True, timeout=60, check=True)
    if not re.search(r"CUDA[0-9]+:", devices.stdout + devices.stderr):
        raise RuntimeError("llama-server could not detect a CUDA device")
    return str(binary), env

if heartbeat():
    phase = {"phase": "stopped"}
    heartbeat()
else:
    watcher = threading.Thread(target=monitor, daemon=True)
    watcher.start()
    try:
        candidates = [p for p in Path("/kaggle/input").rglob(Path(FILE).name) if p.as_posix().endswith("/" + FILE)]
        if len(candidates) != 1:
            raise ValueError("Expected one matching GGUF file in the mounted model")
        note("Installing runtime")
        binary, env = cuda_server()
        note("CUDA device detected")
        note("Loading model")
        key = secrets.token_urlsafe(36)
        server = launch([binary, "-m", str(candidates[0]), "-ngl", "99", "-c", "4096", "--no-webui", "--host", "127.0.0.1", "--port", "8080", "--alias", "model"],
                        env={**env, "LLAMA_API_KEY": key}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
        threading.Thread(target=read_server_log, args=(server.stdout,), daemon=True).start()
        start_bridge()
        tunnel_bin = work / "cloudflared"
        url = "https://github.com/cloudflare/cloudflared/releases/download/2026.12.0/cloudflared-linux-amd64"
        download(url, tunnel_bin, "55a73f40dfac9bee4a3bde83d8e8ff9364ba35816c4921adca949dc4fb9ba3ef")
        tunnel_bin.chmod(0o700)
        note("Waiting for tunnel")
        with open("tunnel.log", "w") as log:
            tunnel = launch([str(tunnel_bin), "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:8081"], stderr=log, stdout=log)
        deadline = time.monotonic() + 360
        while time.monotonic() < deadline:
            check()
            match = re.search(r"https://[a-z0-9-]+[.]trycloudflare[.]com", Path("tunnel.log").read_text())
            if match:
                base = match.group() + "/v1"
                payload = {"model": "model", "messages": [{"role": "user", "content": "Hi"}], "max_tokens": 1, "stream": True}
                try:
                    path = base + "/jobs"
                    denied = requests.post(path, json=payload, timeout=10, allow_redirects=False)
                    if denied.ok:
                        raise RuntimeError("Inference endpoint allows unauthenticated requests")
                    if denied.status_code == 401:
                        headers = {"Authorization": "Bearer " + key}
                        result = requests.post(path, headers=headers, json=payload, timeout=8, allow_redirects=False)
                        if result.status_code == 201:
                            job = path + "/" + str(uuid.UUID(result.json()["id"]))
                            output = bytearray()
                            valid = ended = False
                            try:
                                while not ended and time.monotonic() < deadline:
                                    check()
                                    page = requests.post(job + "/poll", headers=headers, timeout=8, allow_redirects=False)
                                    page.raise_for_status()
                                    for part in page.json()["parts"]:
                                        if "status" in part:
                                            valid = part["status"] == 200 and part["sse"]
                                        if "data" in part:
                                            output.extend(base64.b64decode(part["data"]))
                                        ended = ended or part.get("done") or part.get("error")
                                    if len(output) > 65536:
                                        break
                            finally:
                                if not ended:
                                    requests.post(job + "/cancel", headers=headers, timeout=8, allow_redirects=False)
                            if valid and ended and b"data: [DONE]" in output:
                                break
                except requests.RequestException:
                    pass
            time.sleep(3)
        else:
            raise RuntimeError("Public inference readiness timed out")
        note("Endpoint ready")
        phase = {"phase": "ready", "endpoint": base, "key": key, "transport": "jobs-v1"}
        while not stop.wait(2):
            if server.poll() is not None or tunnel.poll() is not None:
                raise RuntimeError("Inference session ended unexpectedly")
    except InterruptedError:
        pass
    except Exception:
        note("Notebook failed")
        phase = {"phase": "failed"}
        raise
    finally:
        stop.set()
        watcher.join(timeout=10)
        for proc in reversed(processes):
            if proc.poll() is None:
                os.killpg(proc.pid, signal.SIGKILL)
        if phase["phase"] != "failed":
            note("Notebook stopped")
            phase = {"phase": "stopped"}
        heartbeat()
`;
}
