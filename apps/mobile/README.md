# PrivateGL Mobile (`apps/mobile`)

Native Flutter companion client for **PrivateGL** (Android & iOS), designed to stay aligned with the Web app (`apps/web`) while remaining isolated from `pnpm` workspaces, Node CI, and Docker image builds.

## ✨ Implemented Features

- **Server Setup & Auth**: Connect to any self-hosted PrivateGL server URL, authenticate with username/password (+ 2FA TOTP) or API Key, and persist tokens securely via `flutter_secure_storage` (`X-Client-Type: mobile` JSON refresh token flow).
- **Multi-Space & Role Guardrails**: Switch active Spaces from the AppBar, manage Space settings, and enforce `Owner` / `Editor` / `Viewer` permissions.
- **Photos Timeline & Multi-Select**: Date-grouped grid (`GroupedMediaTimeline`), cursor pagination, quick filter pills (`All Photos`, `Favorites`, `Videos`, `All Ratings`), long-press / `Select` multi-select mode, and floating `MediaSelectionBar` bulk actions.
- **Explore, Moments & Gear**: Explore summary cards, automated Moments & detail timelines, Rating Explorer, People/Places/Tags directories with paginated *View All* screens.
- **World Map**: Interactive clustered map view (`/photos/map-clusters`) with drill-down grids.
- **Albums (`Dir` / `Virtual` / `Smart`)**: Web-style underline tabs, Album detail view with multi-select, and Virtual/Smart Album CRUD.
- **Folders File Manager**: Mixed directory + media grid/list browser with breadcrumbs, in-folder search, sorting (`FolderSortOption`), create/delete empty folders, direct folder upload, and locked directory navigation during multi-select.
- **Web-Aligned Search**: Discovery landing (`Quick Filters`, `Places`, `People`, `Cameras`), 6 interactive filter bottom-sheets (`Search Type` with ML status badge, cascading `Place`, multi-select `People`, `Date`, `Media`, cascading `More/Gear` & scope), *Save as Smart Album*, and bulk actions.
- **Lightbox & Media Info**: Swipe viewer, video playback, 360° equirectangular panorama mode, slideshow, *Find Visually Similar*, Share / Save Original (`share_plus`), and Info sheet (Title/Description edit, EXIF exposure grid, OCR copy, OSM mini-map, interactive People & Tags editing).
- **Local Upload Queue**: Manual upload picker backed by SQLite (`sqflite`) with SHA-256 tracking.

See [plan.md](./plan.md) for the next implementation phases (SSE live sync, AI Assistant, Theme/Security settings, Duplicates/People tools, and Camera Auto-Backup).

---

## 🚀 Running Locally

### Prerequisites
- Flutter SDK (`Dart ^3.14.0`)
- Android Studio / Xcode toolchain (for target device/emulator)
- A running PrivateGL backend (`apps/api`, default `http://<host>:3312`)

### Commands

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
