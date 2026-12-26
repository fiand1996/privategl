# PrivateGL Mobile (`apps/mobile`)

Native Flutter companion client for **PrivateGL** (Android & iOS), designed to stay aligned with the Web app (`apps/web`) while remaining isolated from `pnpm` workspaces, Node CI, and Docker image builds.

## ✨ Implemented Features

- **Server Setup, Dual Auth & OIDC SSO**: Connect to any self-hosted PrivateGL server URL, authenticate with username/password (+ 2FA TOTP / recovery codes), OIDC / SSO WebView (`OidcWebViewScreen`), or API Key, and persist tokens securely via `flutter_secure_storage` (`X-Client-Type: mobile` JSON refresh token flow).
- **Multi-Space, ML Profiles & Role Guardrails**: Switch active Spaces from the AppBar/Avatar menu, configure Space settings & granular ML profiles (`mlPreset` including `Custom` + 5 `mlConfig` modules), monitor ML engine status (`MlStatusCard`), and enforce `Owner` / `Editor` / `Viewer` permissions.
- **Real-Time Live Sync (SSE)**: Background `SseNotifier` (`GET /api/v1/events`) keeping timeline, albums, folders, libraries, duplicate reviews, and ML status synced in real time with automatic reconnect and app-lifecycle awareness.
- **Photos Timeline & Multi-Select**: Date-grouped grid (`GroupedMediaTimeline`), cursor pagination, quick filter pills (`All Photos`, `Favorites`, `Videos`, `All Ratings`), long-press / `Select` multi-select mode, and floating `MediaSelectionBar` bulk actions.
- **Explore, Moments, People & Duplicates**: Progressive Explore cards with Riverpod session caching (`exploreSessionProvider`), automated Moments & detail timelines, Rating Explorer, People/Places/Tags paginated *View All* directories, example-based tag suggestions (*Find More* via `TagSuggestionsScreen`), People management (`PersonDetailScreen` rename/merge & `UnassignedFacesScreen` face review queue), and Duplicate Cleaner (`DuplicatesScreen` exact, *Same Image* pixel-identical, & near/burst with dismissal).
- **World Map**: Interactive clustered map view (`/photos/map-clusters`) with drill-down grids.
- **Albums (`Dir` / `Virtual` / `Smart`)**: Web-style underline tabs, Album detail view with multi-select, and Virtual/Smart Album CRUD.
- **Folders File Manager**: Mixed directory + media grid/list browser with breadcrumbs, expandable in-folder search, sorting (`FolderSortOption`), create/delete empty folders, direct folder upload, and locked directory navigation during multi-select.
- **Web-Aligned Search**: Discovery landing (`Quick Filters`, `Places`, `People`, `Cameras`), 6 interactive filter bottom-sheets (`Search Type` with ML status badge, cascading `Place`, multi-select `People`, `Date`, `Media`, cascading `More/Gear` & scope), *Save as Smart Album*, and bulk actions.
- **Lightbox & Media Info**: Swipe viewer with pinch/double-tap zoom lock, video playback, 360° equirectangular panorama mode, slideshow, *Find Visually Similar* (`SearchPage`), menu actions (*Add to Album*, *Move to Folder*, *Unarchive*, *Restore / Delete Forever*, *Share*), *Save Original* (public `Pictures/PrivateGL` / `Movies/PrivateGL` on Android via `MediaStore`), and Info sheet (Title/Description edit, EXIF exposure grid, OCR & disk path copy, OSM mini-map, interactive People editing with *Not this person* unassign/negative memory, and Tags editing with visual *Suggested for this photo* pills).
- **Settings, Web Appearance Sync & Sessions**: 3-tab Settings (`Profile & Security`, `Appearance`, `Workspace`) supporting profile/password updates, active device session management, and two-way sync (`PATCH /auth/profile`) of `Dark` / `Light` / `System`, 9 Web accents + Custom Hex, and UI density (`Comfortable` / `Compact`).
- **Version & Update Compatibility**: Displays connected server & app version in `WorkspaceTab`, checks two-way compatibility via `GET /api/v1/health` (`minMobileVersion`), and checks GitHub `mobile-v*` releases with snooze/ignore banners in `HomeShellScreen`.
- **Local Upload Queue**: Manual upload picker backed by SQLite (`sqflite`) with SHA-256 tracking and live progress monitoring.

See [plan.md](./plan.md) for the remaining implementation phases (AI Assistant, Lightbox Media Editor, and Camera Auto-Backup).

---

## 🚀 Running Locally

### Prerequisites
- Flutter SDK (`Dart ^3.14.0`)
- Android Studio / Xcode toolchain (for target device/emulator)
- A running PrivateGL backend (`apps/api`, default `http://<host>:3312`)

### Commands

From the **repository root** (no `cd` needed):

```bash
pnpm mobile:get                  # flutter pub get
pnpm mobile:pub -- add <package> # flutter pub add <package>
pnpm mobile:analyze              # flutter analyze
pnpm mobile:test                 # flutter test
pnpm mobile:run                  # flutter run
pnpm mobile:build:apk            # flutter build apk --release --split-per-abi
```

Or directly inside `apps/mobile`:

```bash
cd apps/mobile

# Install Dart/Flutter packages
flutter pub get

# Static analysis & widget tests
flutter analyze && flutter test

# Run on connected device / emulator
flutter run

# Build universal release APK
flutter build apk --release

# Build smaller per-architecture APKs (~22-26 MB for arm64-v8a)
flutter build apk --release --split-per-abi
```
