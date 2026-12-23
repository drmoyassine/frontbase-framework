#!/bin/sh
set -eu

repo=https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0
model=/models/Qwen3.5-0.8B-Q4_K_M.gguf

verify() {
    printf '%s  %s\n' "$2" "$1" | sha256sum -c --status
}

ensure_model() (
    path=$1
    digest=$2
    if verify "$path" "$digest" 2>/dev/null; then
        exit 0
    fi

    pending=$(mktemp /models/.qwen.XXXXXX)
    trap 'rm -f "$pending"' EXIT
    trap 'exit 1' HUP INT TERM
    curl --fail --show-error --location --silent --proto '=https' --proto-redir '=https' \
        --retry 3 --connect-timeout 15 --max-time 1800 --output "$pending" "$repo/$3"
    verify "$pending" "$digest"
    mv -f "$pending" "$path"
)

ensure_model "$model" bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517 Qwen3.5-0.8B-Q4_K_M.gguf
cache_ram="${FRONTAGENT_CACHE_RAM:-128}"
case "$cache_ram" in
    ''|*[!0-9]*) echo "FRONTAGENT_CACHE_RAM must be a non-negative integer (MiB)." >&2; exit 1 ;;
esac
set -- --model "$model" --alias qwen3.5-0.8b \
    --host 0.0.0.0 --port 8080 --threads "${FRONTAGENT_THREADS:-2}" \
    --ctx-size "${FRONTAGENT_CONTEXT:-4096}" --cache-ram "$cache_ram" --parallel 1 --n-gpu-layers 0 --jinja

if [ "${FRONTAGENT_VISION:-0}" = 1 ]; then
    projector=/models/mmproj-F16.gguf
    ensure_model "$projector" 56e4c6cfe73b0c82e3e82bc518d7591997e61d81f723fc41a586f4fa69ea2453 mmproj-F16.gguf
    set -- "$@" --mmproj "$projector"
fi
exec /app/llama-server "$@"
