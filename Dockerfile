# syntax=docker/dockerfile:1
# Frontbase application image, with the same Hono engine as the Cloudflare
# Worker. The root Compose stack supplies the optional companion services.
#
# Build context is the REPO ROOT (pnpm workspace; this file sits at the root):
#   docker compose up -d --build
#   docker build -t frontbase-cms .
#
# Self-contained from a clean checkout (git archive / CI / a VPS): the staged
# console + hydration artifacts under examples/cf-full/console-dist/ are
# gitignored build outputs, and `pnpm -r build` below stages them from
# in-repo source (cf-full's build.mjs self-heals a missing stage).
# scripts/docker-gate.mjs runs AFTER the build, verifying the tree the image
# actually ships — the same post-build check scripts/deploy.mjs runs.

# Keep dependency layers independent of source edits. Mirror pnpm-workspace.yaml
# and preserve each manifest's path so pnpm can resolve workspace links.
FROM node:22-slim AS manifests
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY patches ./patches
# pnpm reads the compiler's bin entry while creating workspace CLI links.
COPY --parents packages/*/package.json packages/compiler/bin/frontbase.mjs ./

# ---- build: all packages and examples --------------------------------------
FROM manifests AS build-deps
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
COPY --parents examples/*/package.json ./
RUN pnpm install --frozen-lockfile
RUN test -x packages/backend/node_modules/.bin/frontbase

FROM build-deps AS build
# Keep the launcher permissions set by pnpm when merging the remaining files.
COPY --exclude=packages/compiler/bin/frontbase.mjs . .
# -r runs every workspace package's build (root excluded by default), including
# examples/cf-full's build.mjs → dist/node.mjs + the staged console-dist/react
# (hydration bundle from packages/hydrate). On a clean checkout this also
# builds + stages the console artifact (console-dist/frontbase-admin).
RUN pnpm -r build
# Post-build gate on the tree the runtime stage copies — the same check
# scripts/deploy.mjs runs post-build. A staging failure already exited inside
# `pnpm -r build` above; this is the final assertion before the artifacts
# leave the build stage (it adds the hydration-staged check — build.mjs
# validates the console stage before hydration is copied in).
RUN node scripts/docker-gate.mjs

# ---- runtime: prod deps + built artifacts, non-root -------------------------
FROM manifests AS runtime-deps
ENV NODE_ENV=production PORT=8787 HOST=0.0.0.0 APP_DB_URL=file:/data/app.db
RUN mkdir -p /data && chown node:node /data
# Only cf-full joins the packages in the runtime workspace.
COPY examples/cf-full/package.json ./examples/cf-full/package.json
RUN pnpm install --prod --frozen-lockfile
RUN test -x packages/backend/node_modules/.bin/frontbase

FROM runtime-deps AS runtime
# The Node server resolves workspace modules and native bindings at runtime.
# Skip npm release staging and the duplicate Console build before layer creation.
COPY --from=build --exclude=frontbase/dist --exclude=console/dist /app/packages/ ./packages/
COPY --from=build --parents /app/packages/frontbase/dist/./**/LICENSE* \
    /app/packages/frontbase/dist/./**/NOTICE* /app/packages/frontbase/dist/./**/THIRD-PARTY-NOTICES* ./notices/
# Only the Node entry and its disk-backed assets belong in this host image.
COPY --from=build /app/examples/cf-full/dist/node.mjs ./examples/cf-full/dist/
COPY --from=build /app/examples/cf-full/console-dist/ ./examples/cf-full/console-dist/
RUN test -f examples/cf-full/console-dist/react/hydrate.js \
    && test -f examples/cf-full/console-dist/frontbase-admin/index.html \
    && test -f notices/NOTICE && test -f notices/LICENSE \
    && test ! -e packages/frontbase/dist && test ! -e packages/console/dist \
    && test ! -e examples/cf-full/deno-dist \
    || { echo "Unexpected Node runtime payload"; exit 1; }
USER node
WORKDIR /app/examples/cf-full
EXPOSE 8787
VOLUME /data
# GET /health executes a real SELECT 1 against the app database — a genuine
# liveness+readiness probe. (NOT /api/queue/health: unhealthy-by-design.)
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/node.mjs"]
