#!/bin/sh
set -eu

projector=
# BEGIN pinned profiles
case "${FRONTAGENT_PROFILE:-qwen}" in
    nano)
        alias=lfm2.5-230m
        model=/models/LFM2.5-230M-Q4_K_M.gguf
        model_url=https://huggingface.co/LiquidAI/LFM2.5-230M-GGUF/resolve/03502067c64ce32ac4fe87b0cec0310a1a13d3e9/LFM2.5-230M-Q4_K_M.gguf
        model_hash=7bbd90384d3deffe4c646ec9643b212802d32d4ce417c90a1ec9282100650062
        ;;
    mini)
        alias=lfm2.5-350m
        model=/models/LFM2.5-350M-Q4_K_M.gguf
        model_url=https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/resolve/657e078c94084481950a2d555a941481f715536b/LFM2.5-350M-Q4_K_M.gguf
        model_hash=7e6f72643caafc9a68256686638c4d7916f2cec76d1df478d4c3ddcd95a6aed4
        ;;
    vision)
        alias=lfm2.5-vl-450m
        model=/models/LFM2.5-VL-450M-Q4_K_M.gguf
        model_url=https://huggingface.co/LiquidAI/LFM2.5-VL-450M-GGUF/resolve/1abed04b6fe71314d8c446a1371c03d7c332266d/LFM2.5-VL-450M-Q4_K_M.gguf
        model_hash=1093f1331319199bbcacdbd7ecc9aa6e5678db6b55073948d0f508be90c8ab68
        projector=/models/mmproj-LFM2.5-VL-450m-Q8_0.gguf
        projector_url=https://huggingface.co/LiquidAI/LFM2.5-VL-450M-GGUF/resolve/1abed04b6fe71314d8c446a1371c03d7c332266d/mmproj-LFM2.5-VL-450m-Q8_0.gguf
        projector_hash=ebfc428baa37efad8bae93864f914b2634a09009f91ad59f974fe1a1565d8561
        ;;
    qwen)
        alias=qwen3.5-0.8b
        model=/models/Qwen3.5-0.8B-Q4_K_M.gguf
        model_url=https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/Qwen3.5-0.8B-Q4_K_M.gguf
        model_hash=bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517
        projector=/models/mmproj-F16.gguf
        projector_url=https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/6ab461498e2023f6e3c1baea90a8f0fe38ab64d0/mmproj-F16.gguf
        projector_hash=56e4c6cfe73b0c82e3e82bc518d7591997e61d81f723fc41a586f4fa69ea2453
        ;;
    *) echo "Unsupported FRONTAGENT_PROFILE" >&2; exit 1 ;;
esac
# END pinned profiles

case "${FRONTAGENT_VISION:-0}" in
    0) ;;
    1) [ -n "$projector" ] || { echo "Selected profile has no projector" >&2; exit 1; } ;;
    *) echo "Invalid FRONTAGENT_VISION" >&2; exit 1 ;;
esac

verify() {
    printf '%s  %s\n' "$2" "$1" | sha256sum -c --status
}

ensure_model() (
    path=$1
    digest=$2
    if verify "$path" "$digest" 2>/dev/null; then
        exit 0
    fi

    [ "${FRONTAGENT_OFFLINE:-0}" != 1 ] || { echo "Missing or corrupt offline media" >&2; exit 1; }
    pending=$(mktemp /models/.agent.XXXXXX)
    trap 'rm -f "$pending"' EXIT
    trap 'exit 1' HUP INT TERM
    curl --fail --show-error --location --silent --proto '=https' --proto-redir '=https' \
        --retry 3 --connect-timeout 15 --max-time 1800 --output "$pending" "$3"
    verify "$pending" "$digest"
    mv -f "$pending" "$path"
)

layers=0
if [ "${FRONTAGENT_GPU_REQUIRED:-0}" = 1 ]; then
    layers=${FRONTAGENT_GPU_LAYERS:-0}
    case "$layers" in
        ''|*[!0-9]*) echo "Invalid GPU layer count" >&2; exit 1 ;;
    esac
    [ "$layers" -gt 0 ] && [ "$layers" -le 256 ] || { echo "Invalid GPU layer count" >&2; exit 1; }
    /app/llama-server --list-devices 2>&1 | grep -q 'CUDA[0-9]' || {
        echo "CUDA unavailable. Restart with the CPU stack before accepting a turn." >&2
        exit 1
    }
fi
ensure_model "$model" "$model_hash" "$model_url"
cache_ram="${FRONTAGENT_CACHE_RAM:-128}"
case "$cache_ram" in
    ''|*[!0-9]*) echo "FRONTAGENT_CACHE_RAM must be a non-negative integer (MiB)." >&2; exit 1 ;;
esac
set -- --model "$model" --alias "$alias" \
    --host 0.0.0.0 --port 8080 --threads "${FRONTAGENT_THREADS:-2}" \
    --ctx-size "${FRONTAGENT_CONTEXT:-4096}" --cache-ram "$cache_ram" --parallel 1 --n-gpu-layers "$layers" --jinja

if [ "${FRONTAGENT_VISION:-0}" = 1 ]; then
    ensure_model "$projector" "$projector_hash" "$projector_url"
    set -- "$@" --mmproj "$projector"
fi
exec /app/llama-server "$@"
