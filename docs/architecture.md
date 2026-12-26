# PrivateGL — System Architecture

This document outlines the system architecture, monorepo structure, data flow, background workers, and database design of **PrivateGL**.

---

## 🏛️ High-Level Architecture

PrivateGL separates the React SPA (`apps/web`), the Express 5 API & BullMQ workers (`apps/api`), shared TypeScript contracts (`packages/contracts`), and the optional Python Machine Learning microservice (`apps/ml`).

```
┌────────────────────────────────────────────────────────────────────────┐
│                       Clients (Web / Mobile App)                       │
│   apps/web (React 19 / Vite)   │   apps/mobile (Flutter Android/iOS)   │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │ HTTP / JSON / SSE / Media Streams
┌───────────────────────────────────▼────────────────────────────────────┐
│                       apps/api — Express 5 Server                      │
│   Auth & Spaces │ Photos & Stream │ Explore & Moments │ People & Tags  │
└──────┬─────────────────────┬──────────────────────┬────────────────────┘
       │                     │                      │ HTTP (Multipart Binary)
       ▼                     ▼                      ▼
┌──────────────┐     ┌───────────────┐     ┌─────────────────────────────┐
│ SQLite (WAL) │     │ Redis + BullMQ│     │ apps/ml (Optional Service)  │
│ Drizzle ORM  │     │ Thumb & ML Qs │     │ FastAPI / PyTorch / ONNX    │
│ + FTS5 Index │     │ Sharp/FFmpeg  │     │ SigLIP / InsightFace / OCR  │
└──────┬───────┘     └───────┬───────┘     └─────────────────────────────┘
       │                     │
       └──────────┬──────────┘
                  ▼
┌────────────────────────────────────────────────────────────────────────┐
│                         Local Storage / Disk                           │
│   Original Media Libraries (Read-in-Place)  &  App Data (`data/`)      │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 📦 Monorepo Workspace Map

- `packages/contracts`: Shared Zod-aligned TypeScript enums, tuples, and DTO interfaces (`SpaceRole`, `MediaType`, `AlbumType`, `ScanStatus`, `SseEventType`, `MediaUpdatedReason`, `MlEngineStatusResponse`, etc.).
- `apps/api`: Express 5 backend organized into feature-first modules (`auth`, `users`, `api-keys`, `settings`, `health`, `events`, `spaces`, `libraries`, `photos`, `albums`, `folders`, `explore`, `moments`, `people`, `tags`, `ml`, `assistant`, `backups`), plus `common/openapi` assembling per-feature `*.openapi.ts` Zod specs into `/api/openapi.json` and offline Swagger UI at `/api/docs` (`ENABLE_SWAGGER`, disabled by default in `production`).
- `apps/web`: React 19 SPA with route-based `React.lazy` splitting + Rolldown `codeSplitting`, `AuthContext`, `SpaceContext`, `AssistantDrawerContext`, `useViewRestoration` / `useScrollRestoration`, shared singleton `useSSE`, and a semantic CSS token design system (`apps/web/src/common/styles/tokens.css`).
- `apps/ml`: Standalone Python `FastAPI` service isolated from `pnpm` workspaces and Node.js builds.
- `apps/mobile`: Standalone Flutter Android/iOS client isolated from `pnpm` workspaces, CI. Using Riverpod, `go_router`, `dio`, `flutter_secure_storage`, and local SQLite upload tracking (`sqflite`). See `apps/mobile/plan.md`.

---

## ⚙️ Core Architectural Modules

### 1. Multi-Space Isolation & Auth (`spaces`, `auth`, `api-keys`)

- Every user belongs to one or more isolated **Spaces** with `VIEWER`, `EDITOR`, or `OWNER` roles enforced via `requireSpaceRole(...)` (`X-Space-Id` header or `?space_id`).
- Protected `/api/v1/*` endpoints accept JWT (`Authorization: Bearer`), SHA-256 hashed API keys (`X-API-Key` / `?api_key=`), or `?token=` query tokens for media `<img>`/`<video>`/`EventSource` streams. Native mobile clients send `X-Client-Type: mobile` on auth endpoints to exchange `refreshToken` in JSON instead of cookies, authenticate OIDC SSO via `/api/v1/auth/oidc/login?client=mobile` (returning credentials to the embedded WebView via `auth-http.helper.ts` + `mobile-oidc-result.html`), and evaluate two-way client compatibility via `GET /api/v1/health` (`apiVersion`, `minMobileVersion`).

### 2. Database, Cursor Pagination & FTS5 (`common/db`, `photo.service.ts`, `search-index.service.ts`)

- **Engine**: SQLite in WAL mode accessed via `better-sqlite3` and Drizzle ORM; migrations in `apps/api/drizzle/` run automatically on startup.
- **Cursor Pagination**: Timeline queries (`PhotoService.executeTimelineQuery`, `MomentService.getDetail`) use composite keyset cursors (`timestampMs:id`), while `FolderService.browse` uses sort-specific base64url keyset cursors (`FolderSortOption`: `name-asc`, `name-desc`, `newest`, `largest`) with optional server-side `q` filtering; both skip full `COUNT(*)` scans on subsequent pages (`totalItems: -1` / `totalMedia: -1`).
- **Materialized Explore Rollups & WAL Read Worker**: `space_explore_snapshots`, `tags.active_media_count`, and `people.active_media_count` provide O(1)/O(log K) reads for Explore, Tags, and People; `ExploreRollupService` recomputes dirty Space domains off the Express event loop in a read-only SQLite WAL `worker_threads` worker (`explore-rollup.worker.ts`) driven by SSE mutation events.
- **Full-Text Search**: `media_fts` virtual table is managed via raw SQL in `SearchIndexService` and synchronized whenever filenames, descriptions, OCR text, tags, people, or location names change.

### 3. Directory Scanner, Thumbnails & Video Proxies (`scanner.service.ts`, `thumbnail.service.ts`, `video-transcode.service.ts`)

- **Scanner**: Traverses library directories asynchronously in Node.js using per-directory preloads, batched SQLite transactions, and cooperative event-loop yields (`ScannerService.resumeInterruptedScans()` resumes interrupted scans on boot).
- **Header-First Metadata**: Inspects raster headers via `sharp(path).metadata()` and parses EXIF in memory via `exifr`; falls back to disk `exifr` with timeouts for Camera RAW formats. Coordinates are reverse-geocoded offline using `local-geolookup`.
- **Thumbnails & Video**: CPU-heavy thumbnail generation runs in BullMQ (`thumbnail-processing-queue`) writing sharded WebP files to `data/thumbnails/<size>/<p1>/<p2>/<id>.webp`. Non-browser-friendly video codecs are lazily transcoded to H.264/AAC MP4 proxies in `data/transcoded/` using `ffmpeg`/`ffprobe`.

### 4. Optional ML Service & Face Clustering (`features/ml`, `apps/ml`)

- **Cross-Host Transport**: `apps/api` sends binary image uploads (`multipart/form-data`) over HTTP so `apps/ml` can run on a separate GPU host or container without shared filesystem paths.
- **Photo Auto-Tags (RAM++), Tag Sources & Characters**: `enableAutoTags` runs the **RAM++ ONNX** multi-label photo tagger (`/photo/tag`, 4,585 tags + official per-tag thresholds) independently of SigLIP embeddings, while `WD-Tagger` character predictions (`cat == 4`) link into `people` and `media_faces`. `media_tags.source` (`manual` | `auto` | `illustration`) allows re-indexing to replace old ML tags cleanly without touching manual tags.
- **Face Clustering & Negative Memory**: `FaceClusteringService` computes 1–5 L2-normalized multi-prototypes (`people.prototype_embeddings` via `computeMultiPrototypes`) alongside `people.representative_embedding`, enforces an ambiguity margin guard, records exact + similar-face negative feedback in `person_face_rejections` (via `POST /api/v1/people/faces/:id/unassign`, face reassignment, deletion, or bulk untagging), and automatically sweeps matching unassigned faces after merges and manual assignments.
- **Example-Based Tag Matching & Visual Suggestions**: `VectorSearchService` lazily caches Space-mean-centered SigLIP matrices (`>= 20` embeddings) to eliminate anisotropic cone bias. `TagSuggestionService` powers feedback-driven *Find More `#tag`* (`GET /tags/:id/suggestions`, `accept`/`reject` backed by `tag_suggestion_rejections`) using 50/50 multi-prototype/centroid scoring, as well as Lightbox visual k-NN tag suggestions (`GET /tags/media/:id/suggestions`) with dual manual/auto consensus thresholds and `rating:*` / human contradiction guards.
- **Graceful Degradation**: If `apps/ml` is offline or disabled, `MlWorker` pauses `ml-processing-queue` without losing jobs, and the core gallery remains fully operational.

### 5. Photo Editing & External AI Prompt Providers (`photo-edit.service.ts`, `prompt-edit-providers.ts`)

- Supports rotate/crop via `sharp`, local ML background removal (`briaai/RMBG-1.4`) and 2x tiled upscaling (`Real-ESRGAN` ONNX), plus DB-backed, admin-managed AI image edit providers (`ImageEditProviderService` supporting **Gemini**, **fal.ai**, **OpenAI Images**, and **OpenRouter Image** protocols, configured under **Administration → Image Edit AI** instead of `.env`) with temporary preview caching (`Save as Copy` or `Overwrite`).

### 6. AI Gallery Assistant (`features/assistant`)

- Supports multiple admin-configured LLM providers (`openai_compatible`, `gemini`, `anthropic`) with provider reachability & model-list validation (`model-check.helper.ts`), per-provider privacy controls (`allowMetadataContext`, `allowOcrContext`, `allowVisionImages`), and Space-level assistant policies.
- Executes read-only gallery searches and duplicate inspection (`find_duplicates`), and prepares confirmation-gated write proposals (metadata & capture-date edits, favorites, ratings, tags, people tagging, virtual/smart album management, archive, and soft Trash/restore) via the global navbar drawer (`AssistantDrawerContext`, with active page context via `useAssistantPageContext`, user-friendly tool labels, and failed-message retry/edit) or `/assistant`.

---

## 🔄 Request & Indexing Lifecycle

1. **Ingest**: Libraries are scanned manually, on startup, via scheduled intervals, or live via `fs.watch` (`AutoScanService`).
2. **Background Processing**: New media items are queued into `thumbnail-processing-queue` and (if enabled on the Space and globally) `ml-processing-queue`.
3. **Live UI Updates**: Workers and mutation services broadcast targeted `SCAN_PROGRESS`, `MEDIA_UPDATED` (`{ spaceId, mediaIds, reasons }`), `MEDIA_DELETED`, `ALBUM_UPDATED`, `TAG_UPDATED`, and `PEOPLE_UPDATED` events over `GET /api/v1/events` (SSE), allowing `LightboxModal` and grid views (`useMediaSseSync`) to patch visible items in-place without resetting scroll position or cursor pagination.
