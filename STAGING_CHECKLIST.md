# Checklist Staging — PAM Mandiri Annur

Dipakai operator sebelum aplikasi dibuka ke publik. Tandai `[x]` hanya bila
langkahnya benar-benar dijalankan dan hasilnya dicatat (tanggal + bukti).
Status proyek saat ini: **READY FOR STAGING**, belum **READY FOR PRODUCTION**.

## 1. Server & aplikasi

- [ ] Node.js versi didukung Next 16 (dikembangkan dengan Node 22 LTS/26), `node -v` dicatat
- [ ] Kode diekstrak di `/opt/pam-mandiri-annur`, `npm ci --no-audit --no-fund` sukses
- [ ] `node node_modules/prisma/build/index.js generate` sukses
- [ ] `npm run lint`, `tsc --noEmit`, `npm test`, `npm run build` sukses di server staging
- [ ] `node scripts/verify-build.mjs` → `OK: route test harness tidak ada di build produksi`
- [ ] `PAM_TEST_HARNESS` tidak diset (atau `0`) di `.env` staging/production

## 2. Environment & rahasia

- [ ] `.env` tidak ikut Git (`git check-ignore -v .env`)
- [ ] `SESSION_SECRET` acak ≥32 karakter, bukan placeholder (`GANTI_`, `CHANGE_ME`, `EXAMPLE`, `YOUR_...`)
- [ ] `WHATSAPP_SESSION_KEY` acak (hex 64 / base64 32 byte), berbeda dari `SESSION_SECRET`
- [ ] `APP_URL` HTTPS sesuai domain
- [ ] `DATABASE_URL` menunjuk database non-`_test` untuk staging/production
- [ ] `TRUST_PROXY="1"` **hanya** bila berada di belakang Nginx yang menimpa `X-Forwarded-For`
- [ ] `PASSWORD_RESET_ENABLED` tetap `0` (belum ada kanal email)
- [ ] Startup gagal-cepat bila secret salah: coba nilai placeholder → server menolak start (pesan hanya nama variabel)

## 3. Database

- [ ] Database staging kosong/terpisah dibuat
- [ ] `prisma migrate deploy` dijalankan; `prisma migrate status` → up to date
- [ ] Migration `20261220120000_login_rate_limit` ada (tabel `login_attempts`)
- [ ] Tidak ada data pelanggan asli di staging tanpa izin
- [ ] `prisma/seed.mjs`, `scripts/demo-seed.mjs`, `scripts/seed-billing-demo.mjs` menolak DB non-`_test`

## 4. Jaringan, systemd, Nginx, HTTPS

- [ ] `systemd-analyze verify /etc/systemd/system/pam-annur.service` tanpa error
- [ ] `ExecStart=... next start -p 3000 -H 127.0.0.1` (bukan `-p 127.0.0.1:3000`)
- [ ] `ss -ltnp | grep 3000` → hanya `127.0.0.1:3000`
- [ ] `sudo nginx -t` sukses, `systemctl reload nginx` sukses
- [ ] Sertifikat HTTPS valid, HTTP 301 → HTTPS
- [ ] Port 3000 dan 5432 tidak terbuka dari internet
- [ ] `proxy_pass http://127.0.0.1:3000` konsisten dengan port `ExecStart`

## 5. Keamanan aplikasi

- [ ] `scripts/security-check.mjs` dijalankan ke URL staging: header CSP ber-nonce,
      `object-src 'none'`, `frame-ancestors 'none'`, `X-Powered-By` tidak ada
- [ ] `style-src` masih `'unsafe-inline'` → dicatat sebagai risiko residual, bukan "CSP ketat"
      (inline `style={{...}}` dipakai chart & progress bar; `style` attribute tidak bisa diberi nonce)
- [ ] Verifikasi browser nyata: buka login, dashboard, tagihan, pelanggan, laporan, pengaturan;
      buka modal/drawer/dropdown, submit form, dan pastikan Console **tidak** melaporkan
      pelanggaran `Refused to apply inline style` / `Refused to execute inline script`
- [ ] Login gagal berulang dari satu IP terkena rate limit (30 gagal/15 menit → blokir 30 menit)
- [ ] Uji dari IP asli (bukan localhost) **dan** dengan `X-Forwarded-For` palsu dari klien:
      baris `login_attempts` harus mencatat IP asli, header palsu tidak mengubah identifier
      → butuh Nginx staging nyata; tanpa itu statusnya **NOT TESTED**
- [ ] Respons rate limit tidak memuat stack trace/nama tabel
- [ ] `/setup` → 404 di production/staging setelah admin ada
- [ ] `/reset-password` menampilkan "dinonaktifkan"
- [ ] Sandi `admin@annur.local` **sudah diganti** lewat `scripts/set-admin.mjs --reset-password`
      (sandi demo lama = BLOCKER production)
- [ ] Tidak ada akun demo lain yang bisa login di staging/production

## 6. Logging & monitoring

- [ ] Log service (`journalctl -u pam-annur`) tidak memuat token, cookie, QR, atau kredensial
- [ ] Rotasi log tersedia (`journald`/logrotate)
- [ ] Health check berkala ke `/login` (200) dan proses systemd (`Restart=always`)
- [ ] Prosedur pemberitahuan bila service mati (operator tahu cara cek `systemctl status`)

## 7. WhatsApp

- [ ] Sesi WhatsApp milik pemilik (OWNER-VERIFIED) tidak dihapus/di-pairing ulang tanpa izin
- [ ] Folder `WHATSAPP_SESSION_DIR` `chmod 700`, di luar webroot, tidak ikut Git
- [ ] Halaman integrasi WhatsApp hanya bisa diakses role yang berhak (SUPER_ADMIN)
- [ ] Uji kirim hanya ke nomor uji yang disetujui pemilik
- [ ] Outbox mencegah duplikat (satu tagihan+periode satu pesan)

## 8. Backup & restore

- [ ] `pam-backup-db.sh` dijalankan manual, dump terbentuk, `pg_restore --list` tanpa error
- [ ] Dump dienkripsi sebelum keluar server dan disalin offsite
- [ ] Retensi 30 hari + salinan mingguan berjalan
- [ ] Restore memakai strategi yang benar (DEPLOY.md §11.0): full dump `-Fc` → DB **baru kosong**,
      **tanpa** `prisma migrate deploy` lebih dulu dan **tanpa** `--clean`
- [ ] `pg_restore --exit-on-error` dipakai; log restore diperiksa (tidak ada `warning: errors ignored`)
- [ ] Query verifikasi §11.1 dijalankan (tabel `"User"`, `"Customer"`, `"Invoice"`, `"Payment"`), integritas 0 masalah
- [ ] Data production yang ikut ter-restore sudah **dianonimkan** sebelum staging diakses orang lain
      (nama/telepon pelanggan, hash sandi selain akun tester, `TRUNCATE "Session"`, outbox & sesi WhatsApp tidak disalin)
- [ ] Smoke test aplikasi pada hasil restore lolos
- [ ] Tanggal + file dump + hasil dicatat

## 9. Rollback

- [ ] Rilis sebelumnya disimpan (kode + `.next` lama) atau tag Git tercatat
- [ ] Dump sebelum migrasi (`sebelum-migrasi-YYYYMMDD.dump`) tersedia
- [ ] Langkah rollback bagian 14 DEPLOY.md dibaca operator dan diuji di staging

## 10. Keputusan pemilik

- [ ] Interpretasi blok tarif progresif (inklusif vs eksklusif) dikonfirmasi tertulis
      → tanpa itu penerbitan tagihan otomatis berbasis tarif tetap **BLOCKED**
- [ ] Persetujuan membuka staging ke publik terbatas (bila ada)
