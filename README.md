# PrivateGL

**PrivateGL** is a self-hosted visual media gallery server built as a **TypeScript monorepo** with **React 19**, **Vite**, **Express 5**, **SQLite (Drizzle ORM + FTS5)**, **BullMQ / Redis**, and an **optional Python ML service** (`FastAPI` + PyTorch / ONNX Runtime).

Designed for personal photo libraries, Camera RAW archives, videos, screenshots, memes, and illustration or artwork collections, PrivateGL indexes your existing directories in place, generates sharded WebP thumbnails and video proxies into isolated local storage, and keeps multi-Space libraries completely separated—without modifying or moving your original files unless you explicitly choose to.

![PrivateGL Explore View](./docs/screenshot/explore.png)

---

## ✨ Key Features

- **🗂️ Multi-Space Organization & Roles**: Keep personal photos, screenshots, artwork, and shared libraries separate in isolated Spaces with `Owner`, `Editor`, and `Viewer` permissions.
- **🖼️ Justified Mosaic Timeline & Scrubber**: Browse date-grouped photos and videos in a clean aspect-ratio-preserving grid with quick date scrubbing, hover video/GIF playback, Favorites, star ratings, Archive, and Trash with auto-purge retention.
- **⚡ Fast Thumbnails & Smooth Video Playback**: Automatically prepares lightweight previews for large photos, Camera RAW files, and videos while keeping your original files untouched on disk.
- **🔍 Powerful Search & Filters**: Find any photo by filename, description, tags, people, places, camera/lens gear, rating, date range, or visual similarity.
- **✨ Moments, Explore, People & Map**: Revisit automatic _On This Day_ memories, _Location Trips_, and _Monthly Highlights_, browse curated topics, explore your photos on an interactive world map, group faces/characters, and clean up exact, pixel-identical (_Same Image_), and near/burst duplicates.
- **📁 Albums & Folder Browser**: Organize with auto-discovered folder albums or custom virtual albums, browse your directory tree, upload via drag-and-drop, move files, and download selections as ZIP archives.
- **🎨 Built-In Photo & AI Editor**: Rotate and crop photos directly in the Lightbox, or optionally remove backgrounds and upscale 2x via local ML—or edit with text prompts via admin-configured AI providers (Gemini, fal.ai, OpenAI Images, OpenRouter)—saving as a copy or overwriting the original.
- **🧠 Optional Machine Learning Features**: Optionally connect a local or remote GPU ML service to unlock natural-language visual search, automatic photo & illustration tagging, multi-prototype face/character grouping with negative-memory feedback, custom tag learning by example (_Find More_) with Lightbox visual tag suggestions, and text search inside screenshots and documents.
- **🤖 Optional AI Gallery Assistant**: Connect local or cloud LLM providers (OpenAI-compatible, Gemini, Anthropic) with privacy & Space controls to search your library, inspect duplicates, ask about selected photos or the active page in the drawer, and organize metadata, capture dates, tags, people, ratings, albums, or Trash with confirmation-gated actions.
- **🎨 Customizable Themes & Mobile-Friendly UI**: Switch between dark and light themes with custom accent colors, designed to feel crisp on both desktop and mobile screens.

---

## 🏛️ Tech Stack

- **Monorepo:** `pnpm` workspaces + Turborepo (`apps/api`, `apps/web`, `packages/contracts`, `packages/eslint-config`, `packages/typescript-config`)
- **Frontend (`apps/web`):** React 19, Vite, React Router v7, Tailwind CSS v4, Lucide Icons
- **Backend (`apps/api`):** Node.js 24+, Express 5, TypeScript, Zod, Pino
- **Database & Queues:** SQLite (`better-sqlite3` WAL) + Drizzle ORM + FTS5, BullMQ + Redis (`ioredis`)
- **Media Processing:** `sharp` (`libvips`), `exifr`, `local-geolookup`, `ffmpeg` / `ffprobe`
- **Mobile Client (`apps/mobile`):** Flutter (Android & iOS), Riverpod, `go_router`, `dio`, `sqflite`
- **Optional ML Service (`apps/ml`):** Python 3.11+, FastAPI, PyTorch (`SigLIP`), ONNX Runtime (`InsightFace buffalo_l`, `RapidOCR`, `RAM++`, `WD-Tagger v3`, `RMBG-1.4`, `Real-ESRGAN`)

---

## 🚀 Getting Started & Deployment

### Option 1: Docker Compose (Recommended)

Run PrivateGL (includes `ffmpeg`/`ffprobe`) alongside Redis:

```yaml
name: privategl

services:
  privategl:
    image: ghcr.io/fiand1996/privategl:latest
    container_name: privategl
    restart: unless-stopped
    ports:
      - "3312:3312"
    environment:
      - PORT=3312
      - JWT_SECRET=change-me-to-a-strong-random-secret
      - REDIS_URL=redis://redis:6379
      - DATABASE_URL=/app/data/app.db
      - NODE_OPTIONS=--max-old-space-size=2048
    depends_on:
      redis:
        condition: service_healthy
    volumes:
      - privategl_data:/app/data
      - /path/to/your/photos:/media/photos

  redis:
    image: redis:7-alpine
    container_name: privategl-redis
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes"]
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  privategl_data:
  redis_data:
```

Start the stack:

```bash
docker compose up -d
```

Open [http://localhost:3312](http://localhost:3312) and create your initial administrator account on the first-time setup screen (public registration automatically closes afterward).

### Option 2: Local Development

#### Prerequisites

- **Node.js** `>= 24.20`
- **pnpm** `>= 10` (`pnpm@12.21.0` pinned via `packageManager` / Corepack)
- **Docker** (for Redis via `docker-compose.dev.yml`)
- **FFmpeg / FFprobe** _(optional locally for video thumbnails & playback transcoding)_

#### Installation & Setup

1. **Start Redis:**

   ```bash
   docker compose -f docker-compose.dev.yml up -d
   ```

2. **Install dependencies:**

   ```bash
   pnpm install
   ```

3. **Configure environment variables:**

   ```bash
   cp apps/api/.env.example apps/api/.env
   ```

4. **Start the development servers:**

   ```bash
   pnpm dev
   ```

   - **Web App:** [http://localhost:5173](http://localhost:5173)
   - **API Server:** [http://localhost:3312/api/v1](http://localhost:3312/api/v1)
   - **API Docs (Swagger UI):** [http://localhost:3312/api/docs](http://localhost:3312/api/docs) ([`/api/openapi.json`](http://localhost:3312/api/openapi.json) — active in dev, disabled by default in production)
   - **First-Time Setup:** Open the Web App to register the initial administrator account (registration closes automatically once created)

_(Optional)_ For ML visual search, face clustering, OCR, illustration tagging, and local ML background removal / upscaling, run the `privategl-ml` Docker Compose profile (`--profile ml` / `--profile ml-cpu`) or see [apps/ml/README.md](./apps/ml/README.md) and [apps/ml/Dockerfile](./apps/ml/Dockerfile).

---

## 📚 Documentation Index

Explore the detailed documentation in the `docs/` directory and repository guides:

- [System Architecture (`docs/architecture.md`)](./docs/architecture.md)
- [Running & Environment Variables (`docs/running-and-env.md`)](./docs/running-and-env.md)
- [Mobile Client (`apps/mobile/README.md`)](./apps/mobile/README.md)
- [ML Service (`apps/ml/README.md`)](./apps/ml/README.md)
- [Engineering & Contributor Guide (`AGENTS.md`)](./AGENTS.md)

---

## ⚠️ Disclaimer

This project is provided **"as is"**, without warranty of any kind, express or implied. While PrivateGL is engineered with safety safeguards (including read-in-place indexing, path traversal checks, and space-scoped isolation), you use this software at your own risk.

**Always maintain independent, regular backups of your original media files and SQLite database (`/app/data`).** The authors and contributors assume no liability or responsibility for any data loss, file corruption, or unintentional modifications resulting from the use of this software.

---

## 🛡️ License

Distributed under the **MIT License**. See [LICENSE](./LICENSE) for more information.
