# Panduan Deploy — PAM Mandiri Annur

Dokumen ini untuk memasang aplikasi di **server/VPS yang bisa diakses publik**.
Semua contoh memakai Ubuntu 22.04/24.04 + PostgreSQL 16 + Node.js 22 LTS. Sesuaikan nama domain.

> **Status database production saat ini:** kosong, hanya berisi satu akun
> `admin@annur.local` (SUPER_ADMIN) dan template WhatsApp bawaan.
> Jangan pernah menjalankan seed/demo/simulasi pada database production.

Daftar isi:

1. [Persiapan server](#1-persiapan-server)
2. [Ambil kode & build](#2-ambil-kode--build)
3. [Database production (least privilege)](#3-database-production-least-privilege)
4. [Konfigurasi environment & rahasia](#4-konfigurasi-environment--rahasia)
5. [Migrasi skema](#5-migrasi-skema)
6. [Buat akun Super Admin dari CLI](#6-buat-akun-super-admin-dari-cli)
7. [Menjalankan dengan systemd](#7-menjalankan-dengan-systemd)
8. [Nginx + HTTPS](#8-nginx--https)
9. [Firewall](#9-firewall)
10. [Backup database harian & retensi](#10-backup-database-harian--retensi)
11. [Restore & uji restore ke staging](#11-restore--uji-restore-ke-staging)
12. [Backup sesi WhatsApp (terenkripsi)](#12-backup-sesi-whatsapp-terenkripsi)
13. [Health check](#13-health-check)
14. [Rollback](#14-rollback)
15. [Checklist pasca-rilis](#15-checklist-pasca-rilis)
16. [Catatan jujur: status fitur & batasan](#16-catatan-jujur-status-fitur--batasan)

---

## 1. Persiapan server

Minimal 2 vCPU / 2 GB RAM / 20 GB disk. Yang harus tersedia: Node.js 22 LTS, PostgreSQL 16, Nginx, `certbot`, `git`, `openssl`, `gpg`.

### 1.1 Buat user OS khusus aplikasi

Aplikasi **tidak boleh** berjalan sebagai `root`.

```bash
# user sistem tanpa login shell
sudo useradd --system --create-home --shell /usr/sbin/nologin pam
sudo mkdir -p /opt/pam-mandiri-annur /var/backups/pam /var/log/pam
sudo chown -R pam:pam /opt/pam-mandiri-annur /var/backups/pam /var/log/pam
sudo chmod 750 /opt/pam-mandiri-annur /var/backups/pam
```

### 1.2 Install Node.js 22 LTS

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v   # harus 22.x atau lebih baru
```

### 1.3 Install PostgreSQL 16 & Nginx

```bash
sudo apt-get install -y postgresql-16 postgresql-client-16 nginx certbot python3-certbot-nginx
```

Pastikan PostgreSQL hanya mendengar di `localhost`:

```bash
sudo grep -n "^listen_addresses" /etc/postgresql/16/main/postgresql.conf
# listen_addresses = 'localhost'
```

---

## 2. Ambil kode & build

```bash
sudo -u pam git clone <URL-REPO> /opt/pam-mandiri-annur
cd /opt/pam-mandiri-annur
```

Build memakai `npm ci` agar dependensi persis mengikuti `package-lock.json`:

```bash
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && npm ci --no-audit --no-fund'
```

> **Catatan npm 11+:** ada peringatan `install-scripts ... not yet covered by allowScripts`
> untuk `@whiskeysockets/baileys`, `esbuild`, dan `protobufjs`. Script yang diblokir
> hanya berisi pengecekan versi Node dan postinstall opsional; build & runtime tetap
> jalan tanpa itu. Kalau ingin mengizinkan secara eksplisit:
> `npm install-scripts approve esbuild protobufjs baileys` (satu kali per mesin).

Siapkan `.env` dulu (bagian 4) sebelum build, lalu:

```bash
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && npx prisma generate && npm run build'
```

Lalu **wajib** memverifikasi build tidak memuat route uji:

```bash
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && node scripts/verify-build.mjs'
# harus berakhir: OK: route test harness tidak ada di build produksi.
```

> Build akan **gagal** bila `NEXT_PUBLIC_*` atau file `.env` memuat `PAM_TEST_HARNESS=1`
> di production (validasi env saat startup juga menolak).

---

## 3. Database production (least privilege)

Jalankan sebagai superuser PostgreSQL (`sudo -u postgres psql`). Ganti `SANDI_KUAT` dengan sandi acak.

```sql
-- peran aplikasi: boleh login, TIDAK superuser, TIDAK membuat database/role
CREATE ROLE pam_app LOGIN PASSWORD 'SANDI_KUAT' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;

CREATE DATABASE pam_mandiri_annur OWNER pam_app ENCODING 'UTF8';
\c pam_mandiri_annur

-- skema milik aplikasi; cabut hak publik
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO pam_app;

-- database khusus backup (opsional): hanya-baca untuk dump
-- GRANT CONNECT ON DATABASE pam_mandiri_annur TO pam_backup;
```

Aturan penting:

| Aturan | Alasan |
|---|---|
| Nama database **tidak boleh** berakhiran `_test` | Server production menolak start bila mendeteksi DB uji |
| Jangan pakai user `postgres` untuk aplikasi | Meminimalkan dampak bila kredensial bocor |
| `DATABASE_URL` di `.env` hanya bisa dibaca user `pam` | `chmod 600 .env`, `chown pam:pam` |
| Aktifkan `ssl&#95;mode` bila PostgreSQL di host terpisah | `?sslmode=require` di URL |

Cek hak akses setelah migrasi:

```sql
\dt                       -- semua tabel harus dimiliki pam_app
SELECT has_database_privilege('pam_app','pam_mandiri_annur','CREATE'); -- harus false
```

---

## 4. Konfigurasi environment & rahasia

```bash
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && cp .env.example .env && chmod 600 .env'
sudo -u pam -H nano /opt/pam-mandiri-annur/.env
```

Isi minimal production:

```env
DATABASE_URL="postgresql://pam_app:SANDI_KUAT@localhost:5432/pam_mandiri_annur?schema=public"
SESSION_SECRET="<hasil: node -e "console.log(require('crypto').randomBytes(48).toString('base64'))">"
APP_URL="https://pam.domain-anda"
WHATSAPP_SESSION_KEY="<hasil: openssl rand -hex 32>"
WHATSAPP_SESSION_DIR="/var/lib/pam/whatsapp-session"
# TRUST_PROXY="1"   # hanya bila di belakang Nginx dan Nginx menimpa X-Forwarded-For
```

Aturan rahasia:

- `SESSION_SECRET` dan `WHATSAPP_SESSION_KEY` dibuat acak, **beda** satu sama lain, dan **tidak** dibagikan lewat chat/email.
- Simpan salinan di password manager tim, bukan di repo.
- `.env`, `storage/`, `*.dump`, `*.sql` sudah masuk `.gitignore`. Cek ulang: `git check-ignore -v .env storage/x`.
- Validasi konfigurasi otomatis saat start. Pesan hanya menyebut **nama** variabel, tidak pernah nilainya.

Nilai yang **ditolak** di production: `SESSION_SECRET` < 32 karakter, bernilai contoh (`changeme`, `secret`, …) atau masih berupa teks instruksi/placeholder (`GANTI_...`, `CHANGE_ME`, `REPLACE_ME`, `EXAMPLE`, `YOUR_...`, `<...>`, `MINIMAL_32`, `HEX_64`), `APP_URL` bukan HTTPS, `WHATSAPP_SESSION_KEY` kosong/pendek/placeholder, `DATABASE_URL` berakhiran `_test`, `PAM_TEST_HARNESS=1`.
`.env.example` sengaja membiarkan `SESSION_SECRET=""` dan `WHATSAPP_SESSION_KEY=""`; isi sendiri dengan nilai acak (`openssl rand -base64 48` / `openssl rand -hex 32`). Uji otomatis: `node --import tsx scripts/tests/env-config.test.mjs`.

### Akun `admin@annur.local`

**BLOCKER PRODUCTION:** akun ini sudah ada di database production dengan sandi demo lama. Sandi demo = kredensial publik (pernah tertulis di riwayat proyek/skrip), jadi tidak boleh dipakai saat aplikasi bisa diakses publik. Operator **wajib** mengganti sandinya lewat CLI sebelum membuka akses (bagian 6):

```bash
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && set -a && . ./.env && set +a && \
  node scripts/set-admin.mjs --email admin@annur.local --reset-password --db pam_mandiri_annur'
```

Agent tidak mengubah database production. Sampai operator mengonfirmasi sandi sudah diganti, status production tetap **BLOCKED**. Halaman `/setup` mati (404) di production; satu-satunya jalur provisioning Super Admin adalah `scripts/set-admin.mjs` (butuh akses shell ke server).

---

## 5. Migrasi skema

Jalankan setelah `.env` terisi dan sebelum service dinyalakan:

```bash
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && set -a && . ./.env && set +a && npx prisma migrate deploy'
```

Aturan:

- **Selalu** `migrate deploy` di production. Jangan `migrate dev`, `migrate reset`, `db push`, atau `db seed`.
- Migration yang ada saat dokumen ini ditulis:
  - `20261218012920_init`
  - `20261219071012_whatsapp_auto_billing`
  - `20261220120000_login_rate_limit` (tabel `login_attempts` untuk rate limit login persisten)
- Sebelum migrasi apa pun, ambil dump (bagian 10) dan simpan sebagai `sebelum-migrasi-YYYYMMDD.dump`.
- Migrasi yang belum pernah diuji ke production **harus** dicoba dulu di database staging/`_test` (bagian 11).

Cek status tanpa mengubah apa pun:

```bash
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && set -a && . ./.env && set +a && npx prisma migrate status'
```

---

## 6. Buat akun Super Admin dari CLI

Satu-satunya jalur resmi membuat/mengubah administrator di production. Halaman `/setup` **mati** (404) di production.

Interaktif (sandi diminta lewat prompt tersembunyi):

```bash
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && set -a && . ./.env && set +a && \
  node scripts/set-admin.mjs --email admin@domain-anda --name "Nama Admin" --db pam_mandiri_annur'
```

Untuk otomatisasi/CI, sandi lewat stdin (tidak muncul di `ps` atau shell history):

```bash
printf '%s' "$ADMIN_PASSWORD" | sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && set -a && . ./.env && set +a && \
  node scripts/set-admin.mjs --email admin@domain-anda --name "Nama Admin" --password-stdin --db pam_mandiri_annur --yes'
```

Ganti sandi akun yang sudah ada:

```bash
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && set -a && . ./.env && set +a && \
  node scripts/set-admin.mjs --email admin@annur.local --reset-password --db pam_mandiri_annur'
```

Yang dilakukan skrip:

- Menolak `--password <teks>` (sandi tidak boleh lewat argumen).
- Menolak jalan bila `--db` tidak sama persis dengan nama database di `DATABASE_URL` (mencegah salah target).
- Meminta ketik ulang nama database untuk target non-`_test` (kecuali `--yes`).
- Menghapus semua sesi lama akun tersebut setelah sandi diganti.

---

## 7. Menjalankan dengan systemd

`/etc/systemd/system/pam-annur.service`:

```ini
[Unit]
Description=PAM Mandiri Annur (Next.js)
Documentation=file:///opt/pam-mandiri-annur/DEPLOY.md
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
User=pam
Group=pam
WorkingDirectory=/opt/pam-mandiri-annur
Environment=NODE_ENV=production
Environment=NEXT_TELEMETRY_DISABLED=1
EnvironmentFile=/opt/pam-mandiri-annur/.env
# PENTING: -p = PORT, -H = HOSTNAME. Jangan menulis "-p 127.0.0.1:3000"
# (itu membuat Next mencoba port bernama "127.0.0.1:3000" dan gagal start).
ExecStart=/usr/bin/node node_modules/next/dist/bin/next start -p 3000 -H 127.0.0.1
Restart=always
RestartSec=5
# hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/pam-mandiri-annur/.next /var/lib/pam /var/log/pam
RuntimeDirectory=pam
UMask=0077
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
```

> `next start` hanya mendengarkan `127.0.0.1:3000`, jadi port aplikasi tidak pernah
> terbuka langsung ke internet. Semua akses lewat Nginx.
>
> Urutan flag diverifikasi terhadap Next.js 16.5.3 (`next start --help`):
> `-p, --port <port>` dan `-H, --hostname <hostname>`. Angka 3000 **wajib sama**
> dengan `proxy_pass` di bagian 8.

Aktifkan:

```bash
sudo mkdir -p /var/lib/pam && sudo chown pam:pam /var/lib/pam && sudo chmod 700 /var/lib/pam
# validasi sintaks unit sebelum dijalankan (systemd 250+)
sudo systemd-analyze verify /etc/systemd/system/pam-annur.service
sudo systemctl daemon-reload
sudo systemctl enable --now pam-annur
sudo systemctl status pam-annur --no-pager
sudo journalctl -u pam-annur -n 50 --no-pager
# buktikan hanya loopback yang mendengarkan
ss -ltnp | grep 3000   # harus menunjukkan 127.0.0.1:3000, BUKAN 0.0.0.0:3000
```

> **NOT TESTED:** unit systemd di atas belum pernah dijalankan pada server nyata
> selama pengembangan (tidak ada server staging). `systemd-analyze verify` dan
> `ss -ltnp` wajib dijalankan operator di server staging dan hasilnya dicatat.
> `systemd-analyze verify` hanya memeriksa sintaks/relasi unit, bukan apakah
> aplikasi benar-benar melayani request — tetap cek lewat `curl` di bagian 13.

Log service tidak boleh memuat token, cookie sesi, QR WhatsApp, atau kredensial. Bila menemukan, laporkan sebagai bug.

---

## 8. Nginx + HTTPS

`/etc/nginx/sites-available/pam-annur`:

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name pam.domain-anda;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name pam.domain-anda;

    ssl_certificate     /etc/letsencrypt/live/pam.domain-anda/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/pam.domain-anda/privkey.pem;

    # ukuran request: form unggah/aksi dibatasi 4MB di aplikasi
    client_max_body_size 5m;

    # header keamanan utama dihasilkan aplikasi (CSP, X-Frame-Options, dll).
    # Jangan digandakan di sini agar tidak bentrok.

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        # X-Forwarded-For DITIMPA (bukan ditambahkan) agar tidak bisa dipalsukan klien
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 60s;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/pam-annur /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d pam.domain-anda
```

Karena Nginx menimpa `X-Forwarded-For`, **set** `TRUST_PROXY="1"` di `.env` agar rate limit login memakai IP klien sebenarnya. Tanpa `TRUST_PROXY=1`, aplikasi sengaja mengabaikan header itu (mencegah spoofing).

Catatan topologi (jangan diaktifkan buta):

- `TRUST_PROXY=1` **hanya** sah bila satu-satunya jalan masuk adalah Nginx di
  mesin yang sama, dan Nginx menimpa `X-Forwarded-For` seperti contoh di atas.
  Bila port 3000 bisa dijangkau langsung (mis. bind ke `0.0.0.0` atau ada
  port-forward), header bisa dipalsukan klien dan limit per-IP bisa dilewati.
- Bila di depan Nginx masih ada CDN/proxy lain (Cloudflare dsb.), `$remote_addr`
  akan berisi IP proxy itu, bukan IP pengunjung. Tambahkan `ngx_http_realip_module`
  (`set_real_ip_from ...; real_ip_header CF-Connecting-IP;`) lalu tetap timpa
  `X-Forwarded-For` dengan `$remote_addr`. Tanpa itu, rate limit per-IP akan
  menganggap semua pengunjung satu IP.
- Limiter disimpan di tabel PostgreSQL `login_attempts`, jadi tetap berlaku
  lintas proses/instance (bukan in-memory). Batasannya: satu database, dan blokir
  per-IP mengunci seluruh pengguna di balik NAT/IP kantor yang sama.
- Respons penolakan tidak memuat detail internal (tanpa stack trace/nama tabel);
  pengguna hanya melihat pesan "coba lagi nanti" beserta sisa waktu.
- **NOT TESTED (butuh staging):** percobaan login gagal berulang dari satu IP
  harus menghasilkan blokir, dan header `X-Forwarded-For` palsu dari klien tidak
  boleh mengubah IP yang dicatat. Uji dengan:
  `for i in $(seq 1 35); do curl -s -o /dev/null -w "%{http_code}\n" -X POST https://pam.domain-anda/login -H 'X-Forwarded-For: 203.0.113.77' -d 'email=uji@contoh.id&password=salah'; done`
  lalu cek `select scope, identifier, failures, blocked_until from login_attempts;`
  di database staging: `identifier` untuk scope `ip` harus IP asli pengunjung,
  bukan `203.0.113.77`.

---

## 9. Firewall

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status verbose
```

Port **3000** dan **5432** tidak boleh dibuka. Verifikasi dari luar:

```bash
curl -sS -m 5 http://SERVER_IP:3000/ || echo "OK: port 3000 tertutup"
```

---

## 10. Backup database harian & retensi

Skrip `/usr/local/bin/pam-backup-db.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR=/var/backups/pam
RETENTION_DAYS=30
STAMP=$(date +%F-%H%M)
FILE="$BACKUP_DIR/pam_mandiri_annur-$STAMP.dump"

# kredensial dibaca dari file khusus root, bukan dari argumen (agar tidak terlihat di ps)
export PGPASSWORD="$(cat /etc/pam/pg_backup_password)"
pg_dump -h 127.0.0.1 -U pam_backup -d pam_mandiri_annur -Fc --no-owner --no-privileges -f "$FILE"
unset PGPASSWORD

chown pam:pam "$FILE"
chmod 640 "$FILE"

# retensi: hapus dump lebih tua dari RETENTION_DAYS
find "$BACKUP_DIR" -name 'pam_mandiri_annur-*.dump' -mtime +"$RETENTION_DAYS" -delete

# salin ke luar server (pilih salah satu, sesuaikan)
# rclone copy "$FILE" remote:pam-backup/db/
# aws s3 cp "$FILE" s3://bucket-pam-backup/db/ --storage-class STANDARD_IA
```

Siapkan user backup read-only dan file sandi root-only:

```sql
CREATE ROLE pam_backup LOGIN PASSWORD 'SANDI_BACKUP' NOSUPERUSER NOCREATEDB NOCREATEROLE;
GRANT CONNECT ON DATABASE pam_mandiri_annur TO pam_backup;
\c pam_mandiri_annur
GRANT USAGE ON SCHEMA public TO pam_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO pam_backup;
ALTER DEFAULT PRIVILEGES FOR ROLE pam_app IN SCHEMA public GRANT SELECT ON TABLES TO pam_backup;
```

```bash
sudo install -m 600 /dev/null /etc/pam/pg_backup_password && sudo nano /etc/pam/pg_backup_password
sudo chmod 700 /usr/local/bin/pam-backup-db.sh
```

Jadwalkan 02:30 setiap hari:

```bash
sudo crontab -e
# 30 2 * * * /usr/local/bin/pam-backup-db.sh >> /var/log/pam/backup.log 2>&1
```

Uji manual sekali dan cek isi dump:

```bash
sudo /usr/local/bin/pam-backup-db.sh
ls -lh /var/backups/pam/
pg_restore --list /var/backups/pam/pam_mandiri_annur-*.dump | head
```

**Retensi:** 30 hari harian di server. Simpan juga salinan mingguan di luar server. Dump berisi data pelanggan → perlakukan sebagai rahasia, jangan dibagikan lewat chat/WhatsApp.

### 10.1 Peran, enkripsi, akses, dan bukti backup

| Aspek | Ketetapan | Status |
| --- | --- | --- |
| Penanggung jawab | Operator/pemilik server (Sachi) menjalankan & memeriksa; agent hanya menyiapkan skrip/dokumen | Manual |
| Jadwal | Harian 02:30 WIB lewat cron di atas | **NOT TESTED** (cron belum pernah jalan) |
| Retensi | 30 hari harian di server + salinan mingguan offsite | **NOT TESTED** |
| Offsite | `rclone`/`s3` masih dikomentari; pilih satu dan aktifkan | **NOT TESTED** |
| Enkripsi | Dump `-Fc` **tidak** terenkripsi. Enkripsi sebelum keluar server: `age -r <pubkey> -o "$FILE.age" "$FILE"` atau `gpg --encrypt`, lalu hapus file polos | **NOT TESTED** |
| Akses | File `chmod 640 pam:pam`, direktori `/var/backups/pam` `chmod 700 pam:pam`; kunci enkripsi disimpan terpisah dari dump | Manual |
| Verifikasi | `pg_restore --list` **dan** latihan restore ke DB staging (bagian 11) minimal bulanan | **NOT TESTED** |
| Tanggung jawab bukti | Setiap backup dicatat: tanggal, ukuran, hasil `pg_restore --list`, hasil restore test | Manual |

Backup **tidak** dianggap berhasil hanya karena perintahnya ada di dokumen. Keberhasilan
dibuktikan oleh dump yang bisa di-`pg_restore --list` tanpa error **dan** restore ke
database kosong yang lolos pemeriksaan bagian 11.1. Sampai itu dilakukan di server,
status backup/restore tetap **NOT TESTED**.

---

## 11. Restore & uji restore ke staging

**Jangan pernah** restore langsung ke production tanpa persetujuan pemilik. Latih dulu ke database staging.

### 11.0 Dua strategi restore yang BERBEDA — jangan dicampur

`pg_dump -Fc` menghasilkan **custom dump yang sudah berisi schema DAN data**
(tabel, index, constraint, sequence, isi baris). Karena itu target restore-nya
harus database **baru yang benar-benar kosong**.

| Strategi | Kapan dipakai | Urutan yang benar | Yang HARUS dihindari |
| --- | --- | --- | --- |
| **A. Full restore** (dump `-Fc`) | Latihan restore, pemulihan bencana, menyalin production ke staging | 1) buat DB kosong → 2) `pg_restore` → 3) query verifikasi + `migrate status` (read-only) → 4) smoke test | **JANGAN** `prisma migrate deploy` dulu sebelum restore; **JANGAN** `--clean` pada target kosong (tidak ada gunanya, hanya menambah risiko salah target) |
| **B. Schema + data migration** (schema dari migration, data dari sumber lain) | Hanya bila dump tidak tersedia, atau memang sengaja memisahkan schema dan data | 1) DB kosong → 2) `migrate deploy` → 3) impor data dengan alat khusus → 4) verifikasi | **JANGAN** menjalankan `pg_restore` custom dump penuh ke DB yang sudah dimigrasi (schema bentrok: `relation already exists`, lalu restore berhenti di tengah dan data jadi separuh) |

Aturan praktis: **satu database target hanya untuk satu strategi.** Kalau tidak yakin
strategi mana yang dipakai, itu tanda harus berhenti dan bertanya ke pemilik.

### 11.1 Full restore ke database staging/restore yang kosong

Prinsip: restore **selalu** ke database kosong yang terpisah, tidak pernah menimpa
database production. Nama tabel Prisma adalah quoted/case-sensitive (`"User"`,
`"Customer"`, `"Invoice"`, `"Payment"`, ...) — query tanpa tanda kutip akan gagal.

```bash
# 1) buat DB kosong khusus staging (JANGAN nama production, JANGAN pakai --clean)
sudo -u postgres createdb -O pam_app pam_mandiri_annur_staging
sudo -u postgres psql -d pam_mandiri_annur_staging -c 'select current_database();'

# 2) restore dump full ke DB kosong itu
#    - tanpa --clean: target memang kosong
#    - JANGAN jalankan `prisma migrate deploy` sebelum langkah ini (dump sudah bawa schema)
pg_restore -h 127.0.0.1 -U pam_app -d pam_mandiri_annur_staging \
  --no-owner --no-privileges --exit-on-error /var/backups/pam/pam_mandiri_annur-TANGGAL.dump
#    `--exit-on-error` penting: tanpa ini pg_restore bisa selesai dengan exit 0
#    padahal sebagian objek gagal dibuat.

# 3) jumlah baris tabel kunci (read-only, nama tabel sesuai migration 20261218012920_init)
psql -h 127.0.0.1 -U pam_app -d pam_mandiri_annur_staging -c '
select
  (select count(*) from "User") as users,
  (select count(*) from "Customer") as customers,
  (select count(*) from "Invoice") as invoices,
  (select count(*) from "Payment") as payments,
  (select count(*) from "PaymentAllocation") as allocations,
  (select count(*) from "MeterReading") as readings,
  (select count(*) from "AuditLog") as audit_logs;'

# 4) integritas relasi (read-only; semua harus 0)
psql -h 127.0.0.1 -U pam_app -d pam_mandiri_annur_staging -c '
select
  (select count(*) from "Invoice" i
     left join "Customer" c on c.id = i."customerId"
     where c.id is null) as invoice_tanpa_pelanggan,
  (select count(*) from "PaymentAllocation" a
     left join "Invoice" i on i.id = a."invoiceId"
     where i.id is null) as alokasi_tanpa_invoice,
  (select count(*) from "PaymentAllocation" a
     left join "Payment" p on p.id = a."paymentId"
     where p.id is null) as alokasi_tanpa_pembayaran,
  (select count(*) from "Session" s
     left join "User" u on u.id = s."userId"
     where u.id is null) as sesi_yatim;'

# 5) total yang bisa dibandingkan dengan laporan sebelum backup (read-only)
psql -h 127.0.0.1 -U pam_app -d pam_mandiri_annur_staging -c '
select status, count(*) as jumlah, coalesce(sum(total), 0) as total
from "Invoice" group by status order by status;'
```

Jumlah baris yang cocok **belum membuktikan backup valid**: bisa saja dump
terpotong di tengah, tabel ada tetapi isi kolom/relasi rusak, atau sequence
tertinggal. Karena itu setelah restore wajib:

1. bandingkan angka tabel/ringkasan di atas dengan catatan sebelum backup (bila ada);
2. jalankan `node node_modules/prisma/build/index.js migrate status` dengan
   `DATABASE_URL` diarahkan ke DB staging — harus "Database schema is up to date"
   (perintah ini **hanya membaca** status; jangan `migrate deploy` setelah full restore,
   karena schema sudah ikut ter-restore);
3. nyalakan instance staging (port terpisah, `TRUST_PROXY` tidak diaktifkan) dan
   lakukan smoke test aplikasi: login admin staging, buka dashboard, daftar
   pelanggan, tagihan, pembayaran, laporan, ekspor CSV, dan halaman WhatsApp
   (jangan kirim pesan);
4. catat tanggal, nama file dump, ukuran, dan hasil ketiga langkah di atas.

Arahkan instance staging (bukan production) ke DB restore untuk smoke test — **jangan** arahkan service production ke sini.

> Server production menolak `DATABASE_URL` berakhiran `_test`. Nama `_staging` boleh
> dipakai untuk staging, tetapi tetap jangan jalankan aplikasi dengan salinan data
> production di mesin yang bisa diakses publik. Hapus DB staging setelah uji selesai
> (`dropdb pam_mandiri_annur_staging`) agar salinan data tidak menggantung.

#### Sebelum data production dipakai di staging (wajib)

Dump production berisi data pribadi pelanggan, hash sandi, dan catatan audit. Sebelum
instance staging dapat diakses orang lain (termasuk tester), lakukan anonimisasi di DB
staging — bukan di production:

- ganti nama/alamat/telepon pelanggan dengan data sintetis (mis. `Pelanggan 001`);
- kosongkan atau ganti hash sandi semua akun selain akun tester staging (buat akun
  tester baru lewat `scripts/set-admin.mjs` di DB staging);
- hapus cookie/token sesi (`TRUNCATE "Session"` di DB staging) supaya sesi production
  tidak ikut hidup;
- hapus tabel/jurnal outbox WhatsApp dan file sesi WhatsApp — **jangan** menyalin
  folder sesi atau kunci enkripsinya ke mesin staging;
- pertimbangkan membuang `AuditLog` lama bila memuat data pribadi yang tidak perlu;
- jalankan `select count(*)` ulang setelah anonimisasi dan catat di laporan restore.

Staging yang masih berisi data production asli diperlakukan sebagai **production**
(akses terbatas, tidak boleh publik).

> **NOT TESTED:** prosedur restore ini belum pernah dijalankan terhadap dump nyata
> (belum ada server staging/backup aktual). Yang sudah diuji otomatis hanya nama
> tabel dan query-nya terhadap skema migration di database uji. Uji dump/restore di
> mesin developer Windows 2026-12-20 juga **NOT TESTED** karena `pg_dump` dan
> `pg_restore` tidak tersedia di sana (paket `embedded-postgres` hanya membawa
> `initdb`, `pg_ctl`, `postgres`).

### 11.2 Restore darurat ke production (hanya bila disetujui)

```bash
sudo systemctl stop pam-annur
sudo -u pam -H bash -lc 'pg_restore -h 127.0.0.1 -U pam_app -d pam_mandiri_annur --clean --if-exists --no-owner --no-privileges /var/backups/pam/FILE.dump'
sudo systemctl start pam-annur
```

Catat waktu, file dump yang dipakai, dan hasil verifikasi.

### 11.3 Jadwal latihan restore

Minimal sebulan sekali: restore dump terbaru ke database kosong `pam_mandiri_annur_restore_test`
(atau `..._staging` bila akan diakses lewat aplikasi), jalankan
`node node_modules/prisma/build/index.js migrate status`, lalu smoke test beberapa
halaman. Catat hasilnya.

Catatan lingkungan lokal: di mesin developer Windows, `pg_dump`/`pg_restore` tidak
tersedia (paket `embedded-postgres` hanya membawa `initdb`, `pg_ctl`, dan `postgres`).
Latihan restore lokal harus dilakukan setelah client tools PostgreSQL dipasang, atau
dilakukan di server staging. Jangan mengganti prosedur dengan `prisma migrate reset`
(itu menghapus data, bukan menguji backup).

---

## 12. Backup sesi WhatsApp (terenkripsi)

Sesi WhatsApp berisi kunci autentikasi perangkat tertaut. Siapa pun yang memegangnya
bisa mengirim pesan atas nama nomor masjid. Karena itu:

- Folder sesi: `/var/lib/pam/whatsapp-session` (bukan di dalam repo/webroot), `chown pam:pam`, `chmod 700`.
- **Jangan** menyalin folder ini ke Git, chat, atau layanan file publik.
- Backup terenkripsi dengan `gpg` (kunci simetris disimpan di password manager):

```bash
sudo tar -C /var/lib/pam -czf - whatsapp-session \
  | gpg --batch --yes --symmetric --cipher-algo AES256 \
        --passphrase-file /etc/pam/wa-backup-passphrase \
        -o /var/backups/pam/whatsapp-session-$(date +%F).tar.gz.gpg
sudo chmod 600 /etc/pam/wa-backup-passphrase
```

Restore:

```bash
sudo systemctl stop pam-annur
sudo gpg --batch --yes --decrypt --passphrase-file /etc/pam/wa-backup-passphrase \
  /var/backups/pam/whatsapp-session-TANGGAL.tar.gz.gpg \
  | sudo tar -C /var/lib/pam -xzf -
sudo chown -R pam:pam /var/lib/pam/whatsapp-session && sudo chmod 700 /var/lib/pam/whatsapp-session
sudo systemctl start pam-annur
```

Aturan operasional:

- Deploy/update **tidak boleh** menghapus `WHATSAPP_SESSION_DIR`. Jangan `rm -rf storage/` atau `git clean -xfd` di server.
- Jangan logout/pairing ulang kecuali nomor memang akan diganti.
- Backup sesi hanya berguna bila `WHATSAPP_SESSION_KEY` sama. Simpan kunci itu di password manager bersama backup.
- Retensi: 14 hari terakhir cukup; hapus yang lebih lama.

---

## 13. Health check

Aplikasi tidak punya endpoint `/health` publik (sengaja: tidak membocorkan status internal).
Gunakan pemeriksaan berikut dari server:

```bash
# 1) proses hidup
systemctl is-active pam-annur

# 2) aplikasi menjawab lewat loopback (harus 200/307, bukan 5xx)
curl -sS -o /dev/null -w '%{http_code}\n' -m 5 http://127.0.0.1:3000/login

# 3) lewat HTTPS publik
curl -sS -o /dev/null -w '%{http_code}\n' -m 10 https://pam.domain-anda/login

# 4) header keamanan
curl -sSI https://pam.domain-anda/login | grep -Ei 'content-security-policy|x-frame-options|x-content-type-options|referrer-policy'

# 5) database
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && set -a && . ./.env && set +a && npx prisma migrate status'
```

Contoh unit monitoring sederhana (systemd timer / cron tiap 5 menit) yang mencatat ke journal:

```bash
*/5 * * * * curl -fsS -m 10 -o /dev/null https://pam.domain-anda/login || logger -t pam-health "LOGIN PAGE GAGAL"
```

Pemeriksaan manual setelah deploy: login admin, buka Dashboard, Pelanggan, Tagihan, Pembayaran, Laporan, Pengaturan, lalu cek log `journalctl -u pam-annur -n 100`.

---

## 14. Rollback

Rollback ada dua lapis; **keduanya** harus disiapkan sebelum deploy.

### 14.1 Rollback kode (tanpa menyentuh data)

```bash
cd /opt/pam-mandiri-annur
sudo -u pam git fetch --tags
sudo -u pam git log --oneline -5           # catat commit yang sekarang
sudo -u pam git checkout <commit-lama>     # atau tag rilis sebelumnya
sudo -u pam -H bash -lc 'cd /opt/pam-mandiri-annur && npm ci --no-audit --no-fund && npx prisma generate && npm run build && node scripts/verify-build.mjs'
sudo systemctl restart pam-annur
```

Simpan catatan commit sebelum deploy (mis. `git rev-parse HEAD > /var/backups/pam/last-good-rev`).

### 14.2 Rollback database

Migration yang sudah diterapkan **tidak** dibalik otomatis oleh `prisma migrate deploy`.
Bila rilis baru membawa migration yang merusak:

1. Hentikan aplikasi: `sudo systemctl stop pam-annur`.
2. Restore dump yang diambil sebelum migrasi:
   `pg_restore --clean --if-exists ... /var/backups/pam/sebelum-migrasi-*.dump`
3. Checkout kode versi lama, build, lalu `systemctl start pam-annur`.
4. Verifikasi login, data terbaru (transaksi setelah dump akan hilang — catat dan laporkan ke pemilik).

Karena itu: **selalu** ambil dump bertanggal sebelum `prisma migrate deploy`, dan
tambahkan komentar di `prisma/migrations/<nama>/migration.sql` tentang cara pembalikannya
bila memungkinkan.

### 14.3 Kriteria kapan rollback

- Halaman login/dashboard error 5xx lebih dari 2 menit.
- Data tagihan/pembayaran tidak konsisten (saldo negatif, pembayaran hilang).
- Migration gagal di tengah jalan.
- Ada indikasi kebocoran data/akses tidak sah.

---

## 15. Checklist pasca-rilis

Setelah service jalan dan HTTPS aktif:

- [ ] `systemctl is-active pam-annur` → `active`
- [ ] `curl -sSI https://domain/login` menampilkan CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`
- [ ] `/setup` → 404
- [ ] `/reset-password` menampilkan pesan "dinonaktifkan", tanpa form password
- [ ] `/api/test-harness` → 404
- [ ] Login `admin@annur.local` berhasil dengan sandi baru (bukan sandi lama/demo)
- [ ] Sandi `admin@annur.local` sudah diganti lewat `--reset-password`
- [ ] Pengguna lain dibuat sesuai peran; tidak ada akun uji/demo tersisa (`Users` hanya yang berwenang)
- [ ] Pengaturan organisasi terisi (nama, alamat, telepon, jatuh tempo, wilayah, kategori)
- [ ] Backup harian berjalan (cek file di `/var/backups/pam`)
- [ ] Retensi backup aktif (file > 30 hari terhapus)
- [ ] Restore ke staging berhasil minimal sekali
- [ ] Backup sesi WhatsApp terenkripsi dibuat (bila fitur dipakai)
- [ ] Port 3000 & 5432 tertutup dari internet
- [ ] `TRUST_PROXY=1` diset bila di belakang Nginx (dan Nginx menimpa `X-Forwarded-For`)
- [ ] Tidak ada `PAM_TEST_HARNESS=1`, `PAM_ALLOW_PUBLIC_SETUP`, atau `PASSWORD_RESET_ENABLED=1` di `.env`
- [ ] `journalctl -u pam-annur` bersih dari error saat login & navigasi utama
- [ ] Cek database tidak berisi data uji (`select count(*) from "Customer"` = 0 untuk rilis bersih)

---

## 16. Catatan jujur: status fitur & batasan

- **Pengiriman WhatsApp nyata:** sudah diuji pemilik di perangkat sendiri saat sesi tertaut. Pengujian otomatis Rinka tidak mengirim pesan nyata dan tidak menyentuh sesi.
- **Reset password mandiri:** dimatikan total sampai ada kanal email aman. Pemulihan sandi dilakukan operator lewat `scripts/set-admin.mjs --reset-password`.
- **Tampilan perangkat fisik** (notch, keyboard virtual, zoom iOS) belum diverifikasi; optimasi mobile diuji lewat emulasi viewport.
- **Tarif progresif:** semantik blok inklusif (blok `21+` baru terisi pada pemakaian 22 m³). Formula tidak diubah dan menunggu konfirmasi pemilik — lihat `docs/tarif/README-tarif-progresif.md` (`OWNER CONFIRMATION REQUIRED`).
- **Dependensi:** `npm audit` melaporkan 4 kerentanan high yang semuanya berasal dari CLI `prisma` (devDependency). Tidak ada di runtime. Perbaikan butuh upgrade mayor ke Prisma 7 — belum dilakukan agar tidak ada perubahan besar sebelum rilis.
- **Data contoh:** `scripts/demo-seed.mjs`, `scripts/seed-billing-demo.mjs`, `scripts/sim/run-sim.mjs` **menolak** berjalan pada database non-`_test` secara default. Jangan dijalankan di production.
