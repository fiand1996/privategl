## 1. Next Roadmap

### Phase 1 — Real-Time Live Sync (SSE) & Lightbox Quick Polish
- [x] **SSE Client (`GET /api/v1/events`)**
  - [x] `SseNotifier` service (`sse_service.dart`, `sse_models.dart`) implemented using Dio `ResponseType.stream`, with authentication via `?token=` / `?api_key=` / `X-Space-Id`, exponential reconnect backoff, and lifecycle awareness.
  - [x] Synchronize `MEDIA_UPDATED`, `MEDIA_DELETED`, `ALBUM_UPDATED`, `SCAN_PROGRESS`, `SCAN_COMPLETED`, `SCAN_FAILED`, and `MEDIA_SCANNED` events with `timelineProvider`, `HomeShellScreen`, `FoldersBrowserScreen`, `AlbumsScreen`, and `LibrariesScreen`.
- [x] **Lightbox Action Parity**
  - [x] *Unarchive* (for archived items), *Restore / Delete Forever* (for trashed items), *Share File*, *Save Original* (to the public Android gallery under `Pictures/PrivateGL` / `Movies/PrivateGL` via `MediaStore`), *Copy Disk Path* (via Info Sheet), and lock `PageView` swiping during pinch/zoom and 2.5x double-tap zoom.
  - [x] Direct actions in the Lightbox menu (`more_vert`): *Add to Album* (`showAddToAlbumSheet`) and *Move to Folder* (`showMoveToFolderSheet` for Owners).
  - [x] *Find Visually Similar* directly opens `SearchPage(initialFilters: SearchFilterState(similarToId: ...))`, allowing visual similarity searches to be combined with other filters.

### Phase 2 — Settings, Theme Switcher & Account Security
- [x] **Theme Mode & Web Appearance Sync** (`appearance_provider.dart`, `appearance_tab.dart`, `app_tokens.dart`, `app.dart`):
  - Supports `Dark` / `Light` / `System`, 9 Web accent presets + Custom Hex, UI Density (`Comfortable` / `Compact`), local persistence, and two-way synchronization with `PATCH /auth/profile`.
- [x] **Account & Security (`ProfileSecurityTab` & `LoginScreen`)**
  - [x] Update profile name / email / password (`PATCH /auth/profile`).
  - [x] View and revoke active device sessions (`GET /auth/sessions`, `DELETE /auth/sessions/:id`, `DELETE /auth/sessions`).
  - [x] Login supports OIDC / SSO via WebView (`GET /auth/oidc/config`, `/auth/oidc/login?client=mobile`, callback bridge).
  - [x] Login supports TOTP 2FA verification and recovery codes (`LoginScreen`), along with 2FA status visibility in Settings. *(2FA setup/enabling and API Keys management remain available on the Web app.)*
- [x] **Space ML Profile & Status**:
  - [x] Select `mlPreset` presets (including `Custom`) and configure granular toggles for 5 `mlConfig` modules per Space for Owners in `SpacesManagementScreen`.
  - [x] `MlStatusCard` (`/ml/status`, queue counts, GPU/device hardware, Space stats progress, and `/ml/index` trigger) displayed in the Settings `WorkspaceTab` and `LibrariesScreen`.

### Phase 3 — AI Assistant (`apps/web/src/features/assistant` Parity) *(Postponed)*
- [ ] **Assistant Chat Screen & Drawer/Sheet**: Interactive chat screen with streaming responses, conversation history, and media preview cards that can be opened directly in the Lightbox.
- [ ] **"Ask AI" Contextual Handoff**: Add an *Ask AI* button to the Lightbox menu (`more_vert`) and `MediaSelectionBar` (up to 6 selected items, consistent with the Web app).

### Phase 4 — People Tools, Duplicates Cleaner & Photo Editing
- [x] **People Management**: Rename people (`PATCH /people/:id`), merge two person profiles (`POST /people/merge`), and review unassigned faces (`GET /people/unassigned`, `/people/faces/:id/assign`, `PersonDetailScreen`, `UnassignedFacesScreen`).
- [x] **Duplicate Cleaner**: Display duplicate and near-duplicate/burst groups along with storage savings metrics (`duplicateGroupsCount`, `duplicateReclaimableBytes`), *Select Extras*, *Index Hashes*, Trash, and Delete Forever actions in `DuplicatesScreen`.
- [ ] **Media Editor (Lightbox)**: Support rotation (90°/180°/270°), cropping, and AI prompt-based editing (`POST /photos/:id/edit/ai-preview`, `POST /photos/:id/edit`).

### Phase 5 — Mobile Auto-Backup & Release Hardening
- [ ] **Camera Folder Auto-Backup**:
  - Local album/folder picker on mobile devices for automatic synchronization to a Library with a configurable target path.
  - Scheduled background worker with configurable constraints (`Wi-Fi only`, `While charging`), leveraging SHA-256 deduplication in `local_database.dart`.
- [x] **Production Release Pipeline**
  - [x] Set up Android release keystore (`android/key.properties`, Git-ignored) and R8 configuration (`isMinifyEnabled = true`, `isShrinkResources = true`).
  - [x] Dedicated GitHub Actions workflows for `apps/mobile` ([`ci-mobile.yml`](../../.github/workflows/ci-mobile.yml) for `flutter analyze` + `flutter test`, and [`publish-mobile.yml`](../../.github/workflows/publish-mobile.yml) for signed split/universal APKs + AAB & GitHub Release via `mobile-v*.*.*` or `workflow_dispatch`).