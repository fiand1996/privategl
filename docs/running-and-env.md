# Running & Environment Configuration

This guide covers environment variables, local development setup, Docker deployment, and running the optional ML service for **PrivateGL**.

---

## ⚙️ Environment Variables

### Backend API (`apps/api/.env` or Docker `environment`)

| Variable                | Default                       | Description                                                                                                                |
| :---------------------- | :---------------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                  | `3312`                        | HTTP port for the Express API (and static Web UI in production).                                                           |
| `NODE_ENV`              | `development`                 | `development` or `production`.                                                                                             |
| `DATABASE_URL`          | `./data/app.db`               | Path to the SQLite database file (in Docker, `/app/data/app.db`).                                                          |
| `JWT_SECRET`            | _(dev fallback)_              | Secret key for signing JWT auth tokens. **Must be changed in production.** (`AUTH_SECRET` is also accepted as a fallback.) |
| `REDIS_URL`             | `redis://127.0.0.1:6379`      | Redis connection URL used by BullMQ queues.                                                                                |
| `REDIS_FAMILY`          | `4`                           | IP family (`4` or `6`) for `ioredis` connections.                                                                          |
| `BULLMQ_PREFIX`         | `bull` / `bull-dev`           | Redis key prefix for BullMQ queues (`bull` in production, `bull-dev` otherwise).                                           |
| `CORS_ORIGIN`           | `*`                           | Allowed CORS origin(s).                                                                                                    |
| `ENABLE_SWAGGER`        | `true` (dev) / `false` (prod) | Serve Swagger UI (`/api/docs`) and OpenAPI 3.1 spec (`/api/openapi.json`). Disabled by default when `NODE_ENV=production`. |
| `WEB_DIST_DIR`          | _(unset)_                     | Path to built frontend assets served by Express in production (Docker sets `/app/web/dist`).                               |
| `FFMPEG_PATH`           | _(auto-detect)_               | Optional explicit path to `ffmpeg` binary (auto-detected from `PATH` if omitted).                                          |
| `ML_SERVICE_URL`        | `http://127.0.0.1:8000`       | Base URL of the optional `apps/ml` FastAPI service.                                                                        |
| `ML_SHARED_SECRET`      | _(empty)_                     | Optional shared secret sent via `X-ML-Secret` header to `apps/ml`.                                                         |
| `ML_TEXT_FALLBACK_URL`  | _(empty)_                     | Optional URL of a standalone lightweight text-only `apps/ml-lite` (`privategl-ml-lite`) service used automatically for Semantic Search when `ML_SERVICE_URL` is offline. |
| `ML_TEXT_FALLBACK_SECRET` | _(falls back to `ML_SHARED_SECRET`)_ | Optional separate `X-ML-Secret` header for `ML_TEXT_FALLBACK_URL`.                                                  |
| `ML_WORKER_CONCURRENCY` | `2`                           | BullMQ ML worker concurrency (`1`–`8`).                                                                                    |
| `ML_BATCH_DELAY_MS`        | `0`                           | Optional cooldown delay (`0`–`10000` ms) between ML batches.                                                               |
| `ML_BATCH_SCALE`           | `1`                           | Multiplier (`0.25`–`2`) for ML job batch sizes.                                                                            |
| `ML_INDEX_WAVE_SIZE`       | `1000`                        | Number of pending items queued per rolling wave during Space-wide ML indexing (`100`–`5000`).                              |
| `ML_OFFLINE_RECOVERY_TIMEOUT_MS` | `600000`                | Max duration (`0`–`3600000` ms) to auto-poll ML `/health` after an offline pause (`0` disables auto-polling).              |

> **Note (AI Image Edit & AI Assistant Providers):** External AI photo editing keys (`GEMINI_API_KEY`, `GEMINI_IMAGE_MODEL`, `FAL_KEY`, `FAL_IMAGE_MODEL`) are no longer configured via `.env`. Configure both **AI Assistant** and **Image Edit AI** providers (Gemini, fal.ai, OpenAI Images, OpenRouter) directly in the Web UI under **Administration → AI Assistant** and **Administration → Image Edit AI** (stored encrypted in SQLite).

### Optional ML Service (`apps/ml/.env` or Docker `environment`)

| Variable                      | Default                                       | Description                                                                         |
| :---------------------------- | :-------------------------------------------- | :---------------------------------------------------------------------------------- |
| `ML_HOST`                     | `127.0.0.1`                                   | Bind host (`0.0.0.0` for LAN or Docker access).                                     |
| `ML_PORT`                     | `8000`                                        | HTTP server port for the FastAPI ML service.                                        |
| `ML_DEVICE`                   | `auto`                                        | Compute device: `auto`, `cuda`, or `cpu`.                                           |
| `ML_GPU_MEMORY_FRACTION`      | `0`                                           | Optional CUDA VRAM cap (`0.1`–`0.95`; `0` disables cap).                            |
| `ML_CLIP_MODEL`               | `google/siglip-base-patch16-256-multilingual` | Semantic search embedding model.                                                    |
| `ML_PHOTO_TAGGER_REPO`        | _(auto: RAM++ FP16 CUDA / INT8 CPU)_          | Hugging Face repo for RAM++ ONNX photo auto-tagging (`ML_PHOTO_TAGGER_MAX_TAGS`, `ML_PHOTO_TAGGER_THRESHOLD_OFFSET`). |
| `ML_ILLUSTRATION_TAGGER_REPO` | `SmilingWolf/wd-vit-tagger-v3`                | Hugging Face repo for illustration/art ONNX tagging.                                |
| `ML_FACE_PACK_URL`            | `buffalo_l.zip` _(InsightFace v0.7)_          | Download URL for the InsightFace ONNX model pack.                                   |
| `ML_RMBG_REPO`                | `briaai/RMBG-1.4`                             | Hugging Face repo for background removal (`ML_RMBG_FILE` overrides ONNX path).      |
| `ML_UPSCALE_REPO`             | `SceneWorks/real-esrgan-onnx`                 | Hugging Face repo for 2x upscaling (`ML_UPSCALE_FILE`, `ML_UPSCALE_MAX_INPUT_DIM`). |
| `ML_MODEL_DIR`                | `./models`                                    | Cache directory for downloaded ONNX models (in Docker, `/app/models`).              |
| `ML_IDLE_UNLOAD_SECONDS`      | `300`                                         | Unload models from VRAM after idle timeout (`0` disables).                          |
| `ML_SHARED_SECRET`            | _(empty)_                                     | Optional shared secret verified on `X-ML-Secret`.                                   |

---

## 💻 Local Development Setup

### 1. Prerequisites

- **Node.js** `>= 24.20`
- **pnpm** `>= 10` (`pnpm@12.21.0` pinned via `packageManager` / Corepack)
- **Docker** (for Redis)
- **FFmpeg / FFprobe** _(optional, for video thumbnails & playback transcoding)_

### 2. Start Redis & Install Dependencies

```bash
docker compose -f docker-compose.dev.yml up -d
pnpm install
```

### 3. Configure Environment & Run

```bash
cp apps/api/.env.example apps/api/.env
pnpm dev
```

- **Web App:** [http://localhost:5173](http://localhost:5173)
- **API Server:** [http://localhost:3312/api/v1](http://localhost:3312/api/v1)
- **Swagger UI & OpenAPI Spec:** [http://localhost:3312/api/docs](http://localhost:3312/api/docs) ([`/api/openapi.json`](http://localhost:3312/api/openapi.json))
- **First-Time Setup:** Open the Web App to create the initial administrator account (public registration closes automatically afterward)

### 4. Useful Monorepo Commands

```bash
# Rebuild shared contracts after editing packages/contracts
pnpm --filter @repo/contracts build

# Generate & run Drizzle migrations
pnpm --filter api db:generate --name <migration_name>
pnpm --filter api db:migrate

# Lint & production builds (Web, API, Contracts)
pnpm lint
pnpm --filter web build
pnpm --filter api build

# Optional ML Service (auto-detects or creates apps/ml/.venv across macOS/Linux/Windows)
pnpm ml:install
pnpm ml:pip -- install <package>
pnpm ml:check
pnpm ml:dev
pnpm ml:dev -- --host 0.0.0.0

# Mobile Client (runs Flutter in apps/mobile from repo root)
pnpm mobile:get
pnpm mobile:pub -- add <package>
pnpm mobile:analyze
pnpm mobile:test
pnpm mobile:run
pnpm mobile:build:apk
```

---

## 🐳 Docker Deployment

### Main Application (`Dockerfile`)

The production `Dockerfile` builds `@repo/contracts`, `apps/web`, and `apps/api` into a `node:24-slim` image with `curl` and `ffmpeg`/`ffprobe` preinstalled:

```bash
docker compose up -d
```

Mount `/app/data` to a persistent volume (stores SQLite `app.db`, sharded WebP thumbnails, face avatars, and transcoded video proxies) and mount your media directories into the container (for example `/media/photos`).

### Optional ML Service (`apps/ml/Dockerfile`)

`apps/ml` publishes its own optional images to GHCR (`ghcr.io/fiand1996/privategl-ml:cuda` / `:latest` for NVIDIA x86_64 GPU, and `:cpu` for `amd64`/`arm64` CPU-only) or can be built locally:

```bash
# Run together via Docker Compose profiles
docker compose --profile ml up -d        # NVIDIA GPU (CUDA)
docker compose --profile ml-cpu up -d    # CPU-only

# Or build & run locally with NVIDIA GPU (requires NVIDIA Container Toolkit)
docker build -t privategl-ml ./apps/ml
docker run -d --name privategl-ml --gpus all \
  -p 8000:8000 \
  -v privategl_ml_models:/app/models \
  privategl-ml

# Build & run CPU-only locally
docker build --build-arg ML_VARIANT=cpu -t privategl-ml:cpu ./apps/ml
docker run -d --name privategl-ml \
  -p 8000:8000 \
  -v privategl_ml_models:/app/models \
  privategl-ml:cpu
```

Then set `ML_SERVICE_URL=http://<ml-host>:8000` (and matching `ML_SHARED_SECRET` if configured) on the main `privategl` container, and enable Machine Learning under **Administration → Server Settings**.
