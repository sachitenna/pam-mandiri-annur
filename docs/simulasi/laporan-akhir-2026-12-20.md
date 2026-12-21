# Laporan Akhir Pre-Deployment — PAM Mandiri Annur (Prompt A–K)

- Tanggal: 20 Desember 2026
- Repo: `pam-mandiri-annur/`
- Database production `pam_mandiri_annur`: **tidak disentuh** (tidak ada migration, reset, seed, atau skrip yang mengubahnya)
- Verdict: **READY FOR STAGING**

## 0. Verdict & alasan

**READY FOR STAGING** — semua butir A–K dikerjakan, diuji ulang, dan bukti tersimpan. Belum **READY FOR PRODUCTION** penuh karena tiga hal yang memang hanya bisa ditutup di staging/server nyata:

1. `security-check` production lokal belum menjalankan uji rate limit lewat HTTP (route harness tidak ada di build produksi) — mekanismenya terbukti di dev dengan kode yang sama.
2. CSP belum diverifikasi visual (QR/chart) di browser staging.
3. 4 kerentanan `npm audit` high ada di CLI Prisma (dev-only) dan baru bisa ditutup dengan upgrade mayor Prisma 7 — sengaja tidak dilakukan sebelum rilis.

Ketiganya terdokumentasi sebagai batasan, bukan kegagalan tes. Setelah 3 hal itu dan checklist perangkat fisik (bagian 9) selesai, status naik ke READY FOR PRODUCTION.

## 1. Ringkasan perubahan per butir

| Butir | Perubahan | Status |
|---|---|---|
| A. Rekonsiliasi keuangan | T15 ditulis ulang: saldo per invoice, pemisahan status, POSTED vs VOID, unallocated, 14 pemeriksaan independen + regresi CANCELLED | PASS (238 pemeriksaan, 0 gagal) |
| B. Harness keluar dari build | Route dipindah ke `tools/sim/harness-route.ts`; pemasang `scripts/sim/harness.mjs install|uninstall|status`; penjaga `scripts/verify-build.mjs` | PASS |
| C. Bootstrap super admin | `src/lib/setup-guard.ts`; `/setup` 404 di production; `/login` tampilkan instruksi CLI bila belum ada admin; `scripts/set-admin.mjs` menolak target salah | PASS |
| D. Password reset aman | Token tidak dibuat; `/reset-password` mati kecuali `PASSWORD_RESET_ENABLED=1`; `no-store` + `no-referrer` | PASS |
| E. Rate limit persisten | `src/lib/rate-limit.ts` + tabel `login_attempts` + migration `20261220120000_login_rate_limit` | PASS di dev; SKIP di production lokal (lihat §6) |
| F. Guard skrip demo/seed | `scripts/lib/db-guard.mjs` fail-closed; password hardcoded dihapus; sandi simulator acak per run | PASS (+ scan 0 sisa) |
| G. Tarif progresif | `scripts/tests/tariff-boundary.test.mjs` 9/9; helper text di form tarif; `docs/tarif/README-tarif-progresif.md` | PASS, 1 keputusan pemilik terbuka |
| H. Hardening production/API | `next.config.ts` (CSP, dll), `src/instrumentation.ts`, `src/lib/env.ts`, `scripts/security-check.mjs` | PASS (dev 23/0, prod 25/0) |
| I. Dokumentasi | `DEPLOY.md`, `.env.example`, `README.md` ditulis ulang | SELESAI |
| J. Regression & staging gate | Semua perintah di §3 dijalankan ulang setelah perubahan terakhir | PASS |
| K. Laporan akhir | Dokumen ini | SELESAI |

### File diubah / dibuat (ringkas)

**Baru:** `tools/sim/harness-route.ts`, `scripts/sim/harness.mjs`, `scripts/verify-build.mjs`, `scripts/security-check.mjs`, `scripts/lib/db-guard.mjs`, `scripts/tests/tariff-boundary.test.mjs`, `scripts/set-admin.mjs`, `src/lib/setup-guard.ts`, `src/lib/rate-limit.ts`, `src/lib/env.ts`, `src/instrumentation.ts`, `prisma/migrations/20261220120000_login_rate_limit/`, `DEPLOY.md`, `.env.example`, `docs/tarif/README-tarif-progresif.md`, `docs/simulasi/secret-scan-2026-12-20.md`, `docs/simulasi/security-hardening-2026-12-20.md`, `docs/simulasi/laporan-akhir-2026-12-20.md` (dokumen ini).

**Diubah:** `src/app/login/page.tsx`, `src/app/setup/page.tsx`, `src/app/forgot-password/page.tsx`, `src/app/reset-password/page.tsx`, `src/lib/auth.ts`, `src/app/actions/auth.ts`, `src/app/(app)/tarif/forms.tsx`, `next.config.ts`, `prisma/schema.prisma`, `package.json`, `.gitignore`, `README.md`, `docs/simulasi/laporan-simulasi-2026-12-20.md`, `scripts/demo-seed.mjs`, `scripts/seed-billing-demo.mjs`, `scripts/repair-counters.mjs`, `scripts/whatsapp-selftest.mjs`, `scripts/final-smoke.mjs`, `scripts/check-db.mjs`, `scripts/db-ping.mjs`, `scripts/dev-query.mjs`, `scripts/pg.mjs`, `scripts/sim/run-sim.mjs`.

Tidak ada perubahan pada: `src/lib/tariff.ts` (formula/nilai), `src/lib/whatsapp/*` (Baileys, format pesan, antrean, outbox, enkripsi, pairing).

## 2. Migration baru

| Migration | Isi | Diterapkan ke |
|---|---|---|
| `20261220120000_login_rate_limit` | tabel `login_attempts` + index | `pam_mandiri_annur_test`, `pam_mandiri_annur_smoke` |

**DB production `pam_mandiri_annur` tidak menerima migration ini** dan tidak disentuh sama sekali selama pekerjaan. Saat deploy, jalankan sekali: `npx prisma migrate deploy` (lihat DEPLOY.md §5). Daftar migration lengkap: `20261218012920_init`, `20261219071012_whatsapp_auto_billing`, `20261220120000_login_rate_limit`.

## 3. Perintah yang dijalankan & hasil

Semua perintah berjalan di Windows PowerShell (pakai `node node_modules\...` karena `npx`/`.ps1` diblokir execution policy).

| # | Perintah | Hasil |
|---|---|---|
| 1 | `npm ci --no-audit --no-fund` (via `node npm-cli.js`) | **sukses** — 638 paket, ada peringatan `allowScripts` untuk `esbuild`/`protobufjs`/`baileys` (script diblokir, build tetap jalan) |
| 2 | `node node_modules\prisma\build\index.js generate` | **OK** — Prisma Client ter-generate |
| 3 | `node node_modules\prisma\build\index.js validate` | **exit 0** — `The schema at prisma\schema.prisma is valid` |
| 4 | `node node_modules\typescript\bin\tsc --noEmit` | **exit 0** — 0 error |
| 5 | `node node_modules\eslint\bin\eslint.js .` | **exit 0** — 0 error/warning |
| 6 | `node scripts\tests\tariff-boundary.test.mjs` | **9/9 lulus, 0 gagal** |
| 7 | `node scripts\sim\run-sim.mjs` (DB `_test`, server 3100) | **17 tahap: 16 PASS, 0 FAIL, 0 BLOCKED, 1 NOT TESTED (WhatsApp nyata); 238 pemeriksaan, 0 gagal** |
| 8 | `$env:BASE='http://localhost:3100'; node scripts\security-check.mjs` | **23 PASS, 0 FAIL**, 1 SKIP (stack trace — hanya sah di build produksi) |
| 9 | `$env:BASE='http://localhost:3200'; node scripts\security-check.mjs` | **25 PASS, 0 FAIL**, 1 SKIP (rate limit — route harness tidak ada di build produksi) |
| 10 | `node node_modules\next\dist\bin\next build` | **sukses** — build produksi terbuat |
| 11 | `node scripts\verify-build.mjs` | **exit 0** — `- src/app/api/test-harness: tidak ada`; `OK: route test harness tidak ada di build produksi.` |
| 12 | `node scripts\sim\harness.mjs status` | Route terpasang: **tidak**; Penanda ada: **tidak**; `src/app/api/test-harness/route.ts` tidak ada |
| 13 | `npm audit --json` | **4 high, 0 critical/moderate/low**; `--omit=dev` → **0** (rincian §6) |

### Bukti HTTP server production lokal (port 3200)

- `/login` → 200 (ada input password)
- `/setup` → 404
- `/reset-password` → 200, teks "dinonaktifkan", tanpa input password
- `/forgot-password` → 200, tanpa form kirim token
- `/dashboard` → 307 `/login`
- `/api/test-harness` → 404
- halaman 404 tanpa stack trace
- body 2 MB → HTTP 200 (ditolak rapi, bukan 500)

## 4. Laporan simulasi (MD + JSON)

- `docs/simulasi/laporan-simulasi-2026-12-20.md` — sudah disinkronkan dengan hasil terbaru (238 pemeriksaan, 3 migration, harness di `tools/sim`, bagian G rekonsiliasi baru, bagian I.5/I.6 diperbarui, bagian K perintah baru, bagian L daftar berkas baru).
- `docs/simulasi/hasil-2026-12-20.json` — bukti mentah per pemeriksaan (`money.rumus`, `money.perStatus`, `money.perInvoice`, `money.rekonsiliasiCocok`).

### Rekonsiliasi baru (2026-12-20)

| Pos | Nilai |
|---|---|
| Invoice aktif (`UNPAID/PARTIAL/PAID/OVERDUE`) | Rp394.000 |
| Invoice CANCELLED (tidak masuk piutang) | Rp31.000 |
| Pembayaran POSTED | Rp135.000 |
| Alokasi dari POSTED | Rp135.000 |
| Belum teralokasi | Rp0 |
| Pembayaran VOID (tidak dihitung) | Rp34.000 |
| **Piutang aktif** | **Rp259.000** |
| Arus kas bersih (Rp135.000 − Rp50.000) | Rp85.000 |
| Status: PAID 2/Rp80.000, OVERDUE 8/Rp314.000, CANCELLED 1/Rp31.000 | — |

Rumus: piutang = Σ invoice aktif − alokasi pembayaran POSTED. `CANCELLED`/`DRAFT`/`PENDING_APPROVAL` tidak pernah dihitung; pembayaran `VOID` tidak dihitung. Selisih: **Rp0**.

## 5. Laporan security hardening per kontrol

Laporan lengkap: `docs/simulasi/security-hardening-2026-12-20.md`. JSON: `docs/simulasi/security-check-2026-12-20.json` (run production lokal).

| Kontrol | Hasil |
|---|---|
| CSP (default-src, object-src 'none', frame-ancestors 'none') | PASS |
| `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` | PASS |
| `Referrer-Policy`, `Permissions-Policy`, tanpa `X-Powered-By` | PASS |
| `Cache-Control: no-store` di `/login` & `/forgot-password` | PASS |
| `/reset-password` nonaktif, `/forgot-password` tanpa token | PASS |
| `/setup` 404 di production (dengan atau tanpa admin) | PASS |
| Semua rute staf + `/portal` tanpa sesi → 307 `/login` | PASS |
| HTML publik tanpa `DATABASE_URL`/hash/secret | PASS |
| Body 2 MB tidak 500 | PASS |
| 404 tanpa stack trace (production build) | PASS |
| Route harness tidak ada di build produksi | PASS |
| Rate limit login persisten | PASS di dev (blokir percobaan ke-6, IP 30/15 mnt); **SKIP** di prod lokal |
| Validasi env production | PASS |
| `TRUST_PROXY` / `X-Forwarded-For` tidak bisa dipalsukan | PASS |
| Audit dependensi runtime (`--omit=dev`) | PASS (0) |
| Audit dependensi penuh | **FAIL 4 high** (dev-only, rantai CLI Prisma — lihat §6) |

## 6. Audit dependensi — rincian

| Paket | Direct | Advisory | Perbaikan npm |
|---|---|---|---|
| `prisma` | ya (devDependency) | lewat `@prisma/config` | `prisma@7.10.1` (major) |
| `@prisma/config` | tidak | lewat `deepmerge-ts`, `effect` | idem |
| `deepmerge-ts` | tidak | GHSA-ggr8-5vv4-36mx (stack exhaustion) | idem |
| `effect` | tidak | GHSA-38f7-945m-qr2g, GHSA-7589-6fvf-x4pw (ReDoS) | idem |

Keputusan: tidak diupgrade sebelum rilis (butuh Prisma 7, breaking). Dilaporkan sebagai batasan; tugas terpisah untuk branch Prisma 7 sebelum dianggap tuntas.

## 7. Panduan deploy / backup / restore / rollback

Semua ada di `DEPLOY.md` (revisi, 16 bagian):

- **Deploy:** user OS `pam` non-root, PostgreSQL 16 + role `pam_app` least-privilege, `.env` chmod 600, `prisma migrate deploy`, `set-admin.mjs`, systemd `pam-annur.service` (listen `127.0.0.1:3000`, hardening `ProtectSystem=strict` dll), Nginx + certbot + `X-Forwarded-For` ditimpa + `TRUST_PROXY=1`, ufw (hanya 22/80/443), checklist pasca-rilis.
- **Backup:** `pg_dump -Fc` harian 02:30 via cron, retensi 30 hari, role `pam_backup` read-only, salinan offsite; backup sesi WhatsApp terenkripsi gpg.
- **Restore:** ke `pam_mandiri_annur_restore`/staging dulu (latihan bulanan), restore darurat production hanya dengan persetujuan pemilik + langkah eksplisit.
- **Rollback:** kode (checkout commit lama + rebuild, simpan `last-good-rev`), database (restore dump `sebelum-migrasi-*.dump`), kriteria kapan rollback.

Perubahan kunci di DEPLOY.md dibanding versi lama: tidak lagi memakai `migrate reset`, tidak ada login bawaan yang dipakai, instruksi ganti sandi `admin@annur.local` lewat `--reset-password`, catatan jujur batasan (reset password mati, tarif progresif menunggu keputusan, 4 high dev-only).

## 8. Keputusan pemilik (`OWNER CONFIRMATION REQUIRED`)

| # | Keputusan | Default saat ini | Dampak bila diubah |
|---|---|---|---|
| 1 | **Semantik batas tarif progresif** — blok inklusif: blok `0–10` berarti 11 m³, `21+` baru terisi pada pemakaian 22 m³ | Formula tidak diubah, diuji 9/9, didokumentasikan di `docs/tarif/README-tarif-progresif.md` | Mengubah batas menjadi eksklusif akan mengubah tagihan pelanggan yang sudah terbit — butuh migration data & keputusan bisnis |
| 2 | Buka ulang periode tertutup yang sudah punya tagihan (termasuk yang sudah CANCELLED) | Ditolak (aturan lama) | Bila operasional butuh koreksi setelah terbit, alurnya harus ditambah atau aturan diubah |
| 3 | Aktifkan kembali reset password mandiri | Mati total sampai ada kanal email aman | Butuh penyedia email/SMTP + kebijakan token |
| 4 | Upgrade Prisma 7 untuk menutup 4 advisory high | Ditunda ke tugas terpisah | Butuh regression penuh setelah upgrade |
| 5 | Ganti sandi `admin@annur.local` sebelum dibuka publik | Sandi lama dipertahankan atas permintaan pemilik | Wajib diganti via `scripts/set-admin.mjs --reset-password` sebelum go-live |
| 6 | `TRUST_PROXY=1` di production | Wajib diset bila di belakang Nginx | Tanpa itu rate limit melihat IP proxy, bukan IP klien |

## 9. Checklist manual perangkat fisik (diserahkan ke Sachi)

Belum diuji Rinka karena butuh perangkat nyata:

- [ ] Buka di HP Android & iPhone: login, dashboard, daftar pelanggan (mode kartu/tabel), form pencatatan meter
- [ ] Notch/Dynamic Island tidak menutupi header; safe-area bawah tidak menutupi tombol aksi
- [ ] Keyboard virtual tidak menutupi input di form pembayaran & pencatatan
- [ ] Zoom iOS (pinch & double-tap) pada tabel dan halaman detail
- [ ] Halaman tanpa JavaScript (mode JS off) → apakah tetap menampilkan pesan yang masuk akal
- [ ] Login & alur utama di browser HP dengan sinyal lemah (3G/throttle)
- [ ] Buka QR WhatsApp di HP (pastikan CSP tidak memblokir) — setelah login ulang
- [ ] Cetak tagihan / print preview di perangkat HP & desktop

## 10. Yang belum diuji / batasan jujur

- Pengiriman WhatsApp nyata: sudah diuji pemilik sebelumnya; Rinka tidak mengirim pesan nyata dan tidak menyentuh sesi.
- Rate limit lewat HTTP di production lokal: SKIP (harness tidak ada di build produksi). Terbukti di dev dengan kode yang sama.
- CSP belum diverifikasi visual di browser (QR, chart recharts, modal).
- Belum ada uji beban / pentest / fuzzing.
- Zip deploy yang lama belum memuat perubahan terbaru — lihat §11.

## 11. Artefak & langkah sinkronisasi

- Root repo bersih: `audit-full.json` dan `sim-run.log` sudah dihapus.
- Proses yang dibuat selama tes (server produksi lokal port 3200, Postgres embedded port 55432, DB `pam_mandiri_annur_smoke`) dimatikan/dibersihkan setelah laporan ini ditulis.
- Zip deploy: dibuat ulang setelah semua perubahan kode selesai, dan **belum** diuji ekstrak di folder kosong + `npm ci` + build dari nol (rekomendasi: lakukan sekali di server staging sebelum production).
- Git: belum di-commit; Sachi yang push/deploy (sesuai permintaan).

## 12. Rekomendasi akhir

**READY FOR STAGING.** Lanjut ke server staging: pasang sesuai `DEPLOY.md`, jalankan `npx prisma migrate deploy`, `node scripts/verify-build.mjs`, dan satu putaran manual (checklist §9 + login admin). Bila staging lulus tanpa temuan baru, status dapat dinaikkan ke **READY FOR PRODUCTION** dengan syarat:

1. Sandi `admin@annur.local` sudah diganti.
2. `TRUST_PROXY=1` terpasang dan Nginx menimpa `X-Forwarded-For`.
3. Backup harian + uji restore ke staging sukses minimal sekali.
4. Keputusan pemilik §8 nomor 1 (tarif progresif) sudah dikonfirmasi.
5. CSP diverifikasi visual di staging.
