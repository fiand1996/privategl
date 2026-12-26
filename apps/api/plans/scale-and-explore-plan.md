# PrivateGL Scale & Explore Architecture Plan (100k → 1M+ Media)

> [!NOTE]
> **Baseline (71,896 media Artwork Space, ~1.44M `media_tags`)**:
> - Sebelum optimasi batch 1 (`9559a10`): `/explore/summary` `5–6s (×2)` + `/moments` `7–9s (×2)`.
> - Sesudah optimasi batch 1: `/explore/summary` `~1s+ (×1)` + `/moments` `~1s+ (×1)` (halaman lain belasan–ratusan ms).
> - **Tujuan plan ini**: menghilangkan seluruh bottleneck **O(N)** agar performa tetap datar (**< 50–100 ms**) baik di 10k, 100k, maupun 1M+ media tanpa bergantung pada *cache workaround*.

---

## Ringkasan 4 Fase Utama

```mermaid
flowchart LR
    P1["Fase 1: Pecah /explore/summary<br/>(Granular Endpoints + Progressive UI)"]
    P2["Fase 2: Incremental Rollups<br/>(O(1) Tag, Stats, Gear & Places)"]
    P3["Fase 3: Hot/Cold Table Split<br/>(Pecah metadata_json & ocr_text)"]
    P4["Fase 4: SQLite Read Workers<br/>(worker_threads WAL Non-Blocking)"]

    P1 --> P2 --> P3 --> P4
```

| Fase | Target Masalah | Dampak Utama | Risiko / Effort |
|---|---|---|---|
| **Fase 1** | God endpoint `/explore/summary` saling menyandera & invalidasi boros | Section tampil progresif, cache & SSE invalidation per domain, lazy-load below-the-fold | Rendah–Sedang |
| **Fase 2** | Query `O(N)` di `ExploreService` & `TagService` (scan 72k–1M media & jutaan `media_tags`) | Latency **O(1) / O(log N)** (< 5–20 ms) konstan di skala jutaan media | Sedang |
| **Fase 3** | Tabel `media_items` gemuk di disk karena `metadata_json` & `ocr_text` | Ukuran B-tree utama mengecil drastis, OS page-cache hit naik di seluruh aplikasi | Sedang (migrasi DB) |
| **Fase 4** | `better-sqlite3` synchronous memblokir event loop Express | Query analitik berat tidak pernah mengganggu timeline, thumbnail, atau video stream | Sedang |

---

## Fase 1 — Pecah God Endpoint `/api/v1/explore/summary` *(✅ Selesai)*

### Masalah Saat Ini
`/api/v1/explore/summary` menggabungkan 7 domain sekaligus dalam 1 request:
1. Quick Highlights & Ratings (Favorites, 5-Star, Videos, Rating 1–5)
2. Duplicate Finder stats
3. People & Unassigned Faces
4. Formats & Metadata Topics
5. Places & Pending Geocode count
6. Camera & Lens Gear (EXIF)
7. Top Tags

Akibatnya: 1 section berat menyandera seluruh halaman di `<Skeleton>`, 1 perubahan kecil (misal rename 1 person / tambah 1 tag) memaksa hitung ulang semua 7 domain, dan section bawah (*below the fold*) ikut memperlambat *initial load*.

### Target Desain Endpoint *(Diimplementasi)*
Manfaatkan endpoint yang sudah ada + pecah sisanya menjadi endpoint kecil per domain (dan hapus `/api/v1/explore/summary`):

| Section di Explore | Endpoint Target | Status |
|---|---|---|
| Highlights, Ratings & Topics | `GET /api/v1/explore/highlights` | ✅ Selesai |
| Moments | `GET /api/v1/moments` | ✅ Sudah terpisah |
| Duplicate Finder Banner | `GET /api/v1/explore/duplicates/summary` | ✅ Selesai |
| People & Unassigned Faces | `GET /api/v1/explore/people-summary` | ✅ Selesai |
| Places | `GET /api/v1/explore/places?page=1&limit=12` (+ O(log N) probe) | ✅ Selesai |
| Camera & Lens Gear | `GET /api/v1/explore/gear` | ✅ Selesai |
| Top Tags | `GET /api/v1/tags?page=1&limit=20` (+ SWR cache) | ✅ Selesai |

### Cache & SSE Invalidation Per-Domain *(Diimplementasi)*
- `TAG_UPDATED` → hanya invalidate / SWR cache `tags` (tidak menyentuh `highlights`, `gear`, `places`, `duplicates`, `people`).
- `PEOPLE_UPDATED` → hanya invalidate / SWR cache `people-summary`.
- `ALBUM_UPDATED` → hanya invalidate `highlights`.
- `SCAN_COMPLETED` / `MEDIA_DELETED` / `MEDIA_UPDATED` → invalidate domain terkait.

### Frontend & Mobile Compatibility *(Diimplementasi)*
- **Web (`ExploreView.tsx` & `SearchView.tsx`)**:
  - Render per-section dengan skeleton lokal masing-masing + lazy-load `IntersectionObserver` (`rootMargin: 300px`) untuk **Camera & Lens Gear** dan **Tags Collection**.
  - Aktifkan `restorePolicy: "always"` pada `useViewRestoration` di `ExploreView.tsx`.
  - `SearchView.tsx` hanya memanggil `/explore/highlights` + `/explore/places?limit=6`.
- **Mobile (`apps/mobile`)**:
  - `ExploreScreen` dan `SearchScreen` langsung dimigrasikan ke endpoint granular baru dan `/api/v1/explore/summary` dihapus bersih.
  - Minimum compatibility bounds dinaikkan ke `MIN_MOBILE_VERSION: 0.3.0` (API) & `kMinSupportedServerVersion: 0.10.0` (Mobile `0.3.0+300`).

---

## Fase 2 — O(1) Materialized Rollups & Read-Only WAL Worker *(✅ Selesai)*

> [!IMPORTANT]
> Ini kunci utama agar performa **tidak melambat seiring bertambahnya media** (100k → 1M+ item), tanpa risiko *counter drift* dari `+1/-1` manual dan tanpa menyentuh logic Scanner maupun ML Indexer.

### 2.1 Materialized Counts pada `tags` & `people` (`0038_explore_materialized_rollups.sql`)
- Kolom `active_media_count INTEGER NOT NULL DEFAULT 0` + index komposit:
  - `idx_tags_space_active_count (space_id, active_media_count, name)`
  - `idx_people_space_active_count (space_id, is_hidden, active_media_count, name)`
- **Upgrade-safe**: sebelum backfill awal selesai (`tags_counts_synced_at` / `people_counts_synced_at` masih `NULL`), `TagService.list` dan `PeopleService.list` otomatis fallback ke live covering-index query agar UI tidak pernah menampilkan angka `0` palsu.
- Setelah synced, `TagService.list` & `PeopleService.list` membaca langsung dari index `tags` / `people` tanpa `JOIN` ke `media_tags` / `media_faces` (tetap konstan **< 5–8 ms** meskipun ada item di Trash/Archive).

### 2.2 Snapshot Per-Space (`space_explore_snapshots`) & Read-Only WAL Worker
- Tabel `space_explore_snapshots` menyimpan 1 baris per Space (`highlights_json`, `duplicates_json`, `gear_json`, `unassigned_faces_count`, `tags_counts_synced_at`, `people_counts_synced_at`, `dirty_domains`, `updated_at`), bertahan lintas restart container.
- Rebuilder dijalankan di background lewat **`worker_threads` read-only SQLite WAL** (`explore-rollup.worker.ts` + `explore-rollup.service.ts`):
  - Compute agregasi berat jalan di worker thread terpisah (`{ readonly: true }`, `busy_timeout = 5000`), sementara main thread hanya menerapkan snapshot + differential update (`WHERE active_media_count != ?`) dalam 1 transaksi singkat.
  - Dipicu terpusat lewat SSE event listener (debounce 2s untuk mutasi manual, 1s untuk `SCAN_COMPLETED`, throttle 20s untuk batch ML; `dirty_domains` dipersist di SQLite sehingga aman terhadap restart di tengah batch).
  - Aksi manual People/Face (`merge`, `assignFace`, `removeFace`, `assignExistingFace`) langsung memanggil `ExploreRollupService.refreshManualPeopleDelta` agar badge *Unassigned Faces* langsung akurat.
- **Mobile (`ExploreScreen`)**: ditambah Riverpod `exploreSessionProvider` (tab return 0 ms), progressive `_ExploreSkeletonCard`, dan Wave 1 (`highlights` diprioritaskan) → Wave 2 (`gear`, `tags`).

### Hasil Benchmark Nyata (Disk WAL DB, 72.000 Artwork · 6.000 Tags · 1.440.000 `media_tags` · 1.500 People · 60.000 `media_faces`)
- Rebuild full 72k di worker thread: **538 ms**, **max Express event-loop lag: 5.9 ms**.
- Latency read pasca-rollup (konstan **O(1) / O(log K)**, termasuk saat ada item Archive & Trash):
  - `GET /explore/highlights`: **0.68 ms**
  - `GET /explore/duplicates/summary`: **0.31 ms**
  - `GET /explore/gear`: **0.23 ms**
  - `GET /explore/people-summary`: **4.61 ms**
  - `GET /tags?page=1&limit=20`: **7.59 ms** (sebelumnya **2.049 ms**; dengan Archive+Trash **4.94 ms**)
  - `GET /tags?search=tag_12`: **2.61 ms**
  - `GET /people?limit=48`: **2.00 ms**

---

## Fase 3 — Hot / Cold Table Split pada `media_items`

### Masalah Saat Ini
`media_items` menyimpan 51 kolom dalam satu B-tree, termasuk kolom teks panjang:
- `metadata_json` (EXIF/FFprobe JSON penuh, sering 1–10 KB per baris)
- `ocr_text` (bisa ratusan byte hingga beberapa KB pada dokumen/screenshot)

Di 100k–1M media, kolom dingin ini membuat file B-tree `media_items` membengkak ratusan MB hingga multi-GB sehingga setiap query non-covering membaca jauh lebih banyak halaman disk.

### Solusi
1. Buat tabel satelit 1:1 `media_metadata`:
   - `media_id TEXT PRIMARY KEY REFERENCES media_items(id) ON DELETE CASCADE`
   - `metadata_json TEXT`
   - `ocr_text TEXT`
2. Simpan flag ringan `has_ocr INTEGER NOT NULL DEFAULT 0` di `media_items` (supaya filter & rollup OCR tidak perlu menyentuh tabel `media_metadata`).
3. Migrasi data bertahap / sekali jalan saat startup migration + `VACUUM` opsional di panduan maintenance.
4. Hanya endpoint detail (`GET /photos/:id`, transcode probe, OCR detail, FTS sync) yang membaca `media_metadata`.

---

## Fase 4 — Non-Blocking SQLite Read Worker Pool (`worker_threads`)

### Masalah Saat Ini
`better-sqlite3` berjalan **synchronous** di thread utama Node.js. Satu query berat berdurasi 500 ms–2 detik (misal rebuild rollup, Near-Duplicates, Pixel-Duplicates scan, atau cold Moments) akan membekukan seluruh Express event loop — membuat request lain (`/photos`, `/thumbnail`, `/stream`, `/events`) ikut antre.

### Solusi
1. Jalankan pool kecil (misal 2–4 thread) `worker_threads` yang masing-masing membuka koneksi SQLite **read-only** (`new Database(dbPath, { readonly: true })`) memanfaatkan **SQLite WAL concurrent readers**.
2. Rutekan query analitik/read berat (rebuild Explore rollup, `MomentService` cold compute, Near/Pixel Duplicates computation, Map clustering besar) ke read worker pool.
3. Jalankan `PRAGMA optimize;` secara berkala (misal saat startup/idle harian) agar `sqlite_stat1` selalu akurat di produksi sehingga query planner SQLite tidak salah pilih index.

---

## Checklist Verifikasi & Benchmark (Saat Eksekusi Nanti)
- [ ] Tambah benchmark script terisolasi (`DATABASE_URL=:memory:` + temp disk DB) untuk skala **100k, 250k, dan 500k media** dengan `metadata_json` realistis.
- [ ] Target metrik pada 250k+ media (disk DB, cold cache):
  - `/explore/highlights`: **< 10 ms**
  - `/explore/tags` (top 20): **< 5 ms**
  - `/explore/gear`: **< 10 ms**
  - `/explore/duplicates/summary`: **< 30 ms**
  - `/moments`: **< 50 ms**
  - Event loop lag Express saat query analitik jalan: **< 10 ms**
- [ ] Pastikan kompatibilitas `apps/mobile` terjaga (atau di-upgrade sejalan di Fase 1).
