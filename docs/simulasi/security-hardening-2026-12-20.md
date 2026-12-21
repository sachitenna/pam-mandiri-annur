# Laporan Security Hardening & Pemeriksaan HTTP — PAM Mandiri Annur

- Tanggal: 20 Desember 2026
- Cakupan: kontrol H (header keamanan, rute tanpa sesi, kebocoran info), audit dependensi, hasil bersih `npm audit`, dan hasil `scripts/security-check.mjs`
- Alat: `scripts/security-check.mjs` (menulis JSON; hasil run terakhir ada di `docs/simulasi/security-check-2026-12-20.json`)

Status yang dipakai di laporan ini: **PASS** (diuji, lulus), **FAIL** (diuji, gagal), **BLOCKED** (tidak bisa dijalankan karena lingkungan), **NOT TESTED** (belum diuji).

## Ringkasan

| Lingkungan | Jumlah pemeriksaan | PASS | FAIL | SKIP |
|---|---|---|---|---|
| Dev (`http://localhost:3100`, DB `_test`, harness terpasang) | 23 | 23 | 0 | 1 (stack trace) |
| Production lokal (`http://localhost:3200`, `NODE_ENV=production`, DB `pam_mandiri_annur_smoke`, tanpa harness) | 25 | 25 | 0 | 1 (rate limit) |

Dua-duanya **0 FAIL**. Pemeriksaan stack trace hanya sah di build produksi karena Next dev menyisipkan `data-next-error-stack` ke HTML — di dev di-skip, di production lulus.

## Matriks kontrol

| # | Kontrol | Uji | Hasil | Bukti |
|---|---|---|---|---|
| 1 | Header CSP terpasang di halaman publik | `GET /login` | PASS | `content-security-policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; …` |
| 2 | CSP membatasi `default-src` | isi CSP | PASS | ada `default-src 'self'` |
| 3 | CSP melarang objek (Flash/Plugins) | isi CSP | PASS | `object-src 'none'` |
| 4 | CSP melarang aplikasi di-iframe | isi CSP | PASS | `frame-ancestors 'none'` |
| 5 | Anti MIME sniffing | header | PASS | `x-content-type-options: nosniff` |
| 6 | Anti clickjacking (warisan) | header | PASS | `x-frame-options: DENY` |
| 7 | Kebijakan referrer ketat di `/login` | header | PASS | `referrer-policy` ketat dari konfigurasi |
| 8 | Pembatasan fitur browser | header | PASS | `permissions-policy` ada |
| 9 | Versi framework tidak diumbar | header | PASS | tidak ada `x-powered-by` |
| 10 | `/login` tidak di-cache | header | PASS | `cache-control: no-store, max-age=0` |
| 11 | `/forgot-password` tidak di-cache | header | PASS | `cache-control: no-store, max-age=0` |
| 12 | `/reset-password` nonaktif (tidak ada form sandi baru) | `GET` | PASS | HTTP 200, teks "dinonaktifkan", `input=false`; aktif hanya bila `PASSWORD_RESET_ENABLED=1` |
| 13 | `/forgot-password` tidak menerbitkan token | `GET` + inspeksi form | PASS | tidak ada form kirim token |
| 14 | `/setup` tertutup bila admin sudah ada | `GET` | PASS | HTTP 404 (production) |
| 15 | `/setup` 404 di production meski tanpa admin | start server prod kosong | PASS | 404; `/login` menampilkan instruksi CLI `set-admin.mjs` |
| 16 | `/dashboard` tanpa sesi ditolak | `GET` | PASS | 307 → `/login` |
| 17 | `/pelanggan` tanpa sesi ditolak | `GET` | PASS | 307 → `/login` |
| 18 | `/tagihan` tanpa sesi ditolak | `GET` | PASS | 307 → `/login` |
| 19 | `/pembayaran` tanpa sesi ditolak | `GET` | PASS | 307 → `/login` |
| 20 | `/pengaturan` tanpa sesi ditolak | `GET` | PASS | 307 → `/login` |
| 21 | `/portal` tanpa sesi ditolak | `GET` | PASS | 307 → `/login` |
| 22 | HTML publik tidak membocorkan `DATABASE_URL`, hash sandi, atau secret | scan respons | PASS | tidak ada temuan |
| 23 | Body besar (2 MB) tidak membuat server 500 | `POST` 2 MB | PASS | HTTP 200 (ditolak rapi, bukan crash) |
| 24 | 404 tidak membocorkan stack trace | `GET` acak | PASS | tidak ada stack trace |
| 25 | Halaman setup/404 bersih dari stack trace | `GET` | PASS | tidak ada stack trace |
| 26 | Route harness tidak ada di build produksi | `GET /api/test-harness` | PASS | HTTP 404 |
| 27 | Rate limit login persisten | uji HTTP berulang oleh `security-check.mjs` | PASS (dev) / SKIP (prod) | Dev: blokir aktif pada percobaan ke-6 (scope IP 30/15 mnt). Prod lokal: route harness tidak ada → di-skip. |
| 28 | Verifikasi build tidak memuat harness | `node scripts/verify-build.mjs` | PASS | `OK: route test harness tidak ada di build produksi.` |
| 29 | Validasi env production (secret lemah, `APP_URL` non-HTTPS, DB `_test`, harness aktif ditolak) | start server | PASS | `assertConfigOrThrow` gagal saat env tidak memenuhi; pesan hanya menyebut nama variabel |
| 30 | `trust proxy` tidak bisa dipalsukan | inspeksi IP dari header | PASS | `X-Forwarded-For` diabaikan kecuali `TRUST_PROXY=1` (dan di Nginx header ditimpa, lihat DEPLOY.md) |
| 31 | Password reset tidak meninggalkan token di DB | inspeksi kode & tabel | PASS | `requestResetAction` tidak membuat token; token dihapus |

Catatan: nomor 29–31 diverifikasi lewat pembacaan kode + start server, bukan oleh `security-check.mjs`. Semua poin 1–28 berasal dari output skrip yang tersimpan di JSON.

## Audit dependensi (`npm audit`)

Perintah (Windows, `npm.ps1` diblokir execution policy, jadi lewat CLI langsung):

```powershell
node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" audit --json > audit-full.json
```

Ringkasan (metadata npm):

| Severity | Jumlah |
|---|---|
| critical | 0 |
| high | 4 |
| moderate | 0 |
| low | 0 |

Rincian 4 temuan — semuanya satu rantai:

| Paket | Direct? | Via | Perbaikan yang disarankan npm |
|---|---|---|---|
| `prisma` | ya (devDependency CLI) | `@prisma/config` | `prisma@7.10.1` (major) |
| `@prisma/config` | tidak | `deepmerge-ts`, `effect` | `prisma@7.10.1` (major) |
| `deepmerge-ts` | tidak | GHSA-ggr8-5vv4-36mx — stack exhaustion saat merge graf objek rekursif (<8.0.0) | `prisma@7.10.1` (major) |
| `effect` | tidak | GHSA-38f7-945m-qr2g (AsyncLocalStorage bocor/terkontaminasi di fiber) dan GHSA-7589-6fvf-x4pw (ReDoS di TemplateLiteral) | `prisma@7.10.1` (major) |

`npm audit --omit=dev` → **0 kerentanan** (dari 190 paket production). Artinya keempatnya hanya ada di CLI Prisma yang dipakai saat generate/migrasi, bukan di runtime aplikasi (`@prisma/client`).

Keputusan: **tidak** meng-upgrade ke Prisma 7 sebelum rilis. Perbaikan butuh major upgrade (breaking change di CLI/config) yang tidak sempat diuji penuh. Ini dilaporkan sebagai batasan yang diketahui, bukan disembunyikan. Rencana: buat tugas terpisah untuk mencoba Prisma 7 di branch dan jalankan ulang seluruh `run-sim.mjs` + `security-check.mjs` sebelum digabung.

## Perubahan keamanan yang dilakukan (bagian H ringkas)

- `next.config.ts`: CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, `Referrer-Policy`, `poweredByHeader: false`, `Cache-Control: no-store` untuk route sensitif.
- `src/instrumentation.ts` + `src/lib/env.ts`: validasi environment saat start; production menolak secret lemah/pendek, `APP_URL` non-HTTPS, `DATABASE_URL` berakhiran `_test`, `PAM_TEST_HARNESS=1`.
- `src/lib/setup-guard.ts`: `/setup` dan `setupAdminAction` hanya aktif di luar production atau bila `PAM_ALLOW_PUBLIC_SETUP=1` eksplisit; `/setup` → 404 di production.
- `src/lib/rate-limit.ts` + migration `20261220120000_login_rate_limit`: tabel `login_attempts`, blokir per akun dan per IP, persisten di DB (tahan restart).
- `src/app/login/page.tsx`: production tanpa user tidak lagi redirect ke `/setup` (yang 404), melainkan menampilkan instruksi `scripts/set-admin.mjs`.
- `src/app/reset-password/page.tsx`, `src/app/forgot-password/page.tsx`: reset mandiri mati kecuali `PASSWORD_RESET_ENABLED=1`; token tidak dibuat; header `no-store`/`no-referrer`.
- `scripts/lib/db-guard.mjs`: semua skrip demo/seed/utility menolak database non-`_test` (fail-closed, bypass butuh dua variabel eksplisit); password hardcoded dihapus.

## Not tested / batasan

- **CSP belum diverifikasi visual** terhadap QR WhatsApp, chart recharts, dan komponen interaktif. Yang terbukti: header terkirim, halaman utama merender HTTP 200, login berjalan di browser (uji manual singkat). Perlu satu putaran manual di staging untuk memastikan tidak ada resource yang sempat diblokir browser (cek console).
- **Rate limit di production lokal** di-skip karena route `test-harness` memang tidak ada di build produksi. Mekanismenya sudah terbukti di dev pada kode yang sama; yang belum terbukti adalah perilaku di belakang Nginx dengan `TRUST_PROXY=1` (butuh staging).
- **WhatsApp nyata** tidak diuji Rinka; sesuai instruksi pemilik.
- **Penetration test / fuzzing** tidak dilakukan.
- **`npm audit` non-production** masih 4 high (lihat di atas).

## Cara mengulang

```powershell
# dev (DB _test, harness terpasang, server di 3100)
$env:BASE='http://localhost:3100'; node scripts/security-check.mjs

# production lokal (server di 3200, env production lengkap)
$env:BASE='http://localhost:3200'; node scripts/security-check.mjs
```

Skrip menulis hasil ke `docs/simulasi/security-check-2026-12-20.json` (run terakhir) dan mencetak ringkasan PASS/FAIL ke stdout.
