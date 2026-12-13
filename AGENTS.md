# AGENTS.md — PrivateGL Engineering & Architecture Guide

Source of truth for AI agents and contributors working on **PrivateGL**.

---

## 1. Tech Stack & Workspace Map

- **Monorepo**: `pnpm` workspaces + Turborepo (`packages/contracts`, `packages/eslint-config`, `packages/typescript-config`).
- **Backend (`apps/api`)**: Node.js 24+, Express 5, Drizzle ORM + `better-sqlite3` (SQLite WAL), BullMQ + `ioredis`, `sharp` (`libvips`), `exifr`, `local-geolookup`, `ffmpeg`/`ffprobe` (optional CLI binaries), Pino.
  - `src/common/`: Cross-cutting infrastructure (`config`, `db`, `errors`, `logger`, `middleware`, `openapi`, `queue`, `sse`, `utils`).
  - `src/features/`: Self-contained modules — `auth`, `users`, `api-keys`, `settings`, `health`, `events`, `spaces`, `libraries`, `photos`, `albums`, `folders`, `explore`, `moments`, `people`, `tags`, `ml`, `assistant`, `backups`.
  - `data/`: Runtime SQLite (`app.db`), sharded thumbnails (`data/thumbnails/<size>/<p1>/<p2>/<id>.webp`), cropped face avatars (`data/avatars/`), and transcoded video proxies (`data/transcoded/`). **Run backend commands with `cwd = apps/api` or pass explicit paths.**
- **Frontend (`apps/web`)**: React 19, Vite, React Router v7, Tailwind CSS v4 (route-split via `React.lazy` in `App.tsx` + Rolldown `codeSplitting` in `vite.config.ts`).
  - `src/common/`: Shared layout (`AppLayout`, `Sidebar`), UI primitives (`common/components/ui/`), shared constants (`common/constants/ml-modules.ts`), contexts (`common/context/`: `ToastContext`, `AppearanceContext`), hooks (`useSSE`, `useScrollRestoration`, `useViewRestoration`), typed API client (`common/lib/api-client.ts`), semantic CSS tokens (`common/styles/tokens.css`).
  - `src/context/`: `AuthContext.tsx` (JWT + cached-user resilience), `SpaceContext.tsx` (active Space selection), `AssistantDrawerContext.tsx` (global Assistant drawer + Ask AI handoff).
  - `src/features/`: `auth`, `photos`, `explore`, `map`, `search`, `albums`, `folders`, `spaces`, `libraries`, `assistant`, `admin`, `dashboard`, `users`, `api-keys`, `settings`.
- **Optional ML Service (`apps/ml`)**: Python `FastAPI` + PyTorch SigLIP (`google/siglip-base-patch16-256-multilingual`) + ONNX Runtime GPU (`InsightFace buffalo_l`, `RapidOCR` PP-OCRv4, `SmilingWolf/wd-vit-tagger-v3`, `RAM++` photo tagger). Designed to run locally or on a dedicated Windows/Linux GPU host over HTTP.
- **Mobile Client (`apps/mobile`)**: Standalone Flutter Android/iOS client (isolated from `pnpm` workspaces, Docker app/ML contexts, and Node CI). Uses `material_ui`, `flutter_riverpod`, `go_router`, `dio`, `flutter_secure_storage`, and `sqflite` (`privategl.db` upload queue), organized into `lib/core/`, `lib/common/widgets/`, and `lib/features/` (`server_setup`, `auth`, `shell`, `spaces`, `timeline`, `explore`, `map`, `albums`, `folders`, `search`, `lightbox`, `collections`, `libraries`, `settings`, `upload`, `version`). See `apps/mobile/plan.md`.
- **Shared Contracts (`packages/contracts`)**: Zod types, TypeScript enums/tuples, and DTOs shared between API and Web. Rebuild contracts (`pnpm --filter @repo/contracts build`) whenever modifying shared types.

---

## 2. Core Backend & Domain Rules

### 1. Feature-First Module Boundaries

Every backend feature in `apps/api/src/features/<feature>/` follows:

- `*.dto.ts` (Zod validation + types), `*.schema.ts` (Drizzle tables), `*.service.ts` (business logic & DB queries), `*.controller.ts` (pure HTTP req/res handlers — keep helper functions and `.html` templates in `helper/` rather than inline in controllers), `*.router.ts` (Express routes), `*.openapi.ts` (OpenAPI 3.1 route metadata), and optional `workers/*.worker.ts` (BullMQ processors).
- Export every new Drizzle table file from `apps/api/src/common/db/schema.ts`, register routers under `apiRouter` in `apps/api/src/app.ts`, and include `*.openapi.ts` routes in `apps/api/src/common/openapi/spec.ts` (served offline at `/api/docs` and `/api/openapi.json` when `ENABLE_SWAGGER` is enabled — `true` in dev, `false` by default in `production`).

### 2. Multi-Space Isolation & Role Enforcement

- Space-scoped routes MUST use `requireSpaceRole(SpaceRole.VIEWER | EDITOR | OWNER)` (resolves `X-Space-Id` header or `?space_id` via `SpaceService`).
- Always filter media, album, library, tag, person, explore, and moment queries by `spaceId`. Never trust a raw resource ID without verifying `spaceId` ownership.

### 3. Contracts & Enum Discipline

- Finite states (roles, statuses, `MediaType`, `AlbumType`, `ScanStatus`, `ScanType`, `MomentKind`, `SseEventType`, etc.) MUST be defined as explicit `enum` + `as const` tuple arrays in `@repo/contracts`.
- Drizzle columns bind `{ enum: MY_TUPLE }` and Zod schemas enforce `z.enum(MyEnum)`. Avoid ad-hoc string unions.

### 4. Database Performance, Transactions & Migrations

- **No N+1 Queries**: Aggregate counts, album covers, moment summaries, and folder counts in SQL (`GROUP BY`, conditional `CASE WHEN`, `EXISTS`).
- **Column Projections & Cursor Pagination**:
  - Never use `SELECT *` on media timeline/list queries when `metadataJson` is unneeded — use `PhotoService.LIST_COLUMNS` and `PhotoService.formatMediaItem`.
  - Use `PhotoService.executeTimelineQuery` for timeline-style lists: composite keyset cursor (`timestampMs:id`, `(ts < curTs OR (ts = curTs AND id < curId))`) and skip full `COUNT(*)` on cursor-paginated pages (`totalItems: -1` when `cursor` is provided).
- **Materialized Explore Rollups (`ExploreRollupService` + WAL Read Worker)**: `space_explore_snapshots`, `tags.active_media_count`, and `people.active_media_count` serve O(1)/O(log K) reads for Explore, Tags, and People (falling back to live queries until initial backfill completes). Heavy aggregations run off the Express event loop via a read-only SQLite WAL `worker_threads` worker (`explore-rollup.worker.ts`) triggered by SSE mutation events; never maintain manual `+1/-1` drift counters across Scanner/ML paths.
- **Transactions**: Wrap multi-step writes, batch album-media updates (chunked `<= 500` rows), bulk edits, and scanner directory upserts inside `db.transaction(...)`.
- **Non-Drizzle Virtual Tables (FTS5)**: `media_fts` (`filename`, `description`, `ocr_text`, `tags`, `people`, `location`) is managed directly via raw SQL in `SearchIndexService` (`features/photos/service/search-index.service.ts`), **NOT** declared in Drizzle `*.schema.ts` so `drizzle-kit generate` never attempts to drop or alter virtual tables. Sync `SearchIndexService` whenever indexed media fields (metadata, OCR text, tags, people) change or items are permanently deleted.
- **Migration Immutability**: Never edit or delete committed SQL migrations in `apps/api/drizzle/` or `_journal.json`. Always generate named migrations:
  `pnpm --filter api db:generate --name <feature_name>`
- `runMigrations()` executes automatically on API startup (`src/index.ts`).

### 5. Media Scanner, Thumbnails, Video Proxy & Geocoding

- **Scanner vs BullMQ**: Directory scanning (`ScannerService`) runs directly in async Node.js (per-directory preloads, batch SQLite transactions, cooperative `setImmediate` yields, `thumbnailQueue.addBulk`); only CPU-heavy thumbnail generation runs in BullMQ (`thumbnail-processing-queue`).
- **Header-First Metadata**: Inspect raster images via `sharp(path).metadata()` first and parse `exifr.parse(meta.exif)` in memory; reserve disk `exifr.parse(path, ...)` for Camera RAW extensions, wrapped in `withTimeout`.
- **Event Loop & Non-Blocking I/O**:
  - `apps/api` dev watcher uses `--watch-path=src` so DB/thumbnail writes do not restart the server.
  - `ThumbnailService` caps `sharp.concurrency(2)` + `sharp.cache(...)` and deduplicates concurrent generation via `pendingGenerations`.
  - Use async `node:fs/promises` (`stat`, etc.) rather than `existsSync`/`statSync` in HTTP request handlers (`StreamController`).
- **Video Transcode & Offline Geocoding**:
  - `VideoThumbnailService` / `VideoTranscodeService` lazily probe codecs (`metadataJson`) and cache H.264/AAC MP4 proxies in `data/transcoded/` for non-browser-compatible containers/codecs, degrading cleanly if `ffmpeg`/`ffprobe` are absent.
  - `GeocodingService` resolves coordinates offline via `local-geolookup` into `locationCity`, `locationState`, `locationCountry`, `locationCountryCode`.
- **Corrupt / 0-Byte Files & Interrupted Scans**: Skip `size === 0` files cleanly; `ScannerService.resumeInterruptedScans()` resumes `scanStatus = 'scanning'` libraries on boot.

### 6. BullMQ Worker Attempt Arithmetic

- In BullMQ, `job.attemptsMade` starts at `0` on the first run and equals `maxAttempts - 1` on the final attempt:
  ```ts
  const currentAttempt = job.attemptsMade + 1;
  const isFinalAttempt = currentAttempt >= maxAttempts;
  ```
- Skip retries on permanent corrupt/missing-file errors; only update failure state / emit SSE on genuine transient final failures before re-throwing.

### 7. Dual Auth & Frontend Session Persistence

- Protected `/api/v1/*` routes use `requireAuthOrApiKey` (`Authorization: Bearer <jwt>`, `X-API-Key` / `?api_key=`, or `?token=` for `<img>`/`<video>`/`EventSource`). API keys store only SHA-256 hashes (`keyHash`).
- **Mobile Refresh Tokens & OIDC Bridge (`X-Client-Type: mobile`)**: Native clients send `X-Client-Type: mobile` on `/auth/login`, `/auth/2fa/verify-login`, `/auth/register`, and `/auth/refresh` to receive/send `refreshToken` in JSON instead of HttpOnly cookies (also accepted on `/auth/logout`), and start mobile OIDC SSO via `/auth/oidc/login?client=mobile` (returning credentials to WebView via `auth-http.helper.ts` + `mobile-oidc-result.html`).
- **Session Preservation**: `AuthContext` caches `app_auth_user` in `localStorage` and retries transient `auth.me()` errors. Only log out on explicit `401`/`403` or expired JWT.

### 8. SSE & Logging

- `GET /api/v1/events` streams `text/event-stream` (`X-Accel-Buffering: no`), sends 20s heartbeats, and cleans up on `req.on("close", ...)`.
- `sseManager.notifySpaceMutation(spaceId)` only notifies internal in-process `broadcastListeners` (cache invalidation); use `sseManager.broadcast(...)` with typed payloads (`MediaUpdatedSseData` `{ spaceId, id, mediaIds, reasons }`, `MediaDeletedSseData`, `AlbumUpdatedSseData`) whenever browser clients need live updates.
- Frontend `useSSE` (`common/hooks/useSSE.ts`) shares a single tab-scoped `EventSource` connection; grid views (`useMediaSseSync`) and `LightboxModal` filter by `spaceId` and patch matching `mediaIds` in-place to preserve scroll and cursor pagination.
- Use Pino child loggers (`createScopedLogger("FeatureName")`) on the backend; avoid `console.log`.

### 9. Optional ML Service & Queues (`apps/ml` & `features/ml`)

- **100% Optional Degradation**: Core API & UI MUST keep working cleanly when `apps/ml` is disabled or unreachable. `MlWorker` catches `MlOfflineError`, pauses `ml-processing-queue`, and avoids destructive retries.
- **Cross-Host Transport & Python Deps**: `apps/api` communicates with `apps/ml` exclusively by sending binary image uploads over HTTP (`multipart/form-data`, never send local filesystem paths to `apps/ml`) so API and GPU ML service can run on separate OSes/hosts. Never add C++-compiled Python build dependencies to `apps/ml/requirements.txt` (stick to prebuilt/pure-Python wheels: `python-multipart`, `onnxruntime-gpu`, `rapidocr-onnxruntime`, `transformers`, `torch`, `numpy`, `pillow`).
- **Space ML Profiles**: Spaces expose `mlConfig` presets (`SpaceMlPreset`: `OFF`, `PHOTOGRAPHY`, `DOCUMENTS`, `ILLUSTRATION`, `CUSTOM`) toggling `enableSemanticSearch`, `enableOcr`, `enableFaceDetection`, `enableIllustrationTagger`, and `enableAutoTags`.
- **Auto-Tags (RAM++), Tag Sources & Characters**: `enableAutoTags` runs the **RAM++ ONNX** multi-label photo tagger (`/photo/tag`, 4,585 tags with official per-tag thresholds; auto-selects FP16 on CUDA or INT8 on CPU) independently of SigLIP embeddings. `media_tags.source` (`MediaTagSource`: `manual` | `auto` | `illustration`) ensures re-indexing replaces only matching ML tags while preserving manual and other-source tags. `ZeroShotTaggerService` handles batch tag upserts and maps WD-Tagger `cat == 4` characters into `people` + `media_faces` (plus `rating:*` `cat == 9` tags).
- **Face Learning & Tag Learning**: `FaceClusteringService` maintains 1–5 multi-prototypes (`people.prototype_embeddings`) + negative face memory (`person_face_rejections`, exact & similar-face suppression via `POST /people/faces/:id/unassign`) with an ambiguity margin guard and post-merge unassigned sweeps. `TagSuggestionService` uses Space-mean-centered SigLIP matrices in `VectorSearchService` (`>= 20` embeddings) for *Find More `#tag`* (`tag_suggestion_rejections`) and Lightbox k-NN photo tag suggestions (`GET /tags/media/:id/suggestions`) with dual manual/auto consensus thresholds and `rating:*` / human contradiction guards.
- **SSE Debounce on Rapid ML Batches**: Views listening to `TAG_UPDATED` / `PEOPLE_UPDATED` (such as `ExploreView`) must debounce rapid batch refreshes and avoid unnecessary `/moments` refetches.

---

## 3. Frontend Design System & UI Rules

### 1. Zero Ad-Hoc Colors

- **NEVER** use default Tailwind palette classes (`text-slate-*`, `bg-zinc-*`, `bg-black`, `text-white`, `border-indigo-*`, `bg-emerald-*`) or raw hex/alpha colors (`bg-[#...]`, `border-white/10`) in `.tsx` files.
- **ALWAYS** use semantic tokens from `apps/web/src/common/styles/tokens.css`:
  - **Surfaces**: `bg-canvas`, `bg-surface`, `bg-surface-hover`, `bg-elevated`, `bg-muted`, `bg-muted-hover`, `bg-overlay`
  - **Text**: `text-content-primary`, `text-content-secondary`, `text-content-muted`, `text-content-subtle`, `text-content-inverse`
  - **Borders**: `border-border-subtle`, `border-border-default`, `border-border-hover`, `border-border-strong`
  - **Accent & Status**: `accent`, `success`, `warning`, `danger`, `info` (with `text-*`, `bg-*`, `bg-*-subtle`, `border-*-border`).
- Reuse UI primitives in `apps/web/src/common/components/ui/`.

### 2. Shell, Scroll, Search & State Restoration

- Root viewport does not scroll; `AppLayout.tsx` uses `fixed inset-0 flex overflow-hidden` with a fixed sidebar (`w-60`) and a single scrollable main container (`overflow-y-auto` via `useScrollRestoration`). `/search` (`SearchView`) renders standalone without the sidebar.
- Global search (`GlobalSearchBar.tsx`) opens its filter mega menu on input focus (`dropdownAlign="left"` inside `AppLayout` so it doesn't cover the sidebar; centered in `SearchView`).
- **Pagination Guard**: Any paginated view calling `getTimeline` or `/moments/:key` MUST guard `if (!cursor || res.totalItems >= 0) setTotalItems(res.totalItems);` because cursor-paginated responses return `totalItems: -1`.
- **No Flicker Revalidation**: Background/SSE refreshes pass `silent = true`; only show `<Skeleton>` when `loading && items.length === 0`.

### 3. Mobile Client (`apps/mobile`) Rules

- Import `package:material_ui/material_ui.dart` (avoid deprecated `package:flutter/material.dart`) and use semantic tokens via `context.palette` (`AppPalette` in `lib/core/theme/app_tokens.dart`, using `AppPalette.foregroundForAccent(...)` for text/icons on accent/status fills) instead of raw ad-hoc hex colors (except genuine dark scrims on media/lightbox overlays).
- Match Web pagination/Space rules (`totalItems >= 0` cursor guard, Space-scoped headers, role-gated destructive/mutation UI) and guard against horizontal overflow (ellipsis on titles, `isExpanded: true` on `DropdownButtonFormField`). Save original media to public Android `Pictures/PrivateGL` / `Movies/PrivateGL` via the `MediaStore` method channel in `MainActivity.kt` instead of app-private storage.
- Keep `apps/mobile` excluded from `.dockerignore` and `ci-app.yml` (mobile uses dedicated `ci-mobile.yml` / `publish-mobile.yml` workflows), and never commit keystores, `.jks`, `key.properties`, or local `.env` files.

---

## 4. Verification Before Completing Tasks

For **Web / API / Contracts** changes:

```bash
pnpm lint && pnpm --filter web build && pnpm --filter api build
```

- Rebuild `@repo/contracts` (`pnpm --filter @repo/contracts build`) after editing shared types.
- Check modified `.tsx` files for banned palette/hex color classes and cite edited paths cleanly.

For **Mobile (`apps/mobile`)** changes (from root or `apps/mobile`):

```bash
pnpm mobile:analyze && pnpm mobile:test
# or: cd apps/mobile && flutter analyze && flutter test
```

For **ML (`apps/ml`)** changes (auto-resolves `apps/ml/.venv` across Windows/macOS/Linux):

```bash
pnpm ml:check
```
