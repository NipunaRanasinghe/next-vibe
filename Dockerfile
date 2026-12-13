# syntax=docker/dockerfile:1.19

# Base stage with Bun. Keep in step with the local dev Bun: 1.3.3 could not
# load any react-dom/server build of React 19.3 ("Expected CommonJS module to
# have a function wrapper"), which broke every email rendered by the task runner.
FROM oven/bun:1.4.4-alpine AS runtime-base
WORKDIR /app

# Keep Node.js available for runtime integrations that use a node shebang.
# `vibe start` runs the renderer on Bun, whose ICU carries every locale.
RUN apk upgrade --no-cache && apk add --no-cache nodejs libxml2-utils ffmpeg

FROM runtime-base AS base
# icu-data-full: Alpine's nodejs links the system ICU, which ships English-only
# data (icu-data-en) by default. `next build` prerenders pages under Node, so
# without it every Intl.NumberFormat/DateTimeFormat call on de/pl/fr/it/es pages
# fell back to the root locale ("PLN 6.18", "1,048,576 Token", "Nov 17, 2026").
RUN apk add --no-cache icu-data-full python3 make g++

# BEGIN_GENERATED_ENV_ARGS
# Intentionally empty - see updateDockerfile in generator.ts for why.
# END_GENERATED_ENV_ARGS

ENV NEXT_TELEMETRY_DISABLED=1

# Copy lockfile + manifests first so the install layer is only invalidated when
# dependencies actually change, not on every source edit.
COPY package.json bun.lock ./
# bun applies patchedDependencies (package.json) during install - the patch
# files must exist before `bun install --frozen-lockfile` runs.
COPY patches ./patches

ENV NODE_ENV=production

# Opt-in production image. BuildKit skips this stage for the default image.
FROM base AS tanstack
# The Vite compiler needs build-time dependencies such as @vitejs/plugin-react.
RUN NODE_ENV=development bun install --frozen-lockfile --ignore-scripts
COPY . .
RUN RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS=--max-old-space-size=12288 VIBE_BUILD_PLACEHOLDER_ENV=true \
    bun src/vibe/platforms/cli/vibe-runtime.ts build --framework=tanstack --migrate=false --seed=false && \
    (test -s .dist-tanstack/server/index.mjs && test -d .dist-tanstack/public || \
      (echo "ERROR: TanStack production build is missing its Nitro server entry or public directory" >&2 && exit 1))

ARG VIBE_IMAGE_REVISION
RUN printf '%s\n' "$VIBE_IMAGE_REVISION" > .vibe-image-revision

EXPOSE 3000 4000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
CMD ["bun", "src/vibe/platforms/cli/vibe-runtime.ts", "start", "--framework=tanstack"]

FROM runtime-base AS next-deps
COPY package.json bun.lock ./
COPY patches ./patches
RUN bun install --omit=dev --frozen-lockfile --ignore-scripts

FROM base AS next-build

# Install dependencies
# No cache mount: sharing=locked deadlocks on stale flock from killed builds; sharing=shared still causes
# low-throughput stalls (DNS was the real culprit — see --network=host on buildx). Plain install without any
# cache mount completes ~50s. Docker layer cache handles the real cost: if package.json/bun.lock
# haven't changed, this layer is cached and never re-runs.
# --ignore-scripts: postinstall runs "node bootstrap-vibe-runtime.mjs setup" which requires source files
# that don't exist yet (COPY . . runs after install). The script would exit-1 before VIBE_SKIP_SETUP is checked.
RUN bun install --frozen-lockfile --ignore-scripts

# Copy rest of the source after install so source-only changes skip the install layer
COPY --exclude=scripts/pack-next-client-manifests.ts --exclude=scripts/pack-next-client-manifests.test.ts . .

# Build
# DB unreachable at build time (docker network only); migrations run via docker compose run in install-docker.sh
# VIBE_BUILD_PLACEHOLDER_ENV: set only on this command's shell env (not a persisted
# image ENV) - bakes runtime-patch sentinels into every NEXT_PUBLIC_* value instead of
# real ones. Real public config + the secrets behind NEXT_PUBLIC_AGENT_* never need to
# reach the build; the container patches the compiled bundle with real values at start.
# See runtime-env-placeholders.ts / server/server/start/runtime-env-patch.ts.
# Bypass the Node compiler cache to reduce peak RSS. The client and edge
# compilers still use the cache mount.
ARG VIBE_DISABLE_NEXT_SERVER_WEBPACK_CACHE=1
ARG VIBE_IMAGE_REVISION
ENV NEXT_DEPLOYMENT_ID=$VIBE_IMAGE_REVISION
# Bound V8 old space and the native Tailwind/SWC worker pools separately;
# the heap limit does not cover them.
# Start with compact route-handler keys from the patched Next loader.
# The v2 cache retains past copies of the route table in its server index.
RUN --mount=type=cache,target=/app/.next-prod/cache,id=next-vibe-next-cache-v3,sharing=locked \
    RAYON_NUM_THREADS=2 UV_THREADPOOL_SIZE=2 NODE_OPTIONS=--max-old-space-size=16384 VIBE_BUILD_PLACEHOLDER_ENV=true bun src/vibe/platforms/cli/vibe-runtime.ts build --migrate=false --seed=false --db-setup=false --webpack=true && \
    test -f .next-prod/BUILD_ID || (echo "ERROR: .next-prod/BUILD_ID missing - Next.js build failed" && exit 1)

# Record the deployment ID used by Next and the edge asset stager.
RUN printf '%s\n' "$VIBE_IMAGE_REVISION" > .vibe-image-revision && \
    printf '%s\n' "$NEXT_DEPLOYMENT_ID" > .vibe-next-deployment-id

# The connector and sync endpoints read these JSON values from the source
# tree. Compact the image copy while preserving every locale and version.ts.
RUN bun --no-env-file -e 'for (const path of new Bun.Glob("*/*.json").scanSync("src/generated/remote-capabilities")) { \
      const file = Bun.file("src/generated/remote-capabilities/" + path); \
      await Bun.write(file, JSON.stringify(await file.json())); \
    }'

# Trim dependency build metadata in an intermediate stage. First-party Next
# output maps and the browser automation packages' maps stay available.
FROM next-deps AS next-runtime-deps
RUN find node_modules -type f \( \
      -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o \
      \( \( -name '*.js.map' -o -name '*.mjs.map' -o -name '*.cjs.map' -o \
            -name '*.jsx.map' -o -name '*.ts.map' -o -name '*.tsx.map' -o -name '*.css.map' \) \
         ! -path '*/chrome-devtools-mcp/*' ! -path '*/puppeteer-core/*' \
         ! -path '*/playwright-core/*' ! -path '*/@playwright/*' \) \
    \) -delete

# Compact repeated client chunk lists in the generated manifests after Next
# compiles. The final image receives only the compact output layer.
FROM runtime-base AS next-runtime-output
COPY --from=next-build --exclude=cache --exclude=diagnostics --exclude=trace --exclude=trace-build \
    --exclude=types --exclude=**/*.nft.json /app/.next-prod ./.next-prod
RUN --mount=type=bind,source=scripts/pack-next-client-manifests.ts,target=/app/pack-next-client-manifests.ts \
    --mount=type=bind,from=next-deps,source=/app/node_modules/zod,target=/app/node_modules/zod \
    bun --no-env-file --smol /app/pack-next-client-manifests.ts .next-prod/server/app

# Keep the final stage as the default for Docker and Compose builds. Bun
# loads server, task, CLI and migration modules from source at runtime.
FROM runtime-base AS next
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
ARG VIBE_IMAGE_REVISION
ENV NEXT_DEPLOYMENT_ID=$VIBE_IMAGE_REVISION
# The local outreach CLI coordinates its file lock with existing Python runners.
RUN apk add --no-cache python3

# The TanStack server packager and native development tools run in their own
# build targets. Keep the published browser icon entry points and DOM library.
# Mobile native packages and off-platform payloads never run in this image.
# Keep the server's JS dependencies and Alpine-native binaries (including SWC
# for next.config.ts and the Claude SDK's musl binary).
COPY --from=next-runtime-deps --link --exclude=react-native-skia --exclude=react-native-skia-* --exclude=*-linux-x64-gnu \
    --exclude=**/*-linux-x64-gnu --exclude=@anthropic-ai/*-linux-x64 \
    --exclude=@react-native/babel-preset --exclude=@react-native/babel-plugin-codegen --exclude=@react-native/codegen \
    --exclude=@react-native/community-cli-plugin --exclude=@react-native/debugger-frontend \
    --exclude=@react-native/debugger-shell --exclude=@react-native/dev-middleware --exclude=@react-native/gradle-plugin \
    --exclude=@react-native/metro-babel-transformer --exclude=@react-native/metro-config \
    --exclude=@react-native-async-storage --exclude=@react-native-clipboard \
    --exclude=@react-native-community --exclude=@expo --exclude=expo --exclude=expo-* \
    --exclude=metro --exclude=metro-* --exclude=hermes-compiler \
    --exclude=react-native --exclude=react-native-drawer-layout --exclude=react-native-gesture-handler \
    --exclude=react-native-reanimated --exclude=react-native-screens --exclude=react-native-worklets \
    --exclude=lucide-react-native --exclude=babel-preset-expo --exclude=canvaskit-wasm \
    --exclude=nativewind --exclude=react-native-css --exclude=react-native-svg \
    --exclude=react-native-safe-area-context --exclude=react-native-is-edge-to-edge \
    --exclude=@rn-primitives --exclude=@react-navigation --exclude=react-devtools-core --exclude=fb-dotslash \
    --exclude=@tanstack/react-router-server --exclude=vinxi --exclude=@vinxi --exclude=dts-buddy \
    --exclude=@mixmark-io/domino/test --exclude=@icons-pack/react-simple-icons/src \
    /app/node_modules ./node_modules
COPY --from=next-runtime-output --link /app/.next-prod ./.next-prod
COPY --from=next-build --link --exclude=generated/ai-fixtures --exclude=**/__tests__ \
    --exclude=**/*.test.* --exclude=**/*.spec.* /app/src ./src
COPY --from=next-build --link --exclude=meta/*_snapshot.json /app/drizzle ./drizzle
COPY --from=next-build --link /app/public ./public
COPY --from=next-build --link /app/docs ./docs
COPY --from=next-build --link /app/scripts ./scripts
COPY --from=next-build /app/.vibe-image-revision /app/.vibe-next-deployment-id ./
COPY --from=next-build /app/package.json /app/bun.lock /app/bunfig.toml /app/tsconfig.json \
    /app/next.config.ts /app/drizzle.config.ts /app/build.config.ts /app/.env.example \
    /app/LICENSE /app/LICENSE-MIT /app/LICENSE-GPL-3.0 /app/README.md ./

# Port 3000: HTTP + WebSocket (proxy mode, default).
# Port 4000: WebSocket sidecar (opt-in via VIBE_DISABLE_PROXY=true).
EXPOSE 3000 4000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Start the application using vibe CLI (skipPre=true by default: migrations ran at build time)
CMD ["bun", "src/vibe/platforms/cli/vibe-runtime.ts", "start"]
