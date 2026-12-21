# Secret Scan — 2026-12-20

Bagian F: perlindungan script demo/seed/reset. Dokumen ini mencatat hasil scan
pola rahasia di repo `pam-mandiri-annur`. Nilai rahasia **tidak** disalin ke sini.

## Cakupan & metode

- Direktori dipindai: root repo, `src/`, `scripts/`, `prisma/`, `docs/`,
  `public/`, `tools/`.
- Dikecualikan: `node_modules/`, `.next/`, `.git/`, `.pgdata/`, `storage/`
  (sesi WhatsApp terenkripsi), `package-lock.json`, `tsconfig.tsbuildinfo`,
  dan berkas biner/gambar.
- Pola yang dicari:
  - koneksi Postgres dengan user dan password tertanam di URL
  - pasangan user/sandi default PostgreSQL (user `postgres` + sandi yang sama)
  - literal password (kata kunci `password` diikuti `=`/`:` lalu string)
  - penugasan variabel `SESSION_SECRET`
  - literal kata sandi akun demo berawalan `Admin`/`Kasir`/`Teknisi`/`Pencatat`/`Pelanggan`
  - token panjang dalam tanda kutip (≥32 karakter alfanumerik/base64)

## Ringkasan temuan

Total kecocokan mentah: **60**

| Jenis | Jumlah | Status |
| --- | ---: | --- |
| `hardcoded_conn` | 6 | Sebagian besar placeholder/DB uji; lihat rincian |
| `postgres_postgres` | 5 | 1 di script (diperbaiki); sisanya file env/contoh/dokumen |
| `session_secret_assign` | 4 | Hanya di file env lokal & contoh/dokumen |
| `password_literal` | 2 | Di `scripts/sim/run-sim.mjs` — **belum diperbaiki** (di luar scope) |
| `long_token` | 43 | Tidak ada rahasia; false positive (cuid, nama index, nama paket, contoh) |

Setelah perbaikan, pencarian ulang di `scripts/*.mjs` dan `scripts/lib/*.mjs`
untuk kredensial default Postgres dan literal password akun demo
(`Admin`/`Kasir`/`Teknisi`/`Pencatat`/`Pelanggan` + tahun) menghasilkan **0 temuan**.

## Rincian temuan

### 1. Source code — sudah diperbaiki

| Berkas | Baris | Jenis | Tindakan |
| --- | ---: | --- | --- |
| `scripts/check-db.mjs` | 4 | `hardcoded_conn` (kredensial default) | Diperbaiki: koneksi memakai `DATABASE_URL` + `guardReadOnly`; tidak ada credential tertanam. |
| `scripts/demo-seed.mjs` | 24, 29, 40, 51, 62, 168, 403, 404 | password demo literal | Diperbaiki: password diambil dari env `DEMO_ADMIN_PASSWORD` (wajib) dan `DEMO_*_PASSWORD` opsional; gagal bila kosong; tidak lagi mencetak password. |
| `scripts/final-smoke.mjs` | 12, 13 | password demo literal | Diperbaiki: email/password dari `DEMO_ADMIN_*` / `DEMO_CASHIER_*`; `DEMO_ADMIN_PASSWORD` wajib. |
| `scripts/pg.mjs` | 13 | password literal tertanam | Diperbaiki: password dari env `PG_PASSWORD` atau `DATABASE_URL`; tanpa fallback. |

### 2. Source code — belum diperbaiki (di luar scope tugas ini)

| Berkas | Baris | Jenis | Catatan |
| --- | ---: | --- | --- |
| `scripts/sim/run-sim.mjs` | 127 | `password_literal` | Password demo/simulasi tertanam di kode. Berkas ini dipegang agen lain dan dilarang disentuh pada tugas ini, jadi **belum diperbaiki**. Perlu diganti pembacaan env sebelum rilis. |
| `scripts/sim/run-sim.mjs` | 244 | `password_literal` | Literal password lemah pada data simulasi. Sama seperti di atas, **belum diperbaiki** karena di luar scope. |

### 3. File konfigurasi env

| Berkas | Temuan | Status |
| --- | --- | --- |
| `.env` | `DATABASE_URL` dengan kredensial + `SESSION_SECRET` + `WHATSAPP_SESSION_KEY` | File lokal; sekarang diabaikan `.gitignore` (`.env`). Tidak ter-commit. |
| `.env.test` | `DATABASE_URL` DB uji + `SESSION_SECRET` + `WHATSAPP_SESSION_KEY` | File lokal; diabaikan `.gitignore` (`.env.*`). Tidak ter-commit. |
| `.env.example` | pasangan user/sandi default dan placeholder `SESSION_SECRET` | Hanya template contoh, bukan rahasia nyata. Sengaja tetap bisa di-commit (`!.env.example`). Tidak diubah pada tugas ini (di luar scope tulis). |

Catatan: `.env` dan `.env.test` berisi nilai menyerupai kunci nyata untuk
lingkungan dev. Karena tidak pernah masuk Git, tidak ada kebocoran lewat
repositori. Bila file itu pernah dibagikan, sebaiknya nilainya dirotasi.

### 4. Dokumen

| Berkas | Baris | Jenis | Status |
| --- | ---: | --- | --- |
| `DEPLOY.md` | 35–36 | contoh `DATABASE_URL` dengan sandi placeholder + contoh `SESSION_SECRET` | Template dokumentasi; bukan rahasia. Tidak diubah. |
| `docs/simulasi/laporan-simulasi-2026-12-20.md` | 151, 156 | kredensial default Postgres pada contoh perintah DB `_test` | Contoh perintah untuk database uji. Milik laporan agen lain; tidak diubah. |
| `.env.example` | 2–3 | contoh koneksi + placeholder | Template; lihat bagian 3. |

### 5. False positive token panjang

| Berkas | Keterangan |
| --- | --- |
| `docs/simulasi/mobile/hasil-viewport.json` | ID CUID elemen DOM (bukan token). |
| `prisma/migrations/**/migration.sql` | Nama index/constraint panjang dalam tanda kutip. |
| `eslint.config.mjs` | Nama paket `eslint-config-next/core-web-vitals`. |

## Perbaikan `.gitignore`

- `.env` dan `.env.*` diabaikan, dengan pengecualian `!.env.example`.
- `storage/` dan sesi WhatsApp diabaikan (sudah ada).
- `*.dump` dan `*.sql` diabaikan, kecuali `prisma/migrations/**/*.sql`.
- `*.log`, artefak screenshot (`/screenshots/`, `shot-*.png`,
  `/docs/simulasi/**/*.png`).

Verifikasi `git check-ignore`:
- `.env`, `.env.test`, `storage/foo`, `dump.dump`, `foo.sql`, dan
  `docs/simulasi/.../*.png` → terabaikan.
- `.env.example` dan `prisma/migrations/**/migration.sql` → tidak terabaikan.
