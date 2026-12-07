#!/bin/sh
set -eu

model=/models/Qwen3.5-0.8B-Q4_K_M.gguf
sha=bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517
url=https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/Qwen3.5-0.8B-Q4_K_M.gguf
verify() {
    printf '%s  %s\n' "$sha" "$1" | sha256sum -c --status
}

if ! verify "$model" 2>/dev/null; then
    pending=$(mktemp /models/.qwen.XXXXXX)
    trap 'rm -f "$pending"' EXIT
    trap 'exit 1' HUP INT TERM
    curl --fail --show-error --location --silent --proto '=https' --proto-redir '=https' \
        --retry 3 --connect-timeout 15 --max-time 1800 --output "$pending" "$url"
    verify "$pending"
    mv -f "$pending" "$model"
fi

exec /app/llama-server --model "$model" --alias qwen3.5-0.8b \
    --host 0.0.0.0 --port 8080 --threads "${FRONTAGENT_THREADS:-2}" \
    --ctx-size "${FRONTAGENT_CONTEXT:-4096}" --parallel 1 --n-gpu-layers 0 --jinja
