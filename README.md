# PAM Mandiri Annur

Aplikasi administrasi PAM (Perusahaan Air Minum) berbasis Next.js: pencatatan meter, tarif progresif, penerbitan tagihan, pembayaran & alokasi, kas, inventaris, pengaduan, pekerjaan teknis, dan WhatsApp Auto Tagih. Ini aplikasi operasional **internal**: penggunanya hanya admin dan pekerja PAM yang punya akun; pelanggan hanya data, tanpa akun maupun portal.

## Ringkasan teknis

| Bagian | Teknologi |
|---|---|
| Framework | Next.js 16 (App Router, Server Actions), React 19 |
| Bahasa | TypeScript (strict) |
| Database | PostgreSQL 16 + Prisma 6 |
| Auth | Sesi cookie `pam_session` (HttpOnly), hash Argon2id |
| UI | Tailwind CSS 4, lucide-react, recharts |
| WhatsApp | Baileys (sesi tersimpan lokal, terenkripsi) |

Peran staf: `SUPER_ADMIN`, `ADMIN`, `SUPERVISOR`, `CASHIER`, `METER_READER`, `TECHNICIAN`. Enum `CUSTOMER` masih ada di skema Prisma sebagai warisan, tetapi tidak diberi permission, tidak bisa login, dan tidak punya halaman apa pun.

## Menjalankan di lokal

```bash
npm ci
cp .env.example .env          # isi DATABASE_URL & SESSION_SECRET
npx prisma migrate deploy     # atau `migrate dev` untuk pengembangan
npm run dev                   # http://localhost:3000
```

Database pengembangan **harus** berakhiran `_test` bila ingin menjalankan skrip simulasi/seed (ada guard yang menolak database lain).

## Perintah penting

```bash
npm run dev          # server pengembangan
npm run build        # build produksi
npm start            # jalankan hasil build
npm run lint         # eslint
npm run test:tariff  # unit test batas tarif progresif
node scripts/verify-build.mjs    # pastikan route uji tidak ikut build produksi
```

Pemeriksaan tipe: `node node_modules/typescript/bin/tsc --noEmit`
(pada Windows, `npx`/`.ps1` bisa diblokir execution policy — panggil `node` langsung seperti di atas).

## Struktur singkat

```
src/app            halaman & server action (route group `(app)` = area staf, `portal` = pelanggan)
src/lib            auth, rbac, tarif, uang, rate limit, validasi env
prisma/            schema + migration
scripts/           utilitas operator (set-admin, backup, simulasi) + guard database
docs/              laporan simulasi, keamanan, tarif
tools/sim          route harness uji (tidak ikut build produksi)
```

## Akun administrator

Dibuat hanya lewat CLI, bukan halaman publik:

```bash
node scripts/set-admin.mjs --email admin@domain-anda --name "Nama Admin" --db pam_mandiri_annur
```

Halaman `/setup` otomatis 404 di production.

## Keamanan yang sudah terpasang

- Header CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, tanpa `X-Powered-By`.
- Halaman login/forgot/reset: `Cache-Control: no-store`; reset password `Referrer-Policy: no-referrer`.
- Rate limit login persisten di tabel `login_attempts` (per akun dan per IP, dengan masa blokir).
- Validasi environment saat startup: production menolak secret lemah, `APP_URL` non-HTTPS, dan database `_test`.
- Reset password mandiri dimatikan sampai ada kanal email aman.
- Skrip demo/seed/simulasi menolak database non-`_test` (guard fail-closed, bypass butuh dua variabel eksplisit).

## Deploy

Ikuti **[DEPLOY.md](DEPLOY.md)**: provisioning server, PostgreSQL least-privilege, systemd, Nginx + HTTPS, firewall, backup harian + retensi, uji restore ke staging, backup sesi WhatsApp terenkripsi, health check, rollback, dan checklist pasca-rilis.

## Dokumentasi lain

- `docs/tarif/README-tarif-progresif.md` — rumus & batas tarif progresif (ada item `OWNER CONFIRMATION REQUIRED`).
- `docs/simulasi/` — laporan simulasi operasional, uji keamanan, audit dependensi.
- `docs/simulasi/mobile/` — laporan audit tampilan mobile.

## Lisensi

Belum ditetapkan. Tambahkan `LICENSE` sebelum dipublikasikan sebagai proyek terbuka.
