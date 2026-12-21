# FINAL STAGING READINESS REPORT — PAM MANDIRI ANNUR

Tanggal: 2026-12-20
Lingkungan kerja: Windows 10 (x64), Node.js v26.15.1, npm 11.21.3, lockfileVersion 3
Database yang disentuh: `pam_mandiri_annur_test` (uji), `pam_mandiri_annur_staging` (kosong, dibuat lalu dihapus untuk uji runtime build produksi)
**Database produksi `pam_mandiri_annur` tidak diakses, tidak diubah, tidak dimigrasi, tidak di-seed, dan tidak di-backup ulang dalam pekerjaan ini.**

---

## 1. Executive summary

Putaran ini menutup temuan A–K dari prompt *Final Staging-Readiness Fix*. Inti perubahan:

1. **Validasi environment (A)** sekarang fail-fast di production dan menolak secret kosong, pendek, placeholder (`GANTI_`, `CHANGE_ME`, `REPLACE_ME`, `EXAMPLE`, `YOUR_`, dsb.) serta nilai konstan. `.env.example` tidak lagi berisi nilai yang bisa disalahartikan sebagai secret siap pakai.
2. **systemd & Nginx (B)** diperbaiki di dokumentasi: `next start` bind ke `127.0.0.1` dengan `-H`/`-p` terpisah, plus langkah validasi `systemd-analyze verify`, `ss -ltnp`, `nginx -t`. Eksekusi nyata di server: **NOT TESTED**.
3. **Seed guard (C)** fail-closed: `prisma/seed.mjs` memanggil guard sebelum koneksi, hanya menerima database bernama `*_test` (kecuali bypass eksplisit ganda yang tidak dipakai di produksi).
4. **Prosedur restore (D)** ditulis ulang mengikuti nama tabel yang benar-benar ada di migration (`"User"`, `"Customer"`, `"Invoice"`, `"Payment"`, `"PaymentAllocation"`, `"MeterReading"`, `"AuditLog"`), dengan query integritas read-only. Restore nyata: **NOT TESTED** (tidak ada backup/server staging).
5. **Audit dependency (E)**: 4 advisory high pada rantai toolchain/CLI Prisma, 0 critical, 0 pada runtime aplikasi yang dipakai saat request. Keputusan: diterima sementara + mitigasi + jadwal upgrade terpisah (bukan `npm audit fix --force`, bukan major upgrade tanpa uji).
6. **Client IP (F)**: audit log & rate limit memakai satu helper `clientIp()` yang hanya mempercayai `X-Forwarded-For` bila `TRUST_PROXY=1`. Uji HTTP di belakang Nginx: **NOT TESTED**.
7. **CSP (G)**: `unsafe-inline` dihapus dari `script-src` dan diganti nonce per-request + `strict-dynamic` lewat `src/proxy.ts`. Diverifikasi di runtime build produksi: semua `<script>` di HTML membawa nonce yang sama dengan header, nonce berubah antar request, tidak ada `unsafe-eval` di produksi. `style-src` **masih** `'unsafe-inline'` — ini risiko residual dan **CSP ini tidak boleh disebut ketat**.
8. **WhatsApp (H)**: implementasi tidak diubah. Status **OWNER-VERIFIED** (pemilik sudah menguji sendiri), ditambah tinjauan statis agent atas auth/permission endpoint, redaksi log, dedupe, dan rate limit. Pengiriman nyata oleh agent: tidak dilakukan.
9. **Rekonsiliasi (I)**: definisi piutang aktif dipusatkan di `src/lib/receivable.ts` dan dipakai dashboard, daftar tagihan, laporan, serta ekspor. Invoice `CANCELLED`/`PAID` tidak masuk piutang; alokasi hanya dari pembayaran `POSTED`. Regression test 23/23 lulus.
10. **Tarif progresif (J)**: rumus tidak diubah; tabel batas 0–31 m³ ditambahkan/diperluas dan statusnya **OWNER CONFIRMATION REQUIRED** + production **BLOCKED** untuk auto-billing tarif progresif.
11. **Backup/staging (K)**: dokumen backup (jadwal, retensi, offsite, enkripsi, akses), `STAGING_CHECKLIST.md`, dan penegasan `admin@annur.local` sebagai **BLOCKER PRODUCTION** (sandi demo, wajib direset operator). Backup/restore/nginx/systemd nyata: **NOT TESTED**.

Kesimpulan jujur: paket ini layak dilanjutkan ke **staging**, bukan ke produksi publik. Tidak ada klaim "semua aman" atau "production-ready" di laporan ini.

---

## 2. Status akhir

**READY FOR STAGING** — **BELUM READY FOR PRODUCTION.**

Alasan belum production (semua masih terbuka):

| # | Blocker produksi | Bukti status |
| - | ---------------- | ------------ |
| 1 | Sandi `admin@annur.local` di DB produksi masih sandi demo lama | BLOCKED — operator wajib reset via `scripts/set-admin.mjs` |
| 2 | Nginx + systemd + HTTPS belum pernah dijalankan/diverifikasi di server nyata | NOT TESTED |
| 3 | Restore backup ke DB staging belum pernah dieksekusi | NOT TESTED |
| 4 | Kebijakan blok tarif progresif belum dikonfirmasi pemilik | OWNER CONFIRMATION REQUIRED → auto-billing tarif BLOCKED |
| 5 | Rate limit login di belakang reverse proxy (XFF asli vs palsu) belum diuji lewat HTTP | NOT TESTED (unit test lulus) |
| 6 | Verifikasi browser visual (klik form/modal/dropdown dengan CSP nonce) belum dilakukan di perangkat/browser nyata | NOT TESTED |
| 7 | 4 advisory high di toolchain Prisma 6.x | Diterima sementara, upgrade terpisah |
| 8 | `style-src 'unsafe-inline'` masih ada | Risiko residual terdokumentasi |

---

## 3. Status per temuan A–K

Legenda: **FIXED** = kode/dokumen diubah · **VERIFIED** = diuji dan lulus · **OWNER-VERIFIED** = dikonfirmasi pemilik · **NOT TESTED** = belum diuji · **BLOCKED** = butuh prasyarat/keputusan.

| Temuan | Status | Ringkasan |
| ------ | ------ | --------- |
| **A** Validasi env & secret | **FIXED + VERIFIED** | `src/lib/env.ts`: daftar penanda placeholder + deteksi nilai konstan; pesan error menyebut nama variabel + tindakan, tanpa mencetak nilai. `.env.example` dikosongkan dengan instruksi `openssl rand`. Test `env-config` **27/27** lulus (termasuk membaca `.env.example` dan memastikan nilainya ditolak di production). |
| **B** systemd / Nginx | **FIXED (dokumen)**, eksekusi **NOT TESTED** | `DEPLOY.md` §7: `ExecStart=/usr/bin/node node_modules/next/dist/bin/next start -p 3000 -H 127.0.0.1`, `systemd-analyze verify`, `ss -ltnp \| grep 3000`, catatan Nginx reverse proxy ke loopback. Tidak ada klaim unit sudah berjalan. |
| **C** Seed guard | **FIXED + VERIFIED** | `scripts/lib/db-guard.mjs`: `parseDatabaseUrl()` + `classifyTarget()` (protokol, decode path, suffix `_test`, produksi ditolak tanpa bypass ganda eksplisit). `prisma/seed.mjs` memanggil guard sebelum import Prisma Client. Test `db-guard` **24/24** lulus, termasuk spawn seed dengan port salah → exit non-zero, output memuat `DITOLAK`, tanpa password. |
| **D** Query restore | **FIXED**, restore **NOT TESTED** | `DEPLOY.md` §11.1: nama tabel diverifikasi dari file migration; query hitung `"User"`, `"Customer"`, `"Invoice"`, `"Payment"`, `"PaymentAllocation"`, `"MeterReading"`, `"AuditLog"`; query integritas (invoice tanpa pelanggan, alokasi yatim, sesi yatim) dan rekap status invoice. Restore ke DB staging kosong belum dijalankan. |
| **E** Audit dependency | **FIXED (analisis) + keputusan tercatat** | 4 high, 0 critical. Semua di rantai `prisma`/`@prisma/config` → `effect`/`deepmerge-ts` (CLI, migrate, generate, build-time). Tidak ada di jalur request runtime. Detail di §6. |
| **F** Client IP / rate limit | **FIXED + VERIFIED (unit)**, HTTP staging **NOT TESTED** | `src/lib/audit.ts` memakai `clientIp(h)` (bukan lagi `x-forwarded-for` mentah). `client-ip` **7/7** lulus. Rate limit login persisten di PostgreSQL (`login_attempts`), teruji di dev (blokir pada percobaan ke-10). Uji XFF palsu via Nginx: belum. |
| **G** CSP nonce | **FIXED + VERIFIED (runtime, tanpa browser visual)** | `src/proxy.ts` menerbitkan nonce 16 byte/request, `script-src 'self' 'nonce-…' 'strict-dynamic'` (tanpa `unsafe-inline`, tanpa `unsafe-eval` di produksi), `style-src` tetap `'unsafe-inline'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`. Ditemukan & diperbaiki saat verifikasi: halaman yang diprerender statis (`/forgot-password`, 404) tidak mendapat nonce → `export const dynamic = "force-dynamic"` di root layout. Hasil: 24/24 cek CSP di build produksi, 23/23 cek halaman terautentikasi di dev. |
| **H** WhatsApp | **OWNER-VERIFIED** + tinjauan statis agent | Lihat §3.1 di bawah. Tidak ada pengiriman nyata, pairing, logout, atau perubahan implementasi. |
| **I** Rekonsiliasi piutang | **FIXED + VERIFIED** | `src/lib/receivable.ts` jadi satu-satunya definisi; dipakai dashboard, `/tagihan`, `/laporan`, ekspor. Regression test **23/23**; simulasi 238 pemeriksaan konsisten (piutang aktif Rp259.000). |
| **J** Tarif progresif | **FIXED (dokumentasi + test)**, **OWNER CONFIRMATION REQUIRED**, production **BLOCKED** | Rumus tidak diubah. Test batas 10/10 termasuk volume 22 m³. Tabel di §8. |
| **K** Backup / staging readiness | **FIXED (dokumen + checklist)**, backup/restore/systemd/nginx **NOT TESTED**, sandi admin **BLOCKED** | `DEPLOY.md` §10.1 (peran, retensi, offsite, enkripsi, akses, verifikasi) + `STAGING_CHECKLIST.md` 10 seksi + catatan BLOCKER PRODUCTION untuk `admin@annur.local`. |

### 3.1 WhatsApp (H) — pemisahan yang tegas

**OWNER-VERIFIED (bukan hasil uji agent):** pemilik menyatakan integrasi WhatsApp (pairing, koneksi, pengiriman) sudah diuji langsung dan berhasil. Implementasi tidak diubah pada putaran ini.

**Tinjauan statis agent (bukan pengujian fungsional):**

| Aspek | Temuan |
| ----- | ------ |
| Endpoint status | `src/app/api/whatsapp/status/route.ts`: tanpa sesi → 401; tanpa `whatsapp.read` → 403; QR hanya dikirim ke pemegang `whatsapp.manage`; error internal disamarkan; `Cache-Control: no-store`. |
| Permission aksi | Semua aksi di `src/app/actions/whatsapp.ts` memakai `requirePermission("whatsapp.manage")` atau `"whatsapp.send"`; halaman memakai `requirePagePermission("whatsapp.read")`. |
| Log | `src/lib/whatsapp/manager.ts` & `service.ts` hanya mencetak kode/alasan error; QR, token, dan kredensial tidak dicetak (dikonfirmasi pada baris diagnostik koneksi). |
| Anti-duplikat | `idempotencyKey` unik, deteksi duplikat dalam window `whatsappDuplicateWindowMinutes`, rate limit `whatsappRateLimitMinutes`, alokasi unik per invoice. |
| Kredensial | Sesi disimpan terenkripsi dengan `WHATSAPP_SESSION_KEY`; tidak pernah dikirim ke klien. |

**Tidak dilakukan:** kirim pesan nyata, pairing ulang, logout, atau pengujian ke nomor pelanggan. Simulasi menandai 1 langkah sebagai NOT TESTED (pengiriman WhatsApp nyata), sesuai batasan.

---

## 4. File yang diubah (ringkasan)

**Kode aplikasi**

| File | Perubahan |
| ---- | --------- |
| `src/lib/env.ts` | `PLACEHOLDER_MARKERS`, `isPlaceholderSecret()`, `constantValue()`; pesan error per-variabel; validasi DB `_test`/`APP_URL` HTTPS/harness di production. |
| `src/lib/audit.ts` | Memakai `clientIp()` dari `src/lib/rate-limit.ts` (bukan header XFF mentah). |
| `src/proxy.ts` *(baru)* | CSP nonce per-request + header `x-nonce`; matcher tanpa aset statis. |
| `next.config.ts` | CSP dipindahkan ke proxy; header keamanan lain tetap. |
| `src/app/layout.tsx` | `export const dynamic = "force-dynamic"` supaya semua HTML mendapat nonce. |
| `src/lib/receivable.ts` *(baru)* | Definisi tunggal piutang aktif: `grossReceivable`, `sumAllocations`, `netReceivable`, `invoiceBalance`, `ACTIVE_RECEIVABLE_STATUSES`. |
| `src/app/(app)/dashboard/page.tsx` | Piutang bruto/bersih memakai modul receivable. |
| `src/app/(app)/tagihan/page.tsx` | Kartu "Piutang tagihan" = bruto aktif − alokasi `POSTED` (query `paymentAllocation.aggregate`). |
| `src/app/(app)/laporan/page.tsx` | Sisa tagihan & total tertagih memakai modul receivable. |
| `prisma/seed.mjs` | Guard fail-closed sebelum koneksi; tidak didaftarkan sebagai `prisma.seed`. |
| `scripts/lib/db-guard.mjs` | `parseDatabaseUrl`, `classifyTarget`; guard untuk skrip tulis. |
| `scripts/security-check.mjs` | Cek nonce, `strict-dynamic`, tanpa `unsafe-inline` di `script-src`, `style-src` masih longgar, nonce berubah antar request. |
| `package.json` | `"test": "node scripts/tests/run-all.mjs"` (test:tariff tetap). |

**Test baru**

`scripts/tests/env-config.test.mjs` (27), `scripts/tests/db-guard.test.mjs` (24), `scripts/tests/client-ip.test.mjs` (7), `scripts/tests/reconciliation.test.mjs` (23), `scripts/tests/run-all.mjs` (runner), `scripts/tests/tariff-boundary.test.mjs` (+1 kasus 22 m³ → 10 kasus), `scripts/secret-scan.mjs`.

**Dokumentasi**

`DEPLOY.md` (§4 secret, §7 systemd/Nginx, §8 TRUST_PROXY, §10.1 backup, §11.1 restore, catatan BLOCKER admin), `.env.example` (nilai kosong + instruksi generate), `STAGING_CHECKLIST.md` *(baru)*, `docs/tarif/README-tarif-progresif.md` (baris 22 m³, status produksi, 3 pertanyaan owner).

**Tidak diubah:** formula tarif, status invoice, alur pembayaran, permission/RBAC, skema DB (kecuali migration rate limit yang sudah ada sebelumnya), desain/optimasi UI mobile, implementasi WhatsApp.

---

## 5. Perintah test yang benar-benar dijalankan

| # | Perintah | Hasil |
| - | -------- | ----- |
| 1 | `npm ci --no-audit --no-fund` (node `npm-cli.js`, bersih dari lockfile) | **exit 0**, 2 menit; hanya peringatan `install-scripts` (baileys/esbuild/protobufjs) |
| 2 | `node node_modules\prisma\build\index.js generate` | **exit 0** |
| 3 | `node node_modules\typescript\bin\tsc --noEmit` | **exit 0** |
| 4 | `node node_modules\eslint\bin\eslint.js .` | **exit 0** (setelah file sementara dihapus) |
| 5 | `node scripts/tests/run-all.mjs` | **5/5 file lulus**: client-ip 7, db-guard 24, env-config 27, reconciliation 23, tariff 10 → total **91 assertion, 0 gagal** |
| 6 | `prisma migrate status` (DB `_test`) | **3 migration, "Database schema is up to date!"** |
| 7 | `NODE_ENV=production next build` | **sukses**; semua route `ƒ` (dinamis), `ƒ Proxy (Middleware)` muncul; tidak ada halaman prerender statis kecuali `_global-error` bawaan framework |
| 8 | `node scripts/verify-build.mjs` | **OK**: route `/api/test-harness` tidak ada di build produksi |
| 9 | Build produksi dijalankan di `127.0.0.1:3100` dengan DB **staging kosong** (`migrate deploy` saja, tanpa seed) | server start bersih, env guard lolos (HTTPS + DB non-`_test`) |
| 10 | Cek CSP runtime build produksi (skrip sementara, lalu dihapus) | **24 PASS, 0 FAIL** — nonce di header = nonce di 12/12 `<script>` `/login`, 12/12 `/forgot-password`, 12/12 `/reset-password`, 9/9 halaman 404; tanpa `unsafe-eval`; nonce berubah antar request; `/dashboard` tanpa sesi 307, `/api/whatsapp/status` tanpa sesi 401, 404 tanpa stack trace |
| 11 | `BASE=http://127.0.0.1:3100 node scripts/security-check.mjs` (build produksi, staging kosong) | **30 PASS, 0 FAIL** (rate limit HTTP di-skip karena route harness memang 404 di produksi) |
| 12 | `next dev` di 3100 dengan DB `_test` + harness; `node scripts/sim/run-sim.mjs` | **17 tahap: 16 PASS, 0 FAIL, 0 BLOCKED, 1 NOT TESTED (WhatsApp nyata); 238 pemeriksaan, 0 gagal** |
| 13 | `node scripts/security-check.mjs` (dev, DB `_test`) | **28 PASS, 0 FAIL**, 1 SKIP (stack trace — hanya sah di produksi); rate limit login memblokir pada percobaan ke-10 |
| 14 | Cek CSP + render halaman terautentikasi di dev (sesi sementara, lalu dihapus) | **23 PASS, 0 FAIL** — `/dashboard`, `/tagihan`, `/laporan`, `/pelanggan`, `/pembayaran`, `/pengaturan`, `/tarif`, `/whatsapp`, `/whatsapp/riwayat`, `/pengaturan/whatsapp`, detail tagihan: HTTP 200, semua `<script>` ber-nonce, label "Piutang tagihan" muncul |
| 15 | `node scripts/secret-scan.mjs` (file ter-track) | **BERSIH** — tidak ada placeholder, assignment secret, URL DB berpassword, private key, atau kredensial WhatsApp |
| 16 | `git status --short` / `git diff --stat` | 98 file berubah (+2416/−2233); `.env`, `.env.test`, `.pgdata` ter-ignore; tidak ada artefak build/data pelanggan yang ikut ter-track |
| 17 | `npm audit --json` (lihat §6) | 4 high, 0 critical |

**Data simulasi akhir (dari run-sim):** invoice aktif Rp394.000 · CANCELLED Rp31.000 · POSTED Rp135.000 (teralokasi penuh) · VOID Rp34.000 · **piutang aktif Rp259.000** · kas bersih Rp85.000.

**Bersih-bersih setelah pengujian:** DB `pam_mandiri_annur_test` di-reset (drop/create/migrate) sebelum simulasi, harness di-`uninstall`, DB `pam_mandiri_annur_staging` di-drop, file sementara (`tmp-*.cjs`, `tmp-*.mjs`, direktori sesi WhatsApp sementara) dihapus, server uji dan Postgres embedded dimatikan.

---

## 6. Audit dependency

Perintah: `npm audit --json` (npm 11.21.3, Node v26.15.1, lockfileVersion 3), dijalankan dua kali: penuh dan `--omit=dev`.
Hasil keduanya identik: `{"info":0,"low":0,"moderate":0,"high":4,"critical":0,"total":4}`.

| Package | Advisory | Severity | Rentang rentan | Terpasang | Jalur | Runtime request? |
| ------- | -------- | -------- | -------------- | --------- | ----- | ---------------- |
| `deepmerge-ts` | GHSA-ggr8-5vv4-36mx (stack exhaustion saat merge dalam) | high | `< 8.0.0` | 7.1.5 | `prisma` → `@prisma/config` → `deepmerge-ts` | Tidak |
| `effect` | GHSA-38f7-945m-qr2g (AsyncLocalStorage context hilang) | high | `<= 3.22.0` | 3.16.12 | `prisma` → `@prisma/config` → `effect` | Tidak |
| `effect` | GHSA-7589-6fvf-x4pw (ReDoS pada TemplateLiteral) | high | `< 3.20.0` | 3.16.12 | idem | Tidak |
| `@prisma/config` | Rentang terdampak via keduanya | high | `6.13.0-dev.1 – 7.10.0` | 6.16.2 | `prisma` → `@prisma/config` | Tidak |
| `prisma` (CLI) | Rentang terdampak via `@prisma/config` | high | `7.11.0-dev.1 – 8.1.0-dev.4` / fix `7.10.1` (isSemVerMajor) | 6.16.2 | devDependency, tapi ikut terpasang di `--omit=dev` karena `@prisma/client` punya peer `prisma: *` (devOptional) | Tidak |

**Analisis runtime vs build-time:** keempat advisory berada di paket yang dipakai oleh **CLI Prisma** (`prisma generate`, `prisma migrate`, `prisma validate`) dan oleh kode build, bukan oleh jalur request HTTP aplikasi. `@prisma/client` yang dipakai saat runtime tidak menarik `deepmerge-ts`/`effect`. Karena itu `npm audit --omit=dev` tetap melaporkannya (paket `prisma` ikut terpasang), tetapi tidak ada bukti jalur eksploitasi dari pengunjung web.

**Keputusan mitigasi (tidak memakai `npm audit fix --force`, tidak major upgrade):**
- Prisma tetap **6.16.2** (schema, migration, generator, dan adapter sudah teruji di versi ini).
- Mitigasi operasional: perintah Prisma hanya dijalankan operator di server (bukan lewat web), input schema/migration berasal dari repo, tidak ada `prisma` CLI yang diekspos sebagai endpoint.
- Rencana terpisah: upgrade ke Prisma 7.x (fix `prisma@7.10.1`) dengan uji penuh: generate, `migrate status`, seluruh test, build, simulasi 238 pemeriksaan. **Belum dijadwalkan ke tanggal tertentu** dan tidak dilakukan pada putaran ini.
- Tidak ada klaim "kerentanan selesai": statusnya **accepted temporarily** dengan alasan teknis di atas.

---

## 7. Hasil rekonsiliasi

**Definisi piutang aktif (satu sumber: `src/lib/receivable.ts`):**
- Tagihan aktif = status `UNPAID`, `PARTIAL`, `OVERDUE`. `CANCELLED` dan `PAID` **tidak** dihitung.
- Piutang bruto = jumlah `total` tagihan aktif.
- Piutang bersih = bruto − alokasi pembayaran sah (payment `POSTED`), tidak pernah negatif.
- Saldo satu invoice = `max(0, total − Σ alokasi)`.

**Pembayaran:** hanya `POSTED` yang dihitung. Pembayaran `VOID` tidak menyisakan alokasi aktif (diverifikasi: `alokasiVoid=0`), sehingga piutang kembali penuh — bukan dihitung dua kali.

**Titik pemakaian (tidak ada definisi berbeda lagi):** dashboard (`grossReceivable`/`netReceivable`), `/tagihan` (kartu "Piutang tagihan" + query alokasi aktif), `/laporan` (`invoiceBalance`, `sumAllocations`), ekspor CSV (memakai agregat yang sama).

**Angka simulasi:** total seluruh invoice Rp425.000 · CANCELLED Rp31.000 · bruto aktif Rp394.000 · alokasi `POSTED` Rp135.000 · **piutang aktif Rp259.000**. Angka ini hanya fixture test, **tidak** di-hardcode ke logika bisnis.

**Pemeriksaan yang lulus (238/238 di simulasi, termasuk):**
- Tidak ada alokasi `POSTED` ke invoice `CANCELLED`.
- Tidak ada invoice aktif bersaldo negatif.
- Invoice `PAID` bersisa nol; `UNPAID` masih penuh; `PARTIAL` di antara 0 dan total.
- Alokasi `VOID` tidak mengurangi piutang (`postedOnly=259000`, `ledger=259000`).
- Agregat independen = per-invoice (`259000` vs `259000`).
- Total pembayaran `POSTED` = alokasi + belum teralokasi (`135000 = 135000 + 0`).
- Invoice CANCELLED Rp31.000 ada dan tidak masuk piutang.

---

## 8. Tabel simulasi tarif progresif

Rumus aktual `computeWaterCharge()` **tidak diubah**. Semantik batas bersifat **inklusif**: `blockSize = toM3 − fromM3 + 1`.

Tarif contoh: 0–10 @Rp2.000 · 11–20 @Rp3.000 · 21+ @Rp4.000, tanpa biaya lain.

| Pemakaian (m³) | Blok terpakai | Perhitungan | Total |
| --- | --- | --- | --- |
| 0 | – | – | Rp0 |
| 1 | 1 | 1×2.000 | Rp2.000 |
| 10 | 10 | 10×2.000 | Rp20.000 |
| 11 | 11 | 11×2.000 | Rp22.000 |
| 20 | 11 + 9 | 22.000 + 27.000 | Rp49.000 |
| 21 | 11 + 10 | 22.000 + 30.000 | Rp52.000 |
| **22** | 11 + 10 + 1 | 22.000 + 30.000 + 4.000 | **Rp56.000** |
| 30 | 11 + 10 + 9 | 22.000 + 30.000 + 36.000 | Rp88.000 |
| 31 | 11 + 10 + 10 | 22.000 + 30.000 + 40.000 | Rp92.000 |

Semua baris lulus `npm run test:tariff` (**10/10**), memuat langsung `src/lib/tariff.ts` (bukan salinan).

**OWNER CONFIRMATION REQUIRED — pertanyaan untuk pemilik:**
1. Blok `0-10` memang **11 m³** (inklusif, kondisi sekarang) atau seharusnya **10 m³** (berarti rumus menjadi `toM3 − fromM3`)?
2. Apakah blok `21+` memang baru terisi pada pemakaian **22 m³**?
3. Apakah data tarif yang sudah ada perlu disesuaikan batasnya agar tidak selisih 1 m³ per blok?

Sampai ada persetujuan tertulis/tercatat: **production BLOCKED untuk penerbitan tagihan otomatis berbasis tarif progresif.** Yang boleh berjalan: pencatatan meter, tarif flat/non-progresif, pembayaran, laporan. Status ini tidak berubah hanya karena build/test lulus.

---

## 9. Hal yang masih membutuhkan tindakan manual operator

1. **Reset sandi `admin@annur.local` di database produksi** (BLOCKER, jangan dibuka ke publik sebelum selesai):
   `node scripts/set-admin.mjs --email admin@annur.local --reset-password --db pam_mandiri_annur`
   (sandi tidak boleh ditempel ke chat/log/laporan; dibuat langsung oleh operator).
2. **Siapkan `.env` produksi** dari `.env.example`: `SESSION_SECRET` (`openssl rand -base64 48`), `WHATSAPP_SESSION_KEY` (`openssl rand -hex 32`), `APP_URL` HTTPS, `DATABASE_URL` produksi, `TRUST_PROXY=1` bila di belakang Nginx. Aplikasi akan menolak start bila masih placeholder/kosong/pendek.
3. **Pasang & validasi systemd**: `systemd-analyze verify /etc/systemd/system/pam-annur.service`, cek `ss -ltnp | grep 3000` hanya `127.0.0.1`, pastikan `EnvironmentFile` menunjuk `.env` produksi dan `WorkingDirectory` benar.
4. **Pasang & validasi Nginx**: `nginx -t`, `proxy_pass http://127.0.0.1:3000`, HTTPS + HSTS, batas `client_max_body_size`, dan pastikan port 3000 tidak terbuka ke internet.
5. **Uji rate limit lewat HTTP di staging**: 35 percobaan login dari satu IP, lalu periksa tabel `login_attempts`; ulangi dengan header `X-Forwarded-For` palsu untuk memastikan tidak bisa bypass.
6. **Backup pertama + uji restore ke DB staging kosong** (`pam_mandiri_annur_staging`) mengikuti `DEPLOY.md` §11.1, lalu jalankan smoke test aplikasi terhadap hasil restore.
7. **Jalankan `STAGING_CHECKLIST.md`** sampai semua kotak tercentang, termasuk smoke test tiap peran (Super Admin, Admin, Kasir, Teknisi, Pelanggan).
8. **Pairing WhatsApp** (hanya jika perlu) dengan nomor uji yang disetujui; jangan logout/menghapus sesi aktif tanpa alasan.
9. **Uji browser visual di staging**: buka semua halaman utama, buka modal/drawer/dropdown, submit form, dan pantau Console untuk pelanggaran CSP.
10. **Putuskan kebijakan tarif progresif** (§8) sebelum mengaktifkan auto-billing tarif.

---

## 10. Risiko residual yang masih diketahui

| Risiko | Dampak | Mitigasi saat ini |
| ------ | ------ | ----------------- |
| `style-src 'unsafe-inline'` | Eksfiltrasi data via CSS injection (bukan eksekusi script). CSP tidak boleh disebut ketat. | Nonce untuk script; `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`. Rencana: audit style inline bertahap. |
| Verifikasi CSP hanya lewat HTTP + HTML, belum browser visual | Bisa ada pelanggaran CSP yang hanya muncul saat interaksi (modal/drawer/portal). | Semua script di 11 halaman utama membawa nonce; perlu uji browser di staging. |
| `force-dynamic` di root layout | Hilangnya prerender statis untuk 3 halaman ringan; beban render sedikit naik. | Dapat diterima untuk aplikasi yang hampir seluruhnya bergantung DB. |
| 4 advisory high toolchain Prisma | Tidak ada jalur runtime web, tapi tetap risiko supply-chain saat CLI dijalankan. | Perintah Prisma hanya oleh operator; upgrade Prisma 7 terpisah. |
| Rate limit login satu tabel PostgreSQL | Konsisten lintas instance, tapi tetap bergantung koneksi DB; di belakang NAT banyak pengguna bisa berbagi IP. | Limiter terpusat di `login_attempts`, respons tanpa detail internal. |
| Rate limit berbasis IP + akun belum diuji di belakang proxy nyata | Salah konfigurasi `TRUST_PROXY` bisa membuat semua pengguna terlihat satu IP (saling memblokir) atau XFF dipalsukan. | `TRUST_PROXY` default mati; dokumentasi topologi di `DEPLOY.md` §8; uji staging wajib. |
| WhatsApp | Ketergantungan pada Baileys/WhatsApp Web (bukan API resmi), sesi bisa terputus. | Reconnect + sesi terenkripsi + antrean outbox; implementasi tidak diubah pada putaran ini. |
| Sandi admin demo di production | Akses tidak sah bila aplikasi dibuka sebelum reset. | Ditandai BLOCKER PRODUCTION; reset lewat CLI. |
| Backup belum pernah diuji restore | Backup bisa ada tapi tidak dapat dipulihkan. | Prosedur restore + query verifikasi disiapkan; status NOT TESTED. |
| Halaman `/setup` tertutup di production | Provisioning admin hanya lewat CLI; kalau CLI gagal, tidak ada jalur bootstrap lewat web. | Itu memang desain yang diinginkan; jalur CLI sudah diuji di DB `_test`. |

---

## 11. Langkah staging berikutnya (termasuk cara verifikasi systemd/Nginx & backup-restore)

**1. Siapkan DB staging**
```bash
# sebagai operator, di server staging
sudo -u postgres createdb pam_mandiri_annur_staging
DATABASE_URL='postgresql://.../pam_mandiri_annur_staging?schema=public' \
  node node_modules/prisma/build/index.js migrate deploy
DATABASE_URL='postgresql://.../pam_mandiri_annur_staging?schema=public' \
  node node_modules/prisma/build/index.js migrate status   # harap: up to date, 3 migrations
```

**2. Provision admin staging (bukan produksi)**
```bash
node scripts/set-admin.mjs --email <email-operator> --db pam_mandiri_annur_staging
```
Jangan memakai akun demo. `/setup` memang 404 di production (by design).

**3. Jalankan aplikasi**
```bash
npm ci --no-audit --no-fund
node node_modules/prisma/build/index.js generate
NODE_ENV=production npm run build
node node_modules/next/dist/bin/next start -p 3000 -H 127.0.0.1
```
Harapan: start bersih, tanpa pesan "Konfigurasi environment tidak valid". Jika muncul pesan itu, perbaiki `.env` — jangan menambahkan bypass.

**4. Verifikasi systemd**
```bash
sudo systemd-analyze verify /etc/systemd/system/pam-annur.service
sudo systemctl daemon-reload && sudo systemctl enable --now pam-annur
systemctl status pam-annur --no-pager
sudo ss -ltnp | grep 3000        # hanya 127.0.0.1:3000
curl -sS -o /dev/null -D - http://127.0.0.1:3000/login | head -20   # CSP ber-nonce, X-Frame-Options, nosniff
```

**5. Verifikasi Nginx**
```bash
sudo nginx -t
curl -sSI https://<domain-staging>/login | grep -iE 'content-security-policy|strict-transport|x-frame|referrer|permissions'
# port 3000 harus menolak dari luar:
curl -m 3 -sS http://<ip-publik>:3000/ || echo "OK: port internal tertutup"
```

**6. Rate limit lewat HTTP**
```bash
for i in $(seq 1 35); do
  curl -sS -o /dev/null -w "%{http_code}\n" -X POST https://<domain-staging>/login \
    -H 'content-type: application/x-www-form-urlencoded' \
    --data "email=uji.ratelimit@example.test&password=salah$i"
done
# lalu sebagai operator:
# SELECT scope, identifier, failures, blocked_until FROM login_attempts ORDER BY updated_at DESC LIMIT 5;
```
Ulangi dengan `-H 'X-Forwarded-For: 10.9.9.9'`; bila `TRUST_PROXY` benar, blokir tetap berjalan (header palsu diabaikan).

**7. Backup + restore ke staging (bukan menimpa production)**
```bash
pg_dump -Fc -h 127.0.0.1 -U <user> pam_mandiri_annur > backup-$(date +%F).dump
pg_restore -h 127.0.0.1 -U <user> -d pam_mandiri_annur_staging --no-owner --no-privileges backup-$(date +%F).dump
```
Verifikasi (read-only) di DB staging — detail query di `DEPLOY.md` §11.1:
```sql
select count(*) from "User"; select count(*) from "Customer";
select count(*) from "Invoice"; select count(*) from "Payment";
select count(*) from "PaymentAllocation"; select count(*) from "MeterReading";
select count(*) from "AuditLog";
-- integritas (semua harus 0)
select count(*) from "Invoice" i left join "Customer" c on c.id = i."customerId" where c.id is null;
select count(*) from "PaymentAllocation" a left join "Invoice" i on i.id = a."invoiceId" where i.id is null;
select count(*) from "PaymentAllocation" a left join "Payment" p on p.id = a."paymentId" where p.id is null;
-- rekap
select status, count(*), sum(total) from "Invoice" group by status;
```
Jumlah record yang cocok **belum** membuktikan backup valid — wajib lanjut smoke test aplikasi terhadap DB staging hasil restore.

**8. Smoke test staging**
Login tiap peran, buka dashboard/tagihan/laporan/pengaturan/WhatsApp, cek angka piutang konsisten dengan `select` manual, buka modal & form (pantau Console browser untuk CSP), lalu jalankan `BASE=https://<domain-staging> node scripts/security-check.mjs`.

**9. Rollback plan**
Simpan rilis sebelumnya + zip artifact; untuk rollback: `systemctl stop pam-annur`, deploy artifact lama, `migrate status` (pastikan tidak ada migration yang belum kompatibel ke belakang), `systemctl start pam-annur`, lalu smoke test. Database: restore dari backup terakhir ke DB baru, **jangan** menimpa production tanpa persetujuan pemilik.

**10. Sebelum membuka ke publik**
Semua blocker di §2 harus tertutup dan tercatat di `STAGING_CHECKLIST.md`. Selama blocker itu terbuka, status proyek tetap **READY FOR STAGING**, bukan READY FOR PRODUCTION.
