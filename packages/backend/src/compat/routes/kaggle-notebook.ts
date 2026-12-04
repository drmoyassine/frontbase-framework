import { kaggleBridge } from './kaggle-bridge.js';
/** Private Kaggle script. Only a deployment-scoped heartbeat capability enters the source. */
export function kaggleNotebook(callback: string, capability: string, file: string, minutes: number): string {
    return `import hashlib, os, re, secrets, signal, subprocess, tempfile, threading, time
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

def heartbeat():
    response = requests.post(CALLBACK, headers=AUTH, json=phase.copy(), timeout=8, allow_redirects=False)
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

def run(args):
    p = launch(args)
    while p.poll() is None:
        check()
        time.sleep(1)
    check()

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
        rev = "a274a3948fa5c917d54a3f28fe8af74bca513688"
        run(["git", "init", "-q", "llama"])
        run(["git", "-C", "llama", "fetch", "--depth=1", "https://github.com/ggml-org/llama.cpp.git", rev])
        run(["git", "-C", "llama", "checkout", "--detach", rev])
        run(["cmake", "-S", "llama", "-B", "build", "-DGGML_CUDA=ON", "-DCMAKE_CUDA_ARCHITECTURES=75", "-DLLAMA_BUILD_TESTS=OFF"])
        run(["cmake", "--build", "build", "--target", "llama-server", "-j2"])
        key = secrets.token_urlsafe(36)
        server = launch(["build/bin/llama-server", "-m", str(candidates[0]), "-ngl", "99", "-c", "4096", "--no-webui", "--host", "127.0.0.1", "--port", "8080", "--alias", "model"],
                        env={**os.environ, "LLAMA_API_KEY": key})
        start_bridge()
        tunnel_bin = work / "cloudflared"
        url = "https://github.com/cloudflare/cloudflared/releases/download/2026.12.0/cloudflared-linux-amd64"
        with requests.get(url, stream=True, timeout=30) as response, tunnel_bin.open("wb") as out:
            response.raise_for_status()
            digest = hashlib.sha256()
            for block in response.iter_content(1 << 20):
                check()
                out.write(block)
                digest.update(block)
        if digest.hexdigest() != "55a73f40dfac9bee4a3bde83d8e8ff9364ba35816c4921adca949dc4fb9ba3ef":
            raise RuntimeError("Unexpected tunnel binary checksum")
        tunnel_bin.chmod(0o700)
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
        phase = {"phase": "ready", "endpoint": base, "key": key, "transport": "jobs-v1"}
        while not stop.wait(2):
            if server.poll() is not None or tunnel.poll() is not None:
                raise RuntimeError("Inference session ended unexpectedly")
    except InterruptedError:
        pass
    except Exception:
        phase = {"phase": "failed"}
        raise
    finally:
        stop.set()
        watcher.join(timeout=10)
        for proc in reversed(processes):
            if proc.poll() is None:
                os.killpg(proc.pid, signal.SIGKILL)
        if phase["phase"] != "failed":
            phase = {"phase": "stopped"}
        heartbeat()
`;
}
