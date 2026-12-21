# Laporan Simulasi Operasional Menyeluruh — PAM Mandiri Annur

- Tanggal: 20 Desember 2026
- Lingkungan: database uji terisolasi `pam_mandiri_annur_test` (PostgreSQL `localhost:55432`), aplikasi di `http://localhost:3100`
- Database produksi `pam_mandiri_annur` **tidak disentuh sama sekali**
- Data bukti mentah: `docs/simulasi/hasil-2026-12-20.json`
- Skrip simulasi: `scripts/sim/run-sim.mjs`

## A. Ringkasan Eksekutif

| Ukuran | Hasil |
|---|---|
| Tahap skenario | 17 (16 PASS, 0 FAIL, 0 BLOCKED, 1 NOT TESTED) |
| Pemeriksaan rinci | **238 pemeriksaan, 0 gagal** |
| Bug ditemukan | 1 bug logika nyata (koreksi pembacaan meter) — sudah diperbaiki & diuji ulang |
| Integrasi WhatsApp | NOT TESTED — sesi sengaja di-logout pemilik; di-skip sesuai instruksi |

Kesimpulan singkat: seluruh alur operasional inti (pelanggan → meter → tagihan → pembayaran → tunggakan → pengaduan → pekerjaan teknis → inventaris → kas → laporan → audit → hak akses) berjalan benar dan konsisten secara angka. Siap dipakai operasional dengan catatan pada bagian I.

## B. Lingkungan & Isolasi

1. Database uji terpisah `pam_mandiri_annur_test` dibuat di instance Postgres yang sama (port 55432), migrasi lengkap diterapkan (`20261218012920_init`, `20261219071012_whatsapp_auto_billing`, `20261220120000_login_rate_limit`).
2. Aplikasi uji dijalankan di port **3100** dengan `DATABASE_URL` khusus `_test`, `PAM_TEST_HARNESS=1`, `WHATSAPP_SESSION_DIR=storage/whatsapp-session-test`.
3. Route bantu uji tidak lagi berada di `src/app`: sumbernya `tools/sim/harness-route.ts` dan hanya dipasang sementara oleh `scripts/sim/harness.mjs install` (menulis ke `src/app/api/test-harness/route.ts` + penanda `tools/sim/.harness-installed`). Aktif hanya bila **dua** syarat terpenuhi: env `PAM_TEST_HARNESS=1` **dan** nama database di `DATABASE_URL` berakhiran `_test`. Selain itu selalu 404. Route ini memanggil server action asli (validasi + RBAC asli), dengan cookie sesi asli. Setelah simulasi selesai route di-`uninstall` dan `node scripts/verify-build.mjs` memastikan tidak ada di build produksi.
4. Aplikasi produksi (port 3000) tetap memakai `pam_mandiri_annur`; route harness akan 404 di sana.
5. Tidak ada data produksi yang diubah, tidak ada pesan WhatsApp dikirim, tidak ada pembayaran/transfer nyata.

## C. Rencana Uji (Test Plan)

| Tahap | Cakupan | Pemeriksaan |
|---|---|---|
| T1 | Bootstrap Super Admin, pengaturan organisasi (nama, alamat, jatuh tempo) | 2 |
| T2 | Master data: wilayah, kategori pelanggan, metode bayar, akun kas, kategori pengeluaran, pekerja | 11 |
| T3 | Akun per peran (ADMIN, SUPERVISOR, METER_READER, CASHIER, TECHNICIAN), login, tolak password salah/email ganda/password lemah, RBAC negatif, halaman read-only | 21 |
| T4 | Tarif flat & progresif, validasi blok tarif, batas angka INT4 | 9 |
| T5 | Daftar 5 pelanggan + meter, validasi data, nomor meter ganda, edit pelanggan | 14 |
| T6 | Periode tagihan: buat, duplikat ditolak | 3 |
| T7 | Pencatatan meter normal, meter mundur ditolak, koreksi periode sama, pemakaian nol ditandai, larangan approve oleh pencatat | 15 |
| T8 | Persetujuan pembacaan, terbit tagihan 2 periode, perhitungan flat & progresif, terbit ulang tidak duplikasi | 19 |
| T9 | Pembayaran lunas, sebagian, lebih bayar, idempotensi, void (hak akses + pemulihan status tagihan) | 17 |
| T10 | Penandaan tunggakan lewat jatuh tempo, pelanggan tunggakan 2 periode | 3 |
| T11 | Pengaduan: buat, assign, ubah status, riwayat; akun portal pelanggan; pengaduan dari portal | 14 |
| T12 | Pekerjaan teknis: buat, material, stok masuk/keluar/opname, tolak stok minus, selesai | 14 |
| T13 | Kas: catat pengeluaran, tolak nominal negatif, tolak peran teknisi | 4 |
| T14 | 17 halaman utama 200, 4 ekspor CSV, tolak jenis ekspor asing, 403 untuk teknisi, 22 jenis audit log, notifikasi | 46 |
| T14-WA | Kirim WhatsApp nyata | NOT TESTED (lihat I) |
| T16 | Tolak pembacaan, pencatatan ulang, tutup/buka periode, aturan buka ulang, batal tagihan, nonaktifkan akun/pekerja, halaman portal | 32 |
| T15 | Rekonsiliasi piutang per invoice, dipisah menurut status & POSTED/VOID, plus kas vs inventaris | 14 |

## D. Dataset & Akun Uji

Semua data berlabel **TEST** (nama, alamat, catatan, nomor meter `TST-MTR-000x`, barang `TST-BRG-001`, wilayah `TST-A1/TST-B1`, kategori `TST-R1/TST-N1`). Nomor telepon memakai awalan fiktif `08000000xx` — tidak ada nomor nyata.

Pelanggan uji:

| Kode | Peran dalam skenario | Tarif |
|---|---|---|
| A | Lunas (bayar penuh), punya tagihan yang diuji void | Flat |
| B | Tunggakan 2 periode (tidak membayar) | Flat |
| C | Pembayaran sebagian (status PARTIAL) | Progresif |
| D | Meter bermasalah: angka mundur 100→95 ditolak, pemakaian nol, biaya tetap tetap tertagih | Flat |
| E | Pengaduan + pekerjaan teknis + material + pembayaran lebih | Flat |
| (portal) | Akun CUSTOMER tertaut ke pelanggan E untuk uji portal | — |

Akun uji: `sim.superadmin@`, `sim.admin@`, `sim.supervisor@`, `sim.reader@`, `sim.cashier@`, `sim.technician@`, `sim.pelanggan@` (domain `annur.test`), plus satu akun sementara untuk uji nonaktif. Sandi dibuat **acak per run** oleh `scripts/sim/run-sim.mjs` (`randomBytes(9)` → `Sim<hex>A1`, bisa ditimpa lewat env `SIM_PASSWORD`), tidak pernah dicetak ke log, dan hanya berlaku di database `_test`.

## E. Hasil & Bukti Utama

- Perhitungan flat: 13 m³ × Rp3.000 + admin Rp5.000 + pemeliharaan Rp2.000 = **Rp46.000** (tagihan tersimpan Rp46.000).
- Perhitungan progresif (blok inklusif 0–10 / 11–20 / 21+): 25 m³ → 11×2.500 + 10×3.500 + 4×5.000 = Rp82.500 + admin Rp5.000 = **Rp87.500**.
- Pemakaian nol (D, 100→100) tetap ditagih biaya tetap **Rp7.000** dan ditandai `ZERO_USAGE`.
- Angka meter mundur (100→95) **ditolak** dengan pesan yang menjelaskan kemungkinan meter rusak.
- Terbit ulang tagihan periode yang sama tidak menduplikasi (tetap 5 tagihan).
- Idempotensi pembayaran: kunci sama ditolak, hanya 1 pembayaran tercatat.
- Kelebihan bayar: alokasi dibatasi sebesar total tagihan (Rp34.000), tidak melebihi.
- Void pembayaran: hanya Super Admin; alokasi dilepas dan tagihan kembali `UNPAID`.
- Penutupan periode memblokir pencatatan & penerbitan tagihan; pembukaan ulang ditolak bila sudah ada tagihan terbit (aturan bisnis, lihat I).
- Semua 17 halaman utama 200; 4 ekspor CSV berisi data benar; ekspor oleh teknisi 403.
- Audit log mencatat **35 jenis aksi** berbeda, termasuk `reading.approve`, `reading.reject`, `payment.create`, `invoice.cancel`, `period.close`, `period.reopen`, `employee.toggle`, `user.update`.

## F. Bug yang Ditemukan & Perbaikan

### BUG-01 (tinggi) — Koreksi pembacaan pada periode yang sama menghitung pemakaian dari angka koreksi sebelumnya

- Gejala: pembacaan awal 12 m³ disimpan, lalu dikoreksi jadi 13 m³ → sistem menghitung **pemakaian 1 m³** (bukan 13 m³), sehingga tagihan pelanggan A menjadi Rp10.000 alih-alih Rp46.000.
- Penyebab: `lastReading()` di `src/app/actions/readings.ts` mengambil pembacaan terakhir tanpa mengecualikan baris yang sedang dikoreksi.
- Perbaikan: `lastReading()` kini menerima `excludeId` (membuang baris yang sedang dikoreksi) dan `before` (hanya pembacaan dari periode sebelumnya sebagai pembanding), dengan urutan periode terbaru lalu waktu catat. Pemanggil di `recordReadingAction` mengirim keduanya.
- Retest: setelah build ulang dan reset DB uji, koreksi 12→13 menghasilkan pemakaian 13 m³, tagihan A = Rp46.000; pencatatan periode Jan 2027 juga benar memakai pembacaan Des (30−22=8). Seluruh 238 pemeriksaan tetap lulus.
- Tidak ada perubahan aturan bisnis lain; perubahan hanya pada penentuan angka meter awal.

### Bukan bug (hasil pemeriksaan)
- ADMIN bisa membuka `/pengaturan` hanya-baca (punya `settings.read`); form pengguna & form tulis lain tersembunyi, dan semua aksi tulis ditolak backend. Sesuai desain.
- Buka ulang periode yang sudah punya tagihan ditolak — aturan bisnis yang disengaja.

## G. Rekonsiliasi

Rumus yang dipakai (blok `money.rumus` pada JSON):

- **Piutang aktif** = Σ total invoice berstatus `UNPAID/PARTIAL/PAID/OVERDUE` − alokasi dari pembayaran `POSTED` saja.
- `CANCELLED`, `DRAFT`, `PENDING_APPROVAL` **tidak pernah** masuk piutang.
- Pembayaran `VOID` bukan penerimaan: nominalnya tidak dihitung dan alokasinya tidak mengurangi piutang.
- **Unallocated** = pembayaran `POSTED` − alokasi `POSTED`.

| Pos | Nilai |
|---|---|
| Invoice aktif (UNPAID/PARTIAL/PAID/OVERDUE) | Rp394.000 |
| Invoice CANCELLED (dikecualikan dari piutang) | Rp31.000 |
| Pembayaran POSTED | Rp135.000 |
| Alokasi dari pembayaran POSTED | Rp135.000 |
| Pembayaran POSTED belum teralokasi | Rp0 |
| Pembayaran VOID (tidak dihitung) | Rp34.000 |
| **Piutang aktif** (394.000 − 135.000) | **Rp259.000** |
| Penerimaan kas: Kas Uji Rp105.000 + Bank Uji Rp30.000 | Rp135.000 |
| Pengeluaran (Pemeliharaan Uji) | Rp50.000 |
| Arus kas bersih | Rp85.000 |
| Stok barang: masuk 20 − material pekerjaan 3 → opname 17 | 17 |

Sebaran status invoice: `PAID` 2 invoice (Rp80.000), `OVERDUE` 8 invoice (Rp314.000), `CANCELLED` 1 invoice (Rp31.000).

Saldo per invoice (harus sama dengan penjumlahan piutang aktif):

| Invoice | Status | Sisa |
|---|---|---|
| INV/202611/00002 | OVERDUE | Rp61.000 |
| INV/202611/00003 | OVERDUE | Rp57.500 |
| INV/202611/00004 | OVERDUE | Rp7.000 |
| INV/202612/00001 | OVERDUE | Rp34.000 |
| INV/202612/00002 | OVERDUE | Rp43.000 |
| INV/202612/00003 | OVERDUE | Rp46.500 |
| INV/202612/00004 | OVERDUE | Rp7.000 |
| INV/202612/00005 | OVERDUE | Rp3.000 |

Pemeriksaan independen yang lulus pada tahap T15 (14 pemeriksaan):

1. Tidak ada invoice CANCELLED yang masuk piutang aktif.
2. Tidak ada alokasi POSTED ke invoice CANCELLED.
3. Tidak ada invoice aktif dengan saldo negatif.
4. Invoice PAID bersisa nol.
5. Invoice UNPAID masih bersisa penuh.
6. Invoice PARTIAL bersisa di antara 0 dan total.
7. Alokasi VOID tidak mengurangi piutang aktif (postedOnly=259000, ledger=259000).
8. Piutang agregat = total invoice − cancelled − alokasi POSTED (independen=259000, perInvoice=259000).
9. Total pembayaran POSTED = alokasi POSTED + belum teralokasi (135000 = 135000 + 0).
10. Pembayaran VOID tidak menyisakan alokasi aktif.
11. Tidak ada pembayaran yang alokasinya melebihi nominal.
12. Total penerimaan kas = total pembayaran POSTED (135000).
13. Stok akhir = IN 20 − material 3 → 17.
14. Regresi: invoice CANCELLED Rp31.000 ada dan tidak masuk piutang.

Catatan: invoice CANCELLED tidak menambah piutang dan dikecualikan dari penandaan jatuh tempo — perilaku ini disengaja dan sekarang diuji secara eksplisit.

## H. Matriks Hak Akses (hasil uji)

| Uji | Hasil |
|---|---|
| Kasir membuat tarif | ditolak |
| Pencatat meter menerbitkan tagihan | ditolak |
| Teknisi mencatat pembayaran | ditolak |
| Supervisor mengelola pengguna | ditolak |
| ADMIN mengelola pengguna | ditolak (hanya Super Admin) |
| Pencatat meter mengubah inventaris | ditolak |
| Kasir menugaskan pengaduan | ditolak |
| Pencatat meter menyetujui pembacaan | ditolak |
| Kasir membatalkan (void) pembayaran | ditolak |
| Teknisi mencatat pengeluaran kas | ditolak |
| Teknisi mengekspor laporan | 403 |
| Pelanggan masuk dashboard staf | dialihkan ke /portal |
| Pelanggan membuat data pelanggan | ditolak |
| Kasir melihat status WhatsApp | 200 tanpa QR (QR hanya pemegang `whatsapp.manage`) |
| Akun nonaktif login | ditolak |

## I. Blocker, Keterbatasan & Risiko

1. **NOT TESTED — pengiriman WhatsApp nyata.** Sesi WhatsApp sengaja di-logout pemilik dan sesuai instruksi tidak dipasangkan ulang. Status saat simulasi: `DISCONNECTED`, tanpa sesi. Yang terverifikasi hanya: halaman/route status jalan, RBAC QR benar, dan tidak ada QR yang bocor ke peran non-manage. Pengiriman nyata tetap harus diuji pemilik setelah login ulang.
2. **Buka ulang periode tertutup yang sudah punya tagihan** ditolak, termasuk bila tagihannya sudah dibatalkan (CANCELLED). Itu aturan yang ada sekarang; kalau operasional butuh koreksi setelah terbit, alurnya harus lewat pembatalan tagihan + periode baru, atau aturan ini diubah — belum diubah karena bukan bug.
3. **Akun portal pelanggan** pada simulasi dibuat langsung di database karena pendaftaran akun portal belum ada di UI. Alur login portal dan fitur portal tetap teruji.
4. **Tarif progresif memakai blok inklusif** (0–10 berarti 11 m³). Operator perlu tahu saat mengisi blok agar tidak kaget selisih 1 m³. Perilaku benar dan konsisten, hanya perlu diingat.
5. **Harness pengujian sudah dikeluarkan dari build produksi.** Sumbernya `tools/sim/harness-route.ts`, dipasang sementara lewat `node scripts/sim/harness.mjs install` (khusus lingkungan dev + DB `_test`), wajib di-`uninstall` setelah selesai. Bukti: `harness.mjs status` → bersih, `src/app/api/test-harness/route.ts` tidak ada, `node scripts/verify-build.mjs` → `OK: route test harness tidak ada di build produksi.`, server produksi lokal `/api/test-harness` → **HTTP 404**.
6. **Rate limit login persisten** di tabel `login_attempts` (migration `20261220120000_login_rate_limit`). Terbukti di dev: blokir aktif pada percobaan ke-6, scope IP 30 percobaan / 15 menit. Uji HTTP di server produksi lokal di-skip karena route harness tidak ada di build produksi — lihat laporan keamanan.

## J. Kesiapan Operasional

- Alur air dari pendaftaran pelanggan sampai laporan keuangan: **siap** (16/17 tahap PASS, 227 pemeriksaan lulus, 0 gagal).
- Keamanan peran: **siap** — semua pembatasan teruji di backend, bukan hanya UI.
- Konsistensi keuangan & stok: **siap** — rekonsiliasi cocok sampai Rp0 selisih.
- WhatsApp: **belum terverifikasi untuk pengiriman** karena sesi logout; fitur lain di sekitarnya sehat.
- Sisa risiko: butir I.2 dan I.4 — catatan operasional, bukan penghalang. Butir I.5/I.6 sudah dibereskan.
- Verdict: **READY FOR STAGING**. Rincian syarat menuju production ada di `docs/simulasi/laporan-akhir-2026-12-20.md`.

## K. Cara Mengulang / Reset

```powershell
# 1. Pastikan Postgres jalan (port 55432), kosongkan database uji (37 tabel di-TRUNCATE)
$env:DATABASE_URL='postgresql://postgres:postgres@localhost:55432/pam_mandiri_annur_test?schema=public'
node node_modules\prisma\build\index.js migrate deploy

# 2. Pasang harness sementara, lalu jalankan aplikasi uji di 3100
node scripts\sim\harness.mjs install
node scripts\sim\harness.mjs status
$env:PAM_TEST_HARNESS='1'; $env:APP_URL='http://localhost:3100'
$env:WHATSAPP_SESSION_DIR='storage/whatsapp-session-test'
node node_modules\next\dist\bin\next start -p 3100

# 3. Jalankan simulasi
node --env-file=.env.test scripts\sim\run-sim.mjs

# 4. Cabut harness dan pastikan build produksi bersih
node scripts\sim\harness.mjs uninstall
node scripts\sim\harness.mjs status
node scripts\verify-build.mjs
```

Semua perintah di atas hanya sah untuk database `_test`; jangan pernah menunjuk `DATABASE_URL` produksi. `run-sim.mjs` membuat sandi akun uji acak per run (`randomBytes(9)`), jadi tidak ada sandi tetap yang tersimpan di skrip.

## L. Berkas Terkait

- `scripts/sim/run-sim.mjs` — driver simulasi (17 tahap, 238 pemeriksaan)
- `scripts/sim/harness.mjs` — pemasang/pencabut route harness (`install|uninstall|status`)
- `tools/sim/harness-route.ts` — sumber route harness, di luar `src/` sehingga tidak ikut build
- `scripts/verify-build.mjs` — penjaga agar route harness tidak ada di build produksi
- `docs/simulasi/hasil-2026-12-20.json` — bukti mentah per pemeriksaan
- `docs/simulasi/laporan-simulasi-2026-12-20.md` — laporan ini
- `docs/simulasi/laporan-akhir-2026-12-20.md` — laporan akhir pre-deployment (A–K)
- `src/app/actions/readings.ts` — perbaikan BUG-01
- `.env.test` — konfigurasi lingkungan uji (berisi rahasia acak khusus uji, tidak di-commit; `.env*` diabaikan git)
