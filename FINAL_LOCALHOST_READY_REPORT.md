# LAPORAN AKHIR — Penutupan temuan staging + validasi lokal + server localhost

Tanggal: 2026-12-20
Repo: `pam-mandiri-annur/`
Verdict: **READY FOR STAGING** (belum READY FOR PRODUCTION — blocker production masih ada, lihat §4)
Database yang disentuh: hanya `pam_mandiri_annur_test` (PostgreSQL lokal, port 55432). DB `pam_mandiri_annur` tidak pernah diakses/diubah.

---

## 1. Ringkasan perubahan yang benar-benar dilakukan

### A. Backup/restore & staging checklist
- `pg_dump`/`pg_restore` **tidak tersedia** di mesin Windows lokal (paket `embedded-postgres` hanya membawa `initdb`, `pg_ctl`, `postgres`). Uji full dump/restore lokal: **NOT TESTED**, didokumentasikan.
- `DEPLOY.md`:
  - §11.0 tabel dua strategi: **FULL RESTORE** (dump `-Fc` → database baru kosong, tanpa `migrate deploy` dulu, tanpa `--clean`) vs **SCHEMA+DATA MIGRATION** (terpisah).
  - §11.1 judul jadi "Full restore ke database staging/restore yang kosong"; perintah `pg_restore ... --no-owner --no-privileges --exit-on-error`; `migrate status` hanya baca.
  - Bagian **anonimisasi wajib** sebelum data production dipakai di staging (nama/telepon, hash sandi, `TRUNCATE "Session"`, outbox/sesi WhatsApp tidak disalin, AuditLog).
  - §11.3 jadwal restore ke DB kosong `pam_mandiri_annur_restore_test`; catatan NOT TESTED lokal.
- `STAGING_CHECKLIST.md`: item backup/restore (strategi §11.0, `--exit-on-error`, anonimisasi), rate limit (uji dari IP asli + XFF palsu butuh Nginx staging nyata), CSP (`style-src 'unsafe-inline'` dicatat sebagai risiko residual, bukan "CSP ketat"; langkah verifikasi browser nyata + pantau Console).

### B. Rate limit / TRUST_PROXY
- `src/lib/rate-limit.ts` `clientIp()` hanya percaya `X-Forwarded-For` bila `TRUST_PROXY=1` (`X-Real-IP` dicek sebelum XFF saat TRUST_PROXY aktif; default null). Tanpa TRUST_PROXY, XFF palsu diabaikan.
- `src/lib/audit.ts` memakai `clientIp()`.
- Persistensi percobaan login di PostgreSQL (`login_attempts`).
- Unit test `client-ip`: **7/7 lulus**.
- Rate limit lewat reverse proxy Nginx nyata: **NOT TESTED**.

### C. CSP
- Nonce per-request + `strict-dynamic` dipertahankan; `unsafe-eval` hanya ada di dev. `force-dynamic` di root layout dipertahankan.
- Inline style React masih ada (4 elemen di `/pelanggan`, chart/progress bar) → `style-src 'unsafe-inline'` **tidak dihapus**, dicatat risiko residual.
- Verifikasi browser nyata (Chrome via tool browser):
  - `/login` 200, form login → `/dashboard` tampil (Piutang **Rp259.000**, Penerimaan hari ini **Rp135.000**, Pelanggan aktif **5**).
  - `/tagihan` → tombol "Batalkan" membuka panel "Alasan pembatalan" + "Batalkan tagihan"/"Batal"; ditutup via "Batal".
  - `/pelanggan` → tombol "Buka menu" membuka `role=dialog aria-label="Menu navigasi"`; **Escape menutup** (`dialogMasihTerbuka:false`).
  - **Console: 0 error, 0 pelanggaran CSP** (hanya info React DevTools/HMR/Fast Refresh).
  - Fetch same-origin 21 halaman bersesi: semua **200**, HTML ber-nonce (23–47 per halaman); `/laporan/export` 200 CSV 298 byte tanpa nonce (wajar).
  - Header CSP (dev): `default-src 'self'`; `script-src 'self' 'nonce-…' 'strict-dynamic' 'unsafe-eval'`; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob:`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `frame-ancestors 'none'`.

### D. Audit Prisma / dependency
- `npm audit --json` dan `--omit=dev`: **4 high, 0 critical** (prod dan full sama).
- Advisory: `deepmerge-ts` <8.0.0, `effect` <3.20.0 & ≤3.22.0, `@prisma/config`, `prisma` (direct) via `@prisma/config`.
- Semua tawaran fix = `prisma@7.10.1` (**isSemVerMajor=true**). Tidak ada patch non-major.
- Keputusan: Prisma tetap **6.16.2**; tidak ada `audit fix --force` / major upgrade membabi buta. Advisory diterima sementara sebagai risiko residual.

### E. Admin bootstrap
- `src/lib/setup-guard.ts`: `publicSetupEnabled()` false di production → `/setup` tertutup.
- `scripts/set-admin.mjs`: wajib `--password-stdin`/prompt (menolak password via argumen CLI) dan menolak target non-`_test` kecuali `--db` cocok persis dengan nama DB di `DATABASE_URL`. Guard ini terbukti bekerja saat laporan ini dibuat (menolak target `pam_mandiri_annur`).
- `prisma/seed.mjs` tidak membuat password.
- DB production tidak disentuh.

### F/G/H. Dokumen systemd/Nginx, tarif, hasil benar lainnya
- Dokumentasi systemd/Nginx tidak diubah (sudah benar dari putaran sebelumnya).
- Rumus tarif progresif tidak diubah; menunggu konfirmasi pemilik.
- `src/lib/receivable.ts`, guard seed, harness test tidak masuk build produksi; integrasi WhatsApp tidak disentuh/dihubungi.

### I. Validasi lokal
| Perintah | Hasil |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npx eslint .` | exit 0 |
| `node scripts/tests/run-all.mjs` | **5/5 file, 91 assertion, 0 gagal** (client-ip 7, db-guard 24, env-config 27, reconciliation 23, tariff 10) |
| `NODE_ENV=production next build` | exit 0, semua route dinamis (`ƒ`) |
| `node scripts/verify-build.mjs` | OK: route test harness tidak ada di build produksi |
| `node scripts/secret-scan.mjs` | BERSIH |

### J. Server localhost
- `.env.local` (git-ignored) → `DATABASE_URL` ke `pam_mandiri_annur_test` di `localhost:55432`, `APP_URL=http://localhost:3000`, `WHATSAPP_SESSION_DIR=".pgdata/whatsapp-session-dev"`, `PAM_TEST_HARNESS="0"`.
- `.env` lokal tidak diubah isi kuncinya (menunjuk `pam_mandiri_annur`, hanya dibaca saat `next build`/tool non-dev); dev server memakai `.env.local` sehingga berjalan di **DB uji**.
- Admin lokal `admin@annur.local` dibuat di `pam_mandiri_annur_test` (SUPER_ADMIN, ACTIVE). Password acak disimpan di `C:\Users\Tamu\.openclaw\workspace\LOCAL_DEV_LOGIN.txt` (di luar repo) dan **di-reset ulang setelah verifikasi**; sesi lama dihapus (1 sesi).
- Dev server: `node node_modules\next\dist\bin\next dev -H 127.0.0.1 -p 3000` (sesi background `tidy-valley`, pid 18824; listener port 3000 pid 8808), Next.js **16.5.3** Turbopack, "Ready in 1338ms".
- Postgres embedded: sesi background `mellow-breeze` (pid 21484), port 55432.

---

## 2. Daftar test/build + hasil nyata

Lihat tabel §1.I. Tambahan bukti runtime:
- `GET http://127.0.0.1:3000/login` → **200** (title "Masuk · PAM Mandiri Annur", 22 nonce, 20 `<script>`).
- Login browser sukses → `/dashboard`; 21 halaman terautentikasi semua **200**; logout/sesi invalidations tidak diuji ulang setelah reset password.
- Console browser: 0 error, 0 pelanggaran CSP.

## 3. Risiko residual & NOT TESTED
Risiko residual:
- `style-src 'unsafe-inline'` tetap aktif (inline style React) — bukan CSP paling ketat.
- 4 advisory high di toolchain Prisma (dev-time/build-time), menunggu upgrade major Prisma 7.
- `unsafe-eval` muncul di dev saja (tidak di build produksi).
- Tarif progresif belum dikonfirmasi pemilik.
- Sesi WhatsApp nyata tidak diverifikasi di dev ini (folder sesi kosong).

NOT TESTED:
- `pg_dump`/`pg_restore` full restore lokal → binary tidak tersedia.
- Nginx/systemd/HTTPS/restore di server staging nyata.
- Rate limit di belakang reverse proxy (XFF asli vs palsu).
- CSP visual di browser produksi (baru diuji di dev).
- Interaksi UI lain (modal "Tambah pelanggan", dropdown status, submit form) belum diuji manual di browser.
- Upgrade Prisma 7.x.

## 4. Owner confirmation yang dibutuhkan
- **Tarif progresif**: apakah blok pemakaian inklusif (batas atas masuk blok mana) — pemilik harus mengonfirmasi sebelum auto-billing produksi diaktifkan. Saat ini **OWNER CONFIRMATION REQUIRED**; auto-billing produksi **BLOCKED**.
- Kesiapan menerima advisory Prisma hingga upgrade major terpisah.

## 5. Tindakan operator wajib sebelum production
1. Reset/ganti password `admin@annur.local` di DB production (jangan pakai sandi demo).
2. Uji Nginx + systemd + HTTPS di server staging/production nyata.
3. Uji restore backup ke database staging kosong (ikut §11 DEPLOY.md; anonimisasi jika data production).
4. Uji rate limit lewat reverse proxy nyata (IP asli vs XFF palsu).
5. Verifikasi CSP di browser produksi nyata (pantau Console).
6. Jadwalkan upgrade Prisma 7.x sebagai pekerjaan terpisah.
7. Pastikan `.env.production` tidak memuat placeholder dan `TRUST_PROXY=1` diset hanya bila di belakang 1 proxy.

## 6. Status final
**READY FOR STAGING** — belum READY FOR PRODUCTION (blocker di §4–§5 masih terbuka).

---

**LOCAL SERVER: RUNNING**
URL: http://localhost:3000
Port: 3000 (bind 127.0.0.1)
HTTP check: `GET /login` → **200** (29.749 byte, title "Masuk · PAM Mandiri Annur"); `GET /dashboard` tanpa sesi → 307 (wajar).
Proses **tidak dihentikan** — sesi background `tidy-valley` (dev server) dan `mellow-breeze` (Postgres embedded) dibiarkan hidup sesuai perintah.
