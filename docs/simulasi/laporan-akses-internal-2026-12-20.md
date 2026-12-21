# Laporan Koreksi Arah Deployment — PAM Mandiri Annur

Tanggal: 2026-12-20
Lingkup: aplikasi internal (admin + pekerja PAM). Pelanggan hanya data, tanpa akun/portal.
Server uji: production build lokal di `http://localhost:3000`, DB `pam_mandiri_annur_local` (klon DB simulasi, port 55432).
DB produksi `pam_mandiri_annur` tidak disentuh.

## 1. Temuan yang membutuhkan perbaikan

| # | Temuan | Perbaikan |
|---|--------|-----------|
| 1 | Portal pelanggan (`/portal`, `/portal/tagihan`, `/portal/pengaduan`, `/portal/notifikasi`, `/portal/pembayaran`) masih ada, lengkap dengan aksi `portal.complaint` dan `src/lib/portal.ts` | Seluruh folder `src/app/portal/`, `src/app/actions/portal.ts`, `src/lib/portal.ts` dihapus. Rute `/portal*` sekarang 404. |
| 2 | Role `CUSTOMER` masih diberi permission dan bisa login | `src/lib/rbac.ts`: `STAFF_ROLES` + `isStaffRole()`, permission `CUSTOMER` kosong/tidak terdaftar. `getSessionUser` menolak sesi non-staf; login menolak akun non-staf tanpa membuat sesi. Enum `CUSTOMER` di Prisma dibiarkan (tanpa migrasi skema). |
| 3 | `scripts/security-check.mjs`, `scripts/sim/run-sim.mjs`, `scripts/demo-seed.mjs`, `tools/sim/harness-route.ts` masih menguji/membuat akun & rute portal | Diperbarui: uji `/portal*` = 404, login CUSTOMER ditolak, aksi staf tanpa sesi ditolak, user portal demo dihapus. |
| 4 | Label peran di UI memakai enum mentah (mis. "CUSTOMER") | `roleLabel()` di `src/lib/rbac.ts`, dipakai di layout & halaman akses ditolak. |
| 5 | (Putaran ini) Akun sisa role `CUSTOMER` (mis. `sim.pelanggan@annur.test`) masih tampil di daftar "Pengguna sistem" seolah akun staf aktif, dan tombol nonaktifkan/aktifkan bisa mengenainya | `src/app/(app)/pengaturan/page.tsx`: daftar pengguna difilter `role in STAFF_ROLES`. `src/app/actions/settings.ts`: `toggleUserStatusAction` menolak target non-staf (`isStaffRole`). |
| 6 | (Verifikasi) `README.md` masih mendeskripsikan aplikasi layanan pelanggan | Ditulis ulang: aplikasi operasional internal, daftar role tanpa CUSTOMER. |

Tidak ada perubahan pada: struktur tabel pelanggan, alur pencatatan meter, tarif/tagihan, pembayaran/rekonsiliasi, modul WhatsApp, modul operasional, role/permission staf.

## 2. File yang diubah (putaran koreksi deployment)

Dihapus:
- `src/app/portal/**` (9 file), `src/app/actions/portal.ts`, `src/lib/portal.ts`
- `src/components/sidebar.tsx` (sisa navigasi lama, tidak dipakai)

Diubah:
- `src/lib/rbac.ts` — `STAFF_ROLES`, `isStaffRole`, `roleLabel`, permission CUSTOMER dihapus
- `src/lib/auth.ts` — sesi non-staf ditolak
- `src/app/actions/auth.ts` — login menolak akun non-staf tanpa sesi
- `src/app/login/page.tsx`, `src/app/page.tsx`, `src/app/forgot-password/page.tsx`, `src/app/reset-password/page.tsx`, `src/app/setup/page.tsx` — tidak ada tautan/registrasi publik, reset password publik dimatikan
- `src/app/(app)/layout.tsx`, `src/app/(app)/akses-ditolak/page.tsx` — pakai `roleLabel`, halaman 403 internal
- `src/app/(app)/pengaturan/page.tsx`, `src/app/actions/settings.ts` — filter daftar pengguna staf + tolak kelola akun non-staf
- `src/components/shell.tsx`, `src/components/ui.tsx`, `src/components/form.tsx`, `src/app/globals.css` — penyesuaian navigasi/peran
- `README.md`, `tools/sim/harness-route.ts`, `scripts/security-check.mjs`, `scripts/sim/run-sim.mjs`, `scripts/demo-seed.mjs`

## 3. Hasil pengujian nyata (bukan statis)

Semua uji HTTP dijalankan terhadap server production build `http://localhost:3000`.

### 3.1 Akses tanpa login
- `scripts/security-check.mjs`: **36 PASS, 0 FAIL**.
- `/dashboard`, `/pelanggan`, `/tagihan`, `/pembayaran`, `/pengaturan` tanpa sesi → **307 ke `/login`**.
- `/api/whatsapp/status` tanpa sesi → **401**, body 49 byte (tidak memuat QR/sesi).
- `/laporan/export` tanpa sesi → **307 ke `/login`**.

### 3.2 API internal tanpa login
- `/api/whatsapp/status` → 401.
- `/laporan/export` → redirect login.
- Body 2 MB / 404 tidak menghasilkan stack trace atau 500.

### 3.3 Registrasi publik
- `/register` → 404, `/daftar` → 404, `/signup` → 404, `/portal` → 404, `/setup` → 404 (admin sudah ada).
- Grep `src/**` untuk `register|daftar akun|buat akun`: hanya fungsi rate-limit login, tanpa form/route pendaftaran.

### 3.4 Akses fitur sesuai role (uji browser nyata, akun sementara)
Akun `uji.kasir@annur.local` (CASHIER):
- Boleh (200): `/dashboard`, `/pelanggan`, `/tagihan`, `/pembayaran`, `/kas`, `/laporan`, `/notifikasi`, `/pengaturan/whatsapp`, `/pengaturan/whatsapp/template` (read-only + notice), `/whatsapp/riwayat`.
- Ditolak (`/akses-ditolak`): `/pengaduan`, `/pekerja`, `/pekerjaan-teknis`, `/inventaris`, `/tarif`, `/pencatatan-meter`, `/pengaturan`, `/audit-log`.
- Di `/pengaturan/whatsapp` tidak ada tombol QR/hubungkan (butuh `whatsapp.manage`).

Akun `uji.teknisi@annur.local` (TECHNICIAN, dibuat oleh admin lewat UI):
- Boleh: `/dashboard`, `/pekerjaan-teknis`, `/pengaduan`, `/inventaris`, `/pelanggan`.
- Ditolak: `/pencatatan-meter`, `/pembayaran`, `/tagihan`, `/kas`, `/laporan`, `/pekerja`, `/pengaturan`, `/whatsapp/riwayat`.

### 3.5 Pengelolaan akun pekerja oleh admin
- Login `admin@annur.local` → `/dashboard` OK.
- `/pengaturan`: form "Buat pengguna baru" hanya menawarkan 6 role staf (tanpa CUSTOMER).
- ADMIN membuat `uji.teknisi@annur.local` dengan role TECHNICIAN lewat form → muncul "Pengguna uji.teknisi@annur.local dibuat dengan peran TECHNICIAN." dan akun bisa login.
- Setelah rebuild, daftar "Pengguna sistem" tidak lagi menampilkan akun sisa `CUSTOMER` (`sim.pelanggan@annur.test`).
- Aksi buat/ubah akun memerlukan `user.manage` (hanya SUPER_ADMIN).

### 3.6 Akun non-staf
- Login CUSTOMER ditolak tanpa membuat sesi (diverifikasi di simulasi 238 pemeriksaan, 0 gagal).
- Rute `/portal*` → 404.

### 3.7 Kualitas & build
- `tsc --noEmit` → 0 error; `eslint src --max-warnings=0` → 0.
- `next build` (production) → sukses.
- `scripts/verify-build.mjs` → OK, route test harness tidak ada; satu-satunya route API: `/api/whatsapp/status`.
- `scripts/tests/run-all.mjs` → 5/5 file (91 assertion) lulus.
- `scripts/secret-scan.mjs` → bersih.
- Simulasi penuh (sebelumnya, DB `pam_mandiri_annur_sim_test`): 17 tahap, 238 pemeriksaan, 0 gagal, 1 NOT TESTED (kirim WhatsApp nyata).

## 4. Yang belum terverifikasi
- Kirim WhatsApp sungguhan (sesi WhatsApp logout; tidak diuji).
- Cookie `secure` di production pada host non-localhost via HTTP (di `localhost` login terbukti jalan; production sebenarnya wajib HTTPS).
- Nginx/systemd/HTTPS, rate limit via reverse proxy, restore `pg_dump`/`pg_restore`, CSP visual di production.
- Upgrade Prisma 7 (4 advisory high toolchain; tetap 6.16.2).
- Uji role ADMIN/SUPERVISOR/METER_READER di browser untuk putaran ini (permission dibaca dari `rbac.ts` dan diuji tidak langsung lewat simulasi).

## 5. Kondisi akhir
- Server production lokal **hidup** di `http://localhost:3000` (bind 127.0.0.1), DB `pam_mandiri_annur_local`.
- Postgres embedded hidup di port 55432.
- Akun sementara uji (`uji.kasir@`, `uji.teknisi@`) dan skrip sementara sudah dihapus.
- Kredensial admin lokal di `C:\Users\Tamu\.openclaw\workspace\LOCAL_DEV_LOGIN.txt` (tidak dicetak di laporan).
