# PrivateGL Mobile (`apps/mobile`) — Status & Development Plan

Roadmap dan catatan arsitektur untuk pengembangan **PrivateGL Mobile** (Flutter) agar tetap selaras dengan **PrivateGL Web** (`apps/web`) dan backend (`apps/api`).

---

## 1. Status Implementasi Saat Ini (Verified)

### Fondasi, Auth & Multi-Space
- [x] **Server Setup & Dual Auth** (`lib/features/server_setup/`, `lib/features/auth/`): koneksi server URL dinamis, login username/password, dukungan 2FA challenge, login API Key, dan token refresh khusus mobile (`X-Client-Type: mobile`).
- [x] **Spaces & Role Enforcement** (`lib/features/spaces/`): Space switcher di AppBar, manajemen Space, dan pembatasan aksi UI berdasarkan `SpaceRole` (`owner` / `editor` / `viewer`).
- [x] **Design Tokens & Theme Foundation** (`lib/core/theme/app_tokens.dart`, `app_theme.dart`): semantic palette `AppPalette.dark` & `AppPalette.light` selaras dengan `tokens.css` Web.

### Galeri, Eksplorasi & Viewer
- [x] **Photos Timeline** (`lib/features/timeline/`): cursor pagination, date-grouped grid (`GroupedMediaTimeline`), filter pills (`All Photos`, `Favorites`, `Videos`, `All Ratings`), dan multi-select bulk actions.
- [x] **Explore, Moments & Gear Lab** (`lib/features/explore/`): ringkasan Explore, Moments banner & detail, Rating Explorer, Top People, Places, Tags, serta layar *View All* dengan pagination (`PaginatedDirectoryView` / `PaginatedTimelineView`).
- [x] **Interactive World Map** (`lib/features/map/`): cluster map (`/photos/map-clusters`) dengan tile & daftar media per cluster.
- [x] **Albums** (`lib/features/albums/`): tab `Dir`, `Virtual`, dan `Smart` dengan *WebUnderlineTabBar*, Album Detail, serta CRUD Virtual/Smart Album.
- [x] **Folders File Manager** (`lib/features/folders/`): tampilan campuran subdirectory + media (Grid & List), breadcrumbs + Up, filter dalam folder, sort (`FolderSortOption`), create/delete empty folder, upload langsung ke folder aktif, serta proteksi directory card/row dinonaktifkan saat mode `Select` aktif.
- [x] **Web-Aligned Search** (`lib/features/search/`): Discovery Landing (`Quick Filters`, `Places`, `People`, `Cameras`), 6 filter pills bottom-sheet (`Search Type` + badge status ML, cascading `Place`, multi-select `People`, `Date`, `Media`, cascading `More/Camera` + scope), live debounced search, *Save as Smart Album*, dan multi-select.
- [x] **Multi-Select & Bulk Actions** (`lib/common/widgets/media_selection_bar.dart`, `bulk_action_sheets.dart`): pemilihan banyak item di Photos, Folders, Search, Album Detail, Archive, dan Trash (`Favorite`, `Rate`, `Add/Remove Album`, `People`, `Tags`, `Move Folder`, `Share / ZIP`, `Archive`, `Unarchive`, `Trash`, `Restore`, `Delete Forever`).
- [x] **Lightbox & Media Info** (`lib/features/lightbox/`): swipe antar media, video player, 360° equirectangular panorama viewer, favorite & rating cepat, slideshow + pengatur interval, *Find Visually Similar*, Share / Save Original, dan Info sheet (inline Title/Description edit, EXIF 4 kolom, salin OCR, mini-map OSM + *Open Map*, serta tambah/hapus People & Tags).
- [x] **Upload Queue & Local DB** (`lib/core/storage/local_database.dart`, `lib/core/upload/`): antrean upload berbasis SQLite (`privategl_mobile.db`) dengan hash SHA-256 dan pemantauan progres di `Settings` & AppBar.

### Build, Ignore & Isolasi CI
- [x] `.gitignore` (`apps/mobile`, `android`, `ios`, dan root) sudah mengecualikan `.dart_tool/`, build output, APK/AAB/IPA, keystore, local env, dan artefak cache IDE.
- [x] `apps/mobile` sudah dikecualikan dari Docker build context ([`/.dockerignore`](../../.dockerignore)) dan trigger CI Node/Python ([`ci.yml`](../../.github/workflows/ci.yml)).

---

## 2. Roadmap Selanjutnya

### Phase 1 — Real-Time Live Sync (SSE) & Lightbox Quick Polish
- [ ] **SSE Client (`GET /api/v1/events`)**
  - Bangun service `EventSource` berbasis `Dio` stream dengan auth `?token=` / `X-Space-Id` dan auto-reconnect backoff.
  - Sinkronkan event `MEDIA_UPDATED`, `MEDIA_DELETED`, `ALBUM_UPDATED`, `SCAN_PROGRESS`, `TAG_UPDATED`, `PEOPLE_UPDATED` ke `timelineProvider`, `FoldersBrowserScreen`, `AlbumsScreen`, dan `LibrariesScreen`.
- [ ] **Lightbox Action Parity**
  - Tambahkan aksi langsung di Lightbox: *Add to Album*, *Move to Folder* (Owner), *Unarchive* (saat item di Archive), *Restore / Delete Forever* (saat item di Trash), dan *Copy Disk Path*.
  - Hubungkan *Find Visually Similar* agar langsung membuka `SearchPage(initialFilters: ...)` jika pengguna ingin menggabungkan pencarian visual dengan filter lain.

### Phase 2 — Settings, Theme Switcher & Account Security
- [ ] **Theme Mode Switcher**: simpan pilihan `System` / `Dark` / `Light` di `SecureTokenStorage` / preferensi lokal dan hubungkan ke `MaterialApp.themeMode` di `lib/app.dart` menggunakan `AppPalette.light` & `AppPalette.dark`.
- [ ] **Account & Security Screen**:
  - Ubah nama profil / password (`PATCH /auth/profile`).
  - Lihat dan cabut sesi perangkat aktif (`GET /auth/sessions`, `DELETE /auth/sessions/:id`).
  - Setup / verifikasi / nonaktifkan 2FA TOTP & recovery codes.
  - Kelola API Keys (`GET/POST/DELETE /api-keys`).
- [ ] **Space ML Profile & Admin Overview**: tampilkan status worker/engine ML (`/ml/status`) dan pengaturan `mlConfig` per Space untuk Owner.

### Phase 3 — AI Assistant (`apps/web/src/features/assistant` Parity)
- [ ] **Assistant Chat Screen & Drawer/Sheet**: halaman chat interaktif dengan streaming respons, riwayat percakapan, dan kartu preview media yang bisa langsung dibuka di Lightbox.
- [ ] **"Ask AI" Contextual Handoff**: tambahkan tombol *Ask AI* di menu Lightbox (`more_vert`) dan `MediaSelectionBar` (maks. 6 item terpilih, selaras dengan Web).

### Phase 4 — People Tools, Duplicates Cleaner & Photo Editing
- [ ] **People Management**: rename orang (`PATCH /people/:id`), merge dua profil orang (`POST /people/merge`), dan antrean review *unassigned faces* (`/explore/summary` -> `unassignedFacesCount`).
- [ ] **Duplicate Cleaner**: tampilan grup duplikat beserta ukuran hemat ruang (`duplicateGroupsCount`, `duplicateReclaimableBytes`) untuk review & hapus salinan berlebih.
- [ ] **Media Editor (Lightbox)**: dukungan rotate (90°/180°/270°), crop, dan AI prompt edit (`POST /photos/:id/edit/ai-preview`, `POST /photos/:id/edit`).

### Phase 5 — Mobile Auto-Backup & Release Hardening
- [ ] **Camera Folder Auto-Backup**:
  - Pemilih album/folder lokal di HP untuk sinkronisasi otomatis ke Library + target path pilihan.
  - Background worker terjadwal dengan opsi constraint (`Wi-Fi only`, `While charging`) memanfaatkan deduplikasi SHA-256 di `local_database.dart`.
- [ ] **Production Release Pipeline**:
  - Setup release keystore Android (`android/key.properties`, tetap ter-ignore Git) dan konfigurasi R8 (`isMinifyEnabled = true`, `isShrinkResources = true`) + `--split-per-abi` / `.aab`.
  - Opsional: tambahkan workflow GitHub Actions khusus `apps/mobile` (`flutter analyze`, `flutter test`, build APK/AAB) saat siap masuk pipeline.
