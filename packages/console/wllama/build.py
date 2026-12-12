"""Rebuild the paired CPU artifacts outside normal Node, Worker and Docker builds."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
import json
import os
import shutil
import subprocess
import tempfile
import urllib.request

HERE = Path(__file__).resolve().parent
LLAMA_URL = "https://codeload.github.com/ggml-org/llama.cpp/tar.gz/0b51bb2"
LLAMA_SHA = "4511cb94e832f5794051c6ce50ede1e6721a5345c37c4579cfe110f623e3c5f0"
WLLAMA = HERE.parent / "node_modules/@wllama/wllama"


def run(cwd, *command):
    subprocess.run(command, cwd=cwd, check=True)


def prepare(root, archive):
    if json.loads((WLLAMA / "package.json").read_bytes())["version"] != "4.0.0":
        raise RuntimeError("Install the lockfile's @wllama/wllama 4.0.0 before building")
    src = root / "src"
    llama = src / "llama.cpp"
    llama.mkdir(parents=True)
    for name in ["src", "cpp", "scripts"]:
        shutil.copytree(WLLAMA / name, src / name)
    for name in ["CMakeLists.txt", "package.json", "LICENCE"]:
        shutil.copyfile(WLLAMA / name, src / name)
    if not archive:
        archive = root / "llama.tar.gz"
        urllib.request.urlretrieve(LLAMA_URL, archive)
    if sha256(archive.read_bytes()).hexdigest() != LLAMA_SHA:
        raise RuntimeError("Unexpected llama.cpp source digest")
    run(llama, "tar", "-xf", archive.resolve(), "--strip-components", "1")
    run(llama, "git", "apply", "--no-index", HERE / "llama-0b51bb2.patch")
    run(src, "git", "apply", "--no-index", HERE / "wllama-4.0.0.patch")
    run(src, "node", "cpp/generate_glue_prototype.js")
    return src


def main():
    cli = ArgumentParser()
    cli.add_argument("--archive", type=Path, help="Local copy of the pinned llama.cpp archive")
    cli.add_argument("--prepare-only", action="store_true", help="Verify inputs and patch a temporary source tree")
    args = cli.parse_args()
    root = Path(tempfile.mkdtemp(prefix="fb-wllama-"))
    print(f"Native build directory: {root}", flush=True)
    src = prepare(root, args.archive)
    if args.prepare_only:
        return
    sdk = Path(os.environ["EMSDK"]) / "upstream/emscripten"
    if (sdk / "emscripten-version.txt").read_text().strip().strip('"') != "4.0.20":
        raise RuntimeError("Activate emsdk 4.0.20")
    os.environ.setdefault("EMCC_CORES", "2")
    os.environ.setdefault("BINARYEN_CORES", "2")
    run(root, os.environ.get("EMSDK_PYTHON", "python"), sdk / "emcmake.py", "cmake",
        "-S", "src", "-B", "out", "-G", "Ninja", "-DEMSCRIPTEN_SYSTEM_PROCESSOR=wasm",
        "-DLLAMA_WASM_MEM64=OFF", "-DGGML_RPC=ON", "-DGGML_WEBGPU=OFF", "-DGGML_CCACHE=OFF",
        "-DCMAKE_BUILD_TYPE=Release", "-DLLAMA_BUILD_NUMBER=12637", "-DLLAMA_BUILD_TESTS=OFF",
        "-DLLAMA_BUILD_EXAMPLES=OFF", "-DLLAMA_BUILD_TOOLS=OFF", "-DLLAMA_BUILD_SERVER=OFF",
        "-DLLAMA_BUILD_COMMON=OFF", "-DBUILD_SHARED_LIBS=OFF")
    run(root, "cmake", "--build", "out", "--target", "wllama", "--parallel", "2")
    run(src, "node", "scripts/pack_wasm.js", root / "out/wllama.wasm", root / "wllama.wasm")
    run(root, "node", HERE / "build-bridge.mjs", src)
    shutil.copyfile(root / "wllama.wasm", HERE / "wllama.wasm")


if __name__ == "__main__":
    main()
