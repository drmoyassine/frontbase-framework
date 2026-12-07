FROM ghcr.io/ggml-org/llama.cpp:server@sha256:9e7c030bddeb9cbaff272a4998bae7ddc6fb27fe218046d32be994beb87fe167
USER root
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o 10001 -g 10001 /models
COPY --chmod=755 start-frontagent.sh /usr/local/bin/start-frontagent
USER 10001:10001
ENTRYPOINT ["/bin/sh", "/usr/local/bin/start-frontagent"]
