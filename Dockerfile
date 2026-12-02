# ==========================================
# 1. Base Image & System Dependencies (Multi-Arch: amd64 & arm64)
# ==========================================
FROM node:24-slim AS base
WORKDIR /app

# Enable pnpm via corepack (pinned to packageManager version)
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@12.21.0 --activate

# ==========================================
# 2. Dependencies Installation (Native Addons Build: better-sqlite3)
# ==========================================
FROM base AS deps
WORKDIR /app

# Install build tools for native addons (node-gyp / better-sqlite3)
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

# Copy workspace configuration and manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/contracts/package.json ./packages/contracts/
COPY packages/eslint-config/package.json ./packages/eslint-config/
COPY packages/typescript-config/package.json ./packages/typescript-config/

RUN pnpm install --frozen-lockfile

# ==========================================
# 3. Builder Stage (Compile TS & Vite Web Dist)
# ==========================================
FROM base AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps ./apps
COPY --from=deps /app/packages ./packages
COPY . .

ARG APP_VERSION=0.0.0
ENV APP_VERSION=$APP_VERSION
ENV NODE_ENV=production

RUN pnpm build

# ==========================================
# 4. Production Runner Stage
# ==========================================
FROM node:24-slim AS runner
WORKDIR /app

ARG APP_VERSION=0.0.0
ENV APP_VERSION=$APP_VERSION
ENV NODE_ENV=production
ENV PORT=3312
ENV HOSTNAME="0.0.0.0"
ENV DATABASE_URL="/app/data/app.db"
ENV WEB_DIST_DIR="/app/web/dist"

# Install curl for container health check and ffmpeg/ffprobe for video thumbnails & transcoding
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# Copy root monorepo dependencies and packages
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages ./packages

# Copy full API app (includes dist)
COPY --from=builder /app/apps/api ./apps/api

# Copy compiled frontend assets for static serving
COPY --from=builder /app/apps/web/dist ./web/dist

# Setup persistent storage directory for SQLite
RUN mkdir -p /app/data

EXPOSE 3312

VOLUME ["/app/data"]

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3312/api/v1/health || exit 1

WORKDIR /app/apps/api

CMD ["node", "dist/src/index.js"]
