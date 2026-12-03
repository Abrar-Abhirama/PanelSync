# PanelSync / Comicly — Requirement Perbaikan & Fitur Baru

Dokumen kerja. Urutan pengerjaan = urutan fase di bagian 7.
Setiap requirement punya ID (mis. `FIX-01`) dan **Selesai jika** (acceptance criteria) supaya bisa dicek.

**Asumsi beban:** 1 VPS, puluhan–ratusan pembaca, 1 proses API + 1 proses worker scraper, Postgres tunggal.
Kalau target lebih besar, bagian "Skala" di tiap requirement perlu dibaca ulang.

---

## Status (2026-12-03)

Keputusan: paywall tamu dihapus · sumber ke-3 = Vortex Scans · AI pipeline mode PR dan **ditunda** · hanya solusi gratis.

| Bagian | Status |
|---|---|
| FIX-01 … FIX-09 | Selesai (FIX-07: MangaDex teruji lewat VPN; di Indonesia DNS ISP memblokirnya. Sumber nonaktif secara default, aktifkan di admin) |
| ARCH-01 multi-sumber, ARCH-02 adapter + registry, ARCH-03 pencocokan + merge/split admin, ARCH-04 worker + ScrapeRun, ARCH-05 cache gambar | Selesai |
| TEST-01 fixture, TEST-02 `npm run check:sources`, TEST-03 test DB | Selesai (fixture detail/chapter Asura belum ada, lihat `__fixtures__/asura/README.md`) |
| UX P1 (latest updates, filter sumber/sort/status/tipe, pemilih sumber, penanda dibaca, preload, keyboard, retry gambar, sumber cadangan, laporan, progress per halaman, tamu tanpa paywall, ganti password) | Selesai |
| UX-03 pencarian toleran typo (pg_trgm), UX-04 halaman Sources, UX-05 trending mingguan, UX-26 kanan-ke-kiri, UX-32 urutan sumber favorit, UX-33 badge chapter baru, FE-01 metadata server (judul/preview) | Selesai |
| Lint frontend | 0 error (5 peringatan `<img>` disengaja: gambar lewat proxy sendiri) |
| Bagian 6 (AI auto-fix) | Ditunda atas permintaan |

## 1. Kondisi sekarang (sebelum perbaikan) (ringkas)

```
Browser (Next.js 16, semua halaman client-side)
   │  fetch('/api/...')  ← diteruskan ke Express oleh reverse proxy VPS (tidak ada di repo)
   ▼
Express :5000
   ├─ /api/comics     list, detail, chapter (+ scrape halaman on-demand), ghost sync (scrape live tiap buka detail)
   ├─ /api/auth       register / login / me (JWT 30 hari, disimpan di localStorage)
   ├─ /api/user       progress, recent, hapus riwayat
   ├─ /api/bookmarks  toggle, list, check
   ├─ /api/admin      stats, start/stop worker (pgrep/pkill), baca scraper.log, CRUD user
   └─ /api/proxy      ambil gambar dari URL apa saja + Referer palsu
        │
        ▼
scraper/
   ├─ ComicSource.js        kontrak adapter (getBrowse / getDetails / getPages)
   ├─ AsuraAdapter.js       curl + cheerio, selector & regex di body text
   ├─ MangaDexAdapter.js    API resmi (dimatikan di worker)
   ├─ workerScrapeAll.js    browse sampai kosong → simpan komik → isi chapter 50 komik/run
   └─ bulkScrape / scrapeChapters / scrapePages   skrip lama, duplikat logika worker
        │
        ▼
Postgres (Prisma 7): User, Comic, Chapter, Page(URL saja), ReadingProgress, Bookmark, ReadingHistory
```

Model data sekarang: **1 Comic = 1 sumber** (`Comic.sourceName`, `Comic.sourceId`). Komik yang sama di dua situs
menjadi dua baris terpisah. Ini hal utama yang harus diubah supaya bisa multi-sumber.

---

## 2. Perbaikan — wajib sebelum dibuka ke publik (P0)

Semua kecil, cepat, dan bisa dikerjakan dalam 1–2 hari.

### FIX-01 Proxy gambar hanya untuk host yang diizinkan
- **Sekarang:** `routes/proxy.js` mengambil URL apa pun tanpa cek dan tanpa login. Server bisa dipakai
  sebagai proxy gratis, atau untuk membaca alamat internal (`localhost`, `169.254.169.254`). Serangan ini disebut SSRF.
- **Requirement:** Host gambar harus cocok dengan `imageHosts` milik adapter yang terdaftar (lihat ARCH-02).
  Hanya `https`, ikuti maksimal 3 redirect, dan cek ulang host setelah redirect. Hanya teruskan `Content-Type` `image/*`.
- **Selesai jika:** `?url=http://localhost:5000/api/health` → 400; gambar Asura dan MangaDex tetap tampil.

### FIX-02 JWT secret wajib ada
- **Sekarang:** 5 file memakai fallback `'super-secret-key-change-me'`. Kalau env lupa diisi, token admin bisa dipalsukan.
- **Requirement:** Satu modul `backend/auth.js` berisi `JWT_SECRET` (throw saat start kalau kosong) dan dua
  middleware `requireAuth` dan `requireAdmin`. Hapus 4 salinan middleware yang ada sekarang.
- **Selesai jika:** server tidak mau start tanpa `JWT_SECRET`; `grep super-secret` kosong.

### FIX-03 Scraper bisa membedakan "diblokir" dan "halaman kosong"
- **Sekarang:** curl tanpa `-f` tetap exit 0 untuk HTTP 403. Halaman challenge Cloudflare lolos cek `length > 100`.
  Parser mengembalikan `[]` dan worker berhenti karena mengira halamannya habis. Tidak ada error yang tercatat.
- **Requirement:** Fetch mengembalikan status HTTP. 403/503 atau body berisi tanda challenge (`Just a moment`,
  `cf-chl`) → lempar `BlockedError`. Worker berhenti hanya pada "kosong yang valid", yaitu HTTP 200, bukan challenge,
  dan parser yakin halaman itu memang daftar kosong.
- **Selesai jika:** dengan HTML challenge sebagai input, log berisi `BLOCKED` dan run ditandai gagal, bukan "selesai 0 komik".

### FIX-04 Halaman chapter tidak tersimpan dobel
- **Sekarang:** `routes/comics.js:119` memakai pola "cek dulu, baru tulis". Dua pembaca yang membuka chapter
  yang sama bersamaan sama-sama menyimpan halaman, jadi gambarnya muncul dua kali. Penyimpanannya juga 1 query per halaman.
- **Requirement:** `@@unique([chapterId, pageNumber])` di `Page` + satu `createMany({ skipDuplicates: true })`.
  Kalau sudah ada halaman dobel di DB, bersihkan dulu dengan migrasi.
- **Selesai jika:** dua request paralel ke chapter kosong menghasilkan N halaman, bukan 2N.

### FIX-05 Ghost Sync tidak boleh men-scrape tiap kali halaman dibuka
- **Sekarang:** setiap kali halaman detail dibuka (oleh pembaca, bot, atau crawler), backend langsung mengambil
  halaman Asura secara live. Tidak ada login, batas, atau jeda. 100 pengunjung = 100 request ke Asura, dan IP VPS cepat diblokir.
- **Requirement:** Tambah `lastSyncedAt` per komik-sumber. Sync hanya jalan kalau sudah lebih dari 30 menit sejak sync terakhir,
  dan hanya 1 sync berjalan per komik dalam satu waktu (cukup kunci di memori proses, karena API hanya 1 proses).
- **Selesai jika:** membuka detail 10× dalam 1 menit menghasilkan ≤ 1 request ke situs sumber.

### FIX-06 Batasi input query
- `limit` di `/api/comics` dan `/api/user/recent` dibatasi maksimal 50 (sekarang `limit=1000000` membuang isi seluruh DB).
- `parseInt` yang hasilnya `NaN` → 400, bukan error Prisma 500.
- Login dan register diberi rate limit sederhana per IP (misal 10 kali per menit, disimpan di memori).

### FIX-07 MangaDex: TLS menyala dan chapter tidak terpotong
- `rejectUnauthorized: false` dihapus. Pengaturan ini mematikan pengecekan sertifikat, sehingga lalu lintasnya bisa disadap (MITM).
- `getChapters` saat ini hanya mengambil 100 chapter pertama. Harus mengikuti `offset` sampai `total`.
- URL gambar `at-home` MangaDex **bersifat sementara**. URL itu jangan disimpan permanen di `Page`; ambil ulang saat chapter dibuka
  (lihat ARCH-02 `pagesExpire`).

### FIX-08 Migrasi database sesuai schema
- **Sekarang:** hanya ada migrasi `init`. Kolom seperti `status`, `altTitles`, `sourceName`, `translator`
  ada di schema tapi tidak ada di migrasi, jadi kemungkinan dibuat dengan `db push`. Deploy baru dengan `migrate deploy` akan rusak.
- **Requirement:** buat migrasi baseline dari schema sekarang. Mulai saat ini semua perubahan lewat `prisma migrate dev`.

### FIX-09 Bersih-bersih (mengurangi kode)
Hapus: `testAsura*.js`, `test_html.html` (pindahkan ke fixture, lihat TEST-01), `test-asura.js` di root,
`scraper.log` dari git (tambahkan ke `.gitignore`), `bulkScrape.js`, `scrapeChapters.js`, `scrapePages.js` (digantikan worker),
`fix_db.js`, `backfill.js` (sekali pakai), import dan dependensi `playwright`, scheduler yang di-comment di `index.js`,
folder `backend/.agents`, `.claude`, `.windsurf`.
`createAdmin.js` dibuat membaca username dan password dari argumen/env, bukan hardcode `password123`.

---

## 3. Arsitektur multi-sumber (P1)

### ARCH-01 Model data: satu komik, banyak sumber
Tujuan: "Solo Leveling" dari Asura dan dari situs B tampil sebagai **satu** komik. Pembaca bisa memilih sumbernya.

```prisma
model Source {                 // satu baris per situs
  id          Int      @id @default(autoincrement())
  key         String   @unique   // "asura", "mangadex"
  name        String             // "Asura Scans"
  enabled     Boolean  @default(true)
  priority    Int      @default(0)   // sumber default kalau pembaca belum memilih
  health      String   @default("OK") // OK | DEGRADED | BROKEN | BLOCKED
  lastOkAt    DateTime?
  lastError   String?
}

model Comic {                  // komik kanonik (yang dilihat pembaca)
  ...field metadata yang ada sekarang...
  normalizedTitle String   @db.Text     // untuk pencocokan antar sumber
  lastChapterAt   DateTime?             // untuk urutan "Latest Updates"
  sources         SourceComic[]
  // sourceId & sourceName DIPINDAH ke SourceComic
}

model SourceComic {            // komik X di situs Y
  id              Int      @id @default(autoincrement())
  comicId         Int
  sourceId        Int
  sourceComicId   String          // slug/uuid di situs sumber
  url             String   @db.Text
  lastSyncedAt    DateTime?
  latestChapter   Float?
  chapters        Chapter[]
  @@unique([sourceId, sourceComicId])
  @@index([comicId])
}

model Chapter {
  sourceComicId   Int             // menggantikan comicId langsung
  chapterNumber   Float
  releasedAt      DateTime?       // DateTime asli, bukan string "2 hours ago"
  pagesFetchedAt  DateTime?
  @@unique([sourceComicId, sourceChapterId])
  @@index([sourceComicId, chapterNumber])
}
```

- `ReadingProgress` menyimpan `comicId` + `chapterNumber` (dan `chapterId` terakhir). Jadi kalau pembaca pindah sumber,
  progress tetap nyambung lewat nomor chapter.
- `Bookmark` dan `ReadingHistory` tetap menunjuk ke `Comic` kanonik.
- **Migrasi data:** setiap `Comic` lama → 1 `SourceComic`, dan `Chapter.comicId` → `sourceComicId`. Tulis sebagai satu migrasi SQL, lalu tes di salinan DB dulu.

### ARCH-02 Kontrak adapter v2 + registry
Satu file per situs di `scraper/sources/<key>.js`. Satu `scraper/registry.js` mengekspor semuanya.
Route dan worker **tidak boleh** lagi memakai `if (sourceName === 'Asura Scans')`.

```js
export default {
  key: 'asura',
  name: 'Asura Scans',
  baseUrl: 'https://asurascans.com',
  imageHosts: ['<host CDN gambar Asura>'],   // dipakai proxy (FIX-01); ambil dari URL gambar di DB
  minDelayMs: 1500,                    // jarak minimal antar request ke situs ini
  pagesExpire: false,                  // true untuk MangaDex
  async browse(page)            {/* → [{ sourceComicId, title, coverUrl, url }] */},
  async latest(page)            {/* opsional: daftar yang baru update */},
  async getComic(sourceComicId) {/* → { meta, chapters: [{ sourceChapterId, number, title, url, releasedAt }] } */},
  async getPages(chapter)       {/* → [imageUrl] */},
  async search(q)               {/* opsional */},
};
```

- **Fetch bersama** di `scraper/http.js`: curl/fetch, retry, jeda `minDelayMs` per sumber, dan klasifikasi error
  (`BLOCKED`, `NETWORK`, `HTTP_<code>`). Logika ini sekarang tertanam di dalam AsuraAdapter.
- **Validasi output bersama** di `scraper/validate.js`: judul tidak kosong, URL valid, nomor chapter berupa angka,
  minimal 1 chapter untuk komik yang ongoing, dan jumlah gambar > 0. Output gagal validasi → `PARSE_ERROR` beserta detailnya.
  **Ini syarat utama untuk pipeline AI di bagian 6.**
- Selector CSS dan regex tiap situs dikumpulkan di bagian atas file adapter sebagai objek `SELECTORS`, supaya perbaikan
  (oleh manusia atau AI) cukup menyentuh satu tempat.

### ARCH-03 Pencocokan komik antar sumber
- `normalizedTitle` = huruf kecil, tanpa tanda baca dan tanpa kata seperti "the" / "(manhwa)".
- Saat komik baru masuk dari sumber B: kalau `normalizedTitle` atau salah satu `altTitles` cocok persis dengan
  komik yang sudah ada → tambahkan `SourceComic` ke komik itu. Kalau tidak cocok → buat `Comic` baru.
- Admin punya tombol **Gabungkan** dan **Pisahkan** untuk memperbaiki salah cocok. Tidak perlu fuzzy matching dulu.
- **Selesai jika:** komik yang sama di 2 sumber tampil sebagai 1 kartu di beranda, dengan badge "2 sumber".

### ARCH-04 Worker scraper yang terjadwal dan tercatat
- Satu proses worker jangka panjang (PM2/systemd), bukan `spawn` dari API. Jadwal per sumber:
  `latest()` tiap 30 menit, `browse()` penuh tiap 24 jam, dan detail hanya untuk komik yang `latestChapter`-nya berubah.
- Tabel `ScrapeRun` (sourceId, startedAt, finishedAt, status, itemsNew, errorType, errorSample) menggantikan `scraper.log`.
  Halaman admin membaca dari tabel ini.
- Start/stop dari admin cukup mengubah flag di DB (`Source.enabled`) atau memasukkan satu job manual.
  `pgrep`/`pkill`/`wmic` dihapus.
- `Comic.lastChapterAt` di-update setiap kali chapter baru masuk.
- **Skala:** satu worker cukup untuk 5–10 sumber dengan jeda per sumber. Queue (BullMQ/Redis) baru diperlukan
  kalau 1 worker tidak lagi selesai dalam 30 menit.

### ARCH-05 Cache gambar
- Proxy mengirim `Cache-Control: public, max-age=604800, immutable`, sehingga browser dan CDN/Cloudflare di depan VPS
  tidak meminta ulang gambar yang sama.
- Tidak menyimpan file gambar di disk dulu. Ini tetap sesuai rencana awal: hanya URL.

---

## 4. Fitur pembaca (P1–P2)

Prioritas **P1** = yang membuat pembaca betah dan kembali lagi. **P2** = nilai tambah.

### Beranda & penjelajahan
| ID | Fitur | Prioritas | Catatan |
|---|---|---|---|
| UX-01 | **Latest Updates** asli: urut berdasarkan `lastChapterAt`, menampilkan 2–3 chapter terbaru per kartu beserta waktunya ("2 jam lalu") | P1 | Sekarang urut `id asc`, sehingga judul "Latest Updates" tidak sesuai isinya |
| UX-02 | Halaman **Semua Komik / gabungan** dengan filter: sumber (multi-pilih), genre, status, tipe (manga/manhwa/manhua); urutan: terbaru, rating, A–Z, paling banyak dibaca | P1 | Filter sumber diambil dari tabel `Source`, bukan hardcode di `<select>` |
| UX-03 | Pencarian yang ikut mencari di `altTitles`, dengan saran saat mengetik (debounce) | P1 | Pakai index trigram Postgres (`pg_trgm`) kalau data > 10k |
| UX-04 | Halaman per sumber `/source/[key]`: daftar komik dari satu situs + status kesehatan sumber | P2 | |
| UX-05 | Populer minggu ini (hitung dari `ReadingHistory` 7 hari) | P2 | |

### Detail komik
| ID | Fitur | Prioritas |
|---|---|---|
| UX-10 | **Pemilih sumber**: tab/dropdown "Asura (120 ch) · Situs B (118 ch)". Default = sumber dengan chapter terbanyak/terbaru, atau pilihan terakhir pembaca | P1 |
| UX-11 | Penanda chapter sudah dibaca (abu-abu) dan tombol "Lanjut Ch. 45" | P1 |
| UX-12 | Daftar chapter: urutan naik/turun dan cari nomor chapter | P1 |
| UX-13 | Bookmark menampilkan jumlah chapter belum dibaca | P1 |

### Reader
| ID | Fitur | Prioritas | Catatan |
|---|---|---|---|
| UX-20 | Preload 2–3 gambar berikutnya + gambar pertama chapter berikutnya | P1 | |
| UX-21 | Gambar gagal → tombol "Muat ulang". Kalau chapter rusak di sumber ini → tawarkan chapter yang sama dari sumber lain | P1 | Ini keuntungan nyata dari multi-sumber |
| UX-22 | Progress per halaman tersimpan (`pageNumber` sudah ada di schema tapi belum dikirim frontend); buka lagi → lanjut di posisi terakhir | P1 | |
| UX-23 | Navigasi keyboard (←/→, spasi) dan "chapter berikutnya" otomatis di akhir long strip | P1 | |
| UX-24 | Tombol **Laporkan chapter rusak** → tersimpan ke tabel `Report` dan terlihat di admin | P1 | Juga menjadi input untuk pipeline AI |
| UX-25 | Ganti sumber di tengah membaca (dropdown di header reader) | P2 | |
| UX-26 | Mode kanan-ke-kiri untuk manga | P2 | |

### Akun
| ID | Fitur | Prioritas | Catatan |
|---|---|---|---|
| UX-30 | **Pembaca tamu bisa membaca**, progress disimpan di `localStorage`; saat login, progress digabung ke akun | P1 | Paywall "1 chapter gratis" saat ini hanya cookie di browser (mudah dilewati) dan membuat pembaca pergi. **Butuh keputusan kamu**, lihat bagian 8 |
| UX-31 | Ganti password sendiri | P1 | Saat ini hanya admin yang bisa |
| UX-32 | Pengaturan sumber favorit (urutan prioritas sumber per user) | P2 | |
| UX-33 | Notifikasi chapter baru untuk komik yang di-bookmark (in-app dulu, push/email nanti) | P2 | |

### Teknis frontend
- FE-01 (P2) Halaman detail komik dan daftar dirender di server (Server Component) supaya cepat terbuka pertama kali
  dan bisa ditemukan Google. Halaman reader dan akun tetap client.
  *Catatan:* proyek ini memakai Next.js 16. Baca `frontend/node_modules/next/dist/docs/` sebelum mengubah (lihat `frontend/AGENTS.md`).
- FE-02 (P1) Satu helper `api()` di frontend (menambahkan token, menangani 401 → logout) untuk menggantikan ±25 `fetch` yang tersebar.
- FE-03 (P1) Konfigurasi reverse proxy `/api` → `:5000` dimasukkan ke repo (`deploy/nginx.conf` atau `rewrites` di Next), supaya setup VPS bisa diulang.

---

## 5. Test (sejalan dengan P0–P1)

- **TEST-01** Fixture per sumber: `scraper/sources/__fixtures__/<key>/{browse,comic,chapter}.html` (HTML asli yang disimpan).
  Test `node:test` menjalankan adapter pada fixture dan memeriksa hasilnya dengan `validate.js`. Tanpa dependensi baru.
- **TEST-02** Smoke test live per sumber: `npm run check:sources` mengambil 1 halaman browse, 1 komik, dan 1 chapter dari situs asli,
  lalu memvalidasi hasilnya. Dijalankan worker sekali per jam → mengisi `Source.health`.
- **TEST-03** Test API untuk FIX-01 (host ditolak), FIX-02 (start gagal tanpa secret), dan FIX-04 (request paralel tidak dobel).

---

## 6. Pipeline perbaikan otomatis dengan AI (P3, dikerjakan TERAKHIR)

Tujuan: kalau situs sumber mengubah struktur HTML, adapter diperbaiki otomatis.

### Prasyarat (harus sudah ada dulu)
ARCH-02 (adapter per file + `SELECTORS` + validasi), TEST-01 (fixture), TEST-02 (smoke test), ARCH-04 (`ScrapeRun` + `Source.health`).
Tanpa ini, AI tidak bisa membedakan "situs berubah" dari "kena blokir", dan tidak ada cara memastikan perbaikannya benar.

### Alur
```
Smoke test (tiap jam) ── OK ──► selesai
        │ gagal
        ▼
Klasifikasi error (kode biasa, tanpa AI)
   BLOCKED / NETWORK / HTTP 5xx ─► tandai sumber BLOCKED, coba lagi nanti. JANGAN panggil AI.
   PARSE_ERROR (HTTP 200, bukan challenge, validasi gagal) ─► lanjut
        │
        ▼
Kumpulkan bahan: file adapter, HTML baru (dipangkas: tanpa <script>/<style>, maks ~50 KB),
fixture lama + hasil validasi lama, pesan error validasi
        │
        ▼
Gemini (model Flash): "Ubah HANYA file scraper/sources/<key>.js agar lolos validasi"
        │ patch
        ▼
Penjaga (kode biasa):
   - diff hanya menyentuh scraper/sources/<key>.js
   - tidak ada import baru, require, child_process, fs, eval, fetch ke host lain
   - ukuran diff < 150 baris
        │ lolos
        ▼
Jalankan di sandbox (container tanpa akses DB/secret):
   - test fixture LAMA (boleh gagal, karena strukturnya memang berubah) → HTML baru disimpan sebagai fixture BARU
   - smoke test live harus lolos
   - hasil dibanding data DB: judul/jumlah chapter untuk 5 komik acak harus mirip
        │ lolos               │ gagal (maks 3 percobaan)
        ▼                     ▼
Commit ke branch          Sumber ditandai BROKEN, admin diberi notifikasi
autofix/<key>-<tanggal>
        │
        ▼
Push → CI menjalankan semua test → deploy otomatis HANYA kalau CI hijau
Notifikasi ke admin berisi diff + tombol rollback (git revert + redeploy)
```

### Aturan keamanan pipeline
- **AI-SEC-01** HTML hasil scraping adalah input tidak tepercaya dan bisa berisi teks yang menyuruh AI melakukan sesuatu (prompt injection).
  Karena itu pembatasan diff, larangan import baru, dan sandbox **wajib**, bukan opsional.
- **AI-SEC-02** Token git dan Gemini hanya ada di job pipeline, tidak di proses API/worker. Token git hanya boleh push ke branch `autofix/*`.
  Merge ke `main` dilakukan CI setelah test hijau, bukan oleh AI.
- **AI-SEC-03** Batas biaya: maksimal N panggilan Gemini per sumber per hari (misal 5). Batas ini disimpan di DB.
- **AI-SEC-04** Kill switch: env `AUTOFIX_ENABLED=false` mematikan pipeline sepenuhnya.
- **AI-SEC-05** Mulai dengan mode **PR saja** (manusia klik merge) selama 2–4 minggu. Auto-merge baru dinyalakan setelah
  tingkat keberhasilannya terlihat dari riwayat.

### Selesai jika
Ubah satu selector di fixture dan mock situs sehingga smoke test gagal → pipeline membuat branch, CI hijau, deploy berjalan,
dan smoke test kembali OK, tanpa campur tangan manusia, dalam < 15 menit.

---

## 7. Urutan pengerjaan

| Fase | Isi | Perkiraan |
|---|---|---|
| **0. Aman** | FIX-01 … FIX-09 | 1–2 hari |
| **1. Fondasi multi-sumber** | ARCH-01, ARCH-02 (pindahkan Asura + MangaDex ke kontrak baru), TEST-01, FE-02, FE-03 | 4–6 hari |
| **2. Operasional scraper** | ARCH-04, ARCH-05, TEST-02, ARCH-03 + tombol gabung di admin | 3–4 hari |
| **3. Fitur pembaca P1** | UX-01/02/03, UX-10…13, UX-20…24, UX-30/31 | 5–7 hari |
| **4. Tambah sumber** | Sumber ke-3, ke-4, … Utamakan yang punya API atau tanpa Cloudflare | ±1 hari/sumber |
| **5. Fitur P2** | UX-04/05, UX-25/26, UX-32/33, FE-01 | sesuai waktu |
| **6. Auto-fix AI** | Bagian 6 | 4–6 hari |

Setiap fase selesai jika semua "Selesai jika" di dalamnya lolos dan test hijau.

---

## 8. Keputusan yang perlu kamu ambil

1. **Paywall tamu (UX-30):** hapus dan biarkan tamu membaca bebas (saran), atau pertahankan batasnya tapi pindahkan ke server?
2. **Sumber berikutnya:** situs mana saja? Ini menentukan apakah curl cukup atau perlu browser headless/solver untuk situs ber-Cloudflare.
3. **Auto-merge AI:** setuju mulai dari mode PR dulu (AI-SEC-05)?
4. **Hosting:** IP VPS datacenter sering diblokir Cloudflare. Pilihannya: proxy residensial (berbayar), atau Cloudflare Worker sebagai perantara fetch.

## 9. Di luar cakupan (sengaja tidak dikerjakan dulu)
Redis, antrean job, microservice, aplikasi mobile, komentar/sosial, upload komik sendiri, menyimpan file gambar di storage sendiri.

## 10. Catatan risiko
Scraping situs scanlation memiliki risiko hak cipta dan melanggar ToS situs sumber. Situs bisa memblokir IP atau
meminta takedown. Pertimbangkan ini sebelum membuka app ke publik secara luas.
