# Laporan Optimasi Tampilan Mobile — PAM Mandiri Annur

Tanggal: 2026-12-20
Lingkup: UI/UX responsif untuk layar kecil (320 px ke atas) tanpa mengubah aturan bisnis.
Metode uji: emulasi viewport lewat Chrome DevTools Protocol (`Emulation.setDeviceMetricsOverride`) pada browser lokal — **bukan perangkat fisik**.

---

## A. Ringkasan Perubahan

Prinsip yang dipakai: satu set komponen, dua mode. Breakpoint `md` (768 px) tetap jadi batas; di bawah itu layout masuk mode mobile, di atasnya tampilan desktop lama dipertahankan.

### A.1 Fondasi komponen
| Area | Sebelum | Sesudah |
|---|---|---|
| Tabel | Scroll horizontal, kolom terpotong, header hilang saat digeser | Di bawah 768 px tiap baris jadi kartu bertumpuk; label kolom diambil dari `thead th` ke `data-label` per sel. Fallback scroll horizontal kalau JS mati |
| Input/select | `text-sm` (14 px) memicu zoom otomatis di iOS; tinggi ~34 px | 16 px + `min-height` 44 px di mobile, kembali kecil di `sm:` |
| Tombol | Tinggi 32–36 px, ikon rapat | Target sentuh ~44×44 (`.tap`, `btn`, `btnIcon`, `size-10`) |
| Kartu & statistik | Padding seragam, angka 22 px memaksa wrap | `p-4 sm:p-5`, angka `text-xl sm:text-[22px]` |
| Page header | Aksi tombol melebar keluar layar | Aksi full-width di mobile, tiap tombol `flex-1` + teks tengah |

Berkas: `src/components/table-cards.tsx` (baru), `src/components/ui.tsx`, `src/app/globals.css`.

### A.2 Kerangka aplikasi
- `src/components/shell.tsx`: drawer navigasi jadi `role="dialog"`, pakai `safe-top`/`safe-bottom`, tombol tutup `size-10`, ditambah blok identitas + tombol **Keluar** di dalam drawer, **Escape** menutup drawer, header `min-h-16` + `safe-top`, judul halaman muncul di header saat `md:hidden`, tombol menu/notifikasi `size-10 sm:size-9`, `<main>` `px-3 py-4 sm:px-4 sm:py-6`, footer `safe-bottom`.
- `src/app/layout.tsx`: `viewportFit: "cover"` supaya `env(safe-area-inset-*)` aktif di perangkat berponi.
- `src/app/portal/layout.tsx` + `portal-nav.tsx`: safe area penuh, tab pelanggan `min-h-11`.
- Utility baru di CSS: `.tap`, `.table-cards`, `scrollbar-none`, `safe-top`, `safe-bottom`, `safe-x`.

### A.3 Halaman yang disentuh
- **Dashboard**: grid `gap-3 min-[420px]:grid-cols-2 … 2xl:grid-cols-6` (tidak lagi memaksa 2 kolom sempit di 320 px), tautan aksi pakai `.tap`.
- **Pencatatan meter**: form periode `w-full flex-wrap … sm:w-auto`, select & submit `min-h-11`, tanggal tidak lagi terpotong; form review input `min-h-10` + `aria-label`, tombol Setujui/Tolak `min-h-10 flex-1` di mobile.
- **Tagihan & detail tagihan**: filter dan aksi jadi kartu penuh; tautan "Daftar tagihan", nama pelanggan, dan "Catat pembayaran untuk tagihan ini" dibungkus `.tap` (sebelumnya tinggi 16–20 px).
- **Pelanggan & detail**: tautan "Kembali ke daftar" `.tap`; tabel riwayat jadi kartu.
- **Tarif**: form grid `grid-cols-1 … min-[420px]:grid-cols-2`, baris tarif `sm:grid-cols-[1fr_1fr_1fr_auto]`.
- **Riwayat WhatsApp**: form filter `lg:grid-cols-7`, tombol Cari full-width di mobile.
- **Kas, Laporan, Pembayaran, Audit Log, Pengaturan, Integrasi WhatsApp, Template WhatsApp**: tombol/segmented kecil dinaikkan ke `min-h-10`, tabel jadi kartu, teks panjang `overflow-wrap:anywhere`.

Tidak ada perubahan pada: aturan bisnis, rumus tarif, status tagihan/pembayaran, RBAC, API, skema DB, dan integrasi WhatsApp.

---

## B. Hasil Pengujian per Viewport

Skenario: **20 halaman × 8 viewport = 160 kombinasi**, dijalankan ulang setelah perbaikan terakhir.
Metrik: `scrollWidth` dokumen vs lebar viewport (overflow), jumlah kontrol interaktif < 40 px, dan status tiap tabel (bertumpuk atau scroll).
Data mentah: `docs/simulasi/mobile/hasil-viewport.json`.

### B.1 Ringkasan per viewport
| Viewport | Overflow horizontal | Kontrol < 40 px | Tabel jadi kartu | Status |
|---|---|---|---|---|
| 320×640 | 0 | 0 | 10 halaman | PASS |
| 360×800 | 0 | 0 | 10 halaman | PASS |
| 375×812 | 0 | 0 | 10 halaman | PASS |
| 390×844 | 0 | 0 | 10 halaman | PASS |
| 412×915 | 0 | 0 | 10 halaman | PASS |
| 768×1024 | 0 | 19 halaman (desktop) | 10 halaman | PASS (lihat C.2) |
| 1280×800 | 0 | 19 halaman (desktop) | 10 halaman | PASS (lihat C.2) |
| 1440×900 | 0 | 19 halaman (desktop) | 10 halaman | PASS (lihat C.2) |

**Total: 100/100 kombinasi mobile (<768 px) tanpa overflow dan tanpa kontrol di bawah 40 px.**

### B.2 Tabel per halaman
P = PASS (tanpa overflow; di mobile tidak ada kontrol < 40 px).

| Halaman | 320 | 360 | 375 | 390 | 412 | 768 | 1280 | 1440 |
|---|---|---|---|---|---|---|---|---|
| `/dashboard` | P | P | P | P | P | P | P | P |
| `/pelanggan` | P | P | P | P | P | P | P | P |
| `/pelanggan/[id]` | P | P | P | P | P | P | P | P |
| `/pencatatan-meter` | P | P | P | P | P | P | P | P |
| `/tagihan` | P | P | P | P | P | P | P | P |
| `/tagihan/[id]` | P | P | P | P | P | P | P | P |
| `/pembayaran` | P | P | P | P | P | P | P | P |
| `/pengaduan` | P | P | P | P | P | P | P | P |
| `/pekerjaan-teknis` | P | P | P | P | P | P | P | P |
| `/inventaris` | P | P | P | P | P | P | P | P |
| `/pekerja` | P | P | P | P | P | P | P | P |
| `/kas` | P | P | P | P | P | P | P | P |
| `/laporan` | P | P | P | P | P | P | P | P |
| `/tarif` | P | P | P | P | P | P | P | P |
| `/audit-log` | P | P | P | P | P | P | P | P |
| `/notifikasi` | P | P | P | P | P | P | P | P |
| `/pengaturan` | P | P | P | P | P | P | P | P |
| `/pengaturan/whatsapp` | P | P | P | P | P | P | P | P |
| `/pengaturan/whatsapp/template` | P | P | P | P | P | P | P | P |
| `/whatsapp/riwayat` | P | P | P | P | P | P | P | P |

### B.3 Bukti tabel berubah jadi kartu (320 px)
| Halaman | Lebar tabel | Mode | Label terisi / sel |
|---|---|---|---|
| `/pelanggan` | 262 px | kartu | 42/42 |
| `/pencatatan-meter` | 262 px | kartu | 48/48 |
| `/tagihan` | 262 px | kartu | 96/96 |
| `/tagihan/[id]` | 262 px | kartu | 8/8 |
| `/laporan` | 262 px | kartu | 48/48 |
| `/audit-log` | 262 px | kartu | 170/170 |
| `/whatsapp/riwayat` | 262 px | kartu | 21/21 |
| `/tarif` | 262 px | kartu | 4/4 |

Tidak ada satu pun sel yang kehilangan label (`data-label` kosong) pada tabel yang dirender.

### B.4 Verifikasi fungsional (viewport 320×640)
| Skenario | Hasil |
|---|---|
| Drawer navigasi dibuka lewat tombol menu | Terbuka, lebar **310 px**, tinggi penuh 640 px, `scrollWidth == clientWidth` (tidak ada overflow), memuat 18 tautan + tombol **Keluar** |
| Tombol Escape saat drawer terbuka | Drawer tertutup (`role="dialog"` hilang dari DOM) |
| Filter riwayat WhatsApp (form GET) dikirim dengan `?status=FAILED` | Halaman merender ulang dengan combobox bernilai **Gagal**, data terfilter |
| Kontrol < 40 px di `/tagihan/[id]` setelah perbaikan `.tap` | **0** (sebelumnya 3: tinggi 20/18/16 px) |
| Console error di `/whatsapp/riwayat` dan `/tagihan/[id]` | Kosong |
| `next build` / `tsc --noEmit` / `eslint` | Bersih, 0 error |

---

## C. Regresi

### C.1 Yang diperiksa
- **Desktop 1280 & 1440**: tidak ada overflow di semua 20 halaman; layout grid, tabel, dan sidebar tetap seperti sebelumnya. Perubahan desktop hanya padding `sm:` dan `lg:` yang setara.
- **Typecheck, lint, build**: `npx tsc --noEmit` 0 error, `npm run lint` 0 error, `npm run build` sukses, server produksi dijalankan ulang (`npm run start`, port 3000, `/login` 200).
- **Logika bisnis**: tidak ada berkas `actions/`, `lib/`, atau Prisma yang disentuh pada pekerjaan mobile. Simulasi operasional terpisah sebelumnya tetap lulus **227 pemeriksaan, 0 gagal**.
- **Aksesibilitas dasar**: sel tabel memakai label kolom, drawer `role="dialog"`, input review meter punya `aria-label`, tombol ikon tetap punya teks sr-only.

### C.2 Catatan yang bukan regresi
Kontrol di bawah 40 px masih terdeteksi di viewport **desktop** (mis. `/pengaturan` 18, `/tagihan` 35, `/pengaturan/whatsapp` 11). Ini disengaja: target sentuh 44 px hanya berlaku pada mode mobile, dan tampilan desktop tidak diubah agar layout rapat tetap sama. Di mobile angkanya **0**.

---

## D. Masalah Tersisa

1. **Belum diuji di perangkat fisik.** Semua hasil berasal dari emulasi viewport di Chrome desktop. Perilaku notch/safe-area nyata, keyboard virtual, dan zoom iOS belum diverifikasi di HP sungguhan.
2. **Fallback tanpa JavaScript belum diuji.** Kalau JS mati, tabel kembali ke scroll horizontal (bukan kartu). Secara desain aman, tapi belum diuji langsung.
3. **Mode kartu bergantung pada `MutationObserver`.** Untuk tabel yang dirender ulang setelah filter (mis. `/tagihan`, `/audit-log`), label dihitung ulang lewat observer. Sudah terverifikasi pada render awal dan setelah navigasi filter, tapi halaman dengan render streaming yang sangat lambat belum diuji ekstrem.
4. **Ukuran font 16 px pada input** membuat field sedikit lebih tinggi di mobile. Ini konsekuensi yang disengaja untuk mencegah zoom otomatis iOS.
5. **Tautan teks dalam paragraf** (mis. nama pelanggan di rincian tagihan) tetap terlihat seperti tautan teks, hanya area sentuhnya diperbesar. Bukan masalah, hanya catatan desain.

---

## E. Bukti Screenshot

### E.1 Sebelum (viewport 390×844)
| Berkas | Halaman |
|---|---|
| `docs/simulasi/mobile/before/01-dashboard-390.png` | Dashboard — kartu statistik sempit, teks terpotong |
| `docs/simulasi/mobile/before/02-pelanggan-390.png` | Pelanggan — tabel terpotong, harus digeser |
| `docs/simulasi/mobile/before/03-pencatatan-meter-390.png` | Pencatatan meter — filter berdesakan |

### E.2 Sesudah (320 / 390 / 768 / 1440)
| Halaman | Berkas |
|---|---|
| Dashboard | `after/dashboard-320.png`, `-390.png`, `-768.png`, `-1440.png` |
| Pelanggan | `after/pelanggan-320.png`, `-390.png`, `-768.png`, `-1440.png` |
| Detail pelanggan | `after/pelanggan_cmxu50xic0005xsg4qato1bdz-{320,390,768,1440}.png` |
| Pencatatan meter | `after/pencatatan-meter-{320,390,768,1440}.png` |
| Tagihan | `after/tagihan-{320,390,768,1440}.png` |
| Detail tagihan | `after/tagihan_cmxu50xjd000jxsg4c0bbj9u6-{320,390,768,1440}.png` |
| Integrasi WhatsApp | `after/pengaturan_whatsapp-{320,390,768,1440}.png` |

Total 31 berkas gambar (3 sebelum + 28 sesudah). Screenshot sesudah diambil setelah implementasi utama selesai; perbaikan terakhir (`.tap` pada tiga tautan di detail tagihan/pelanggan/template) diverifikasi lewat pengukuran langsung, bukan screenshot ulang.

### E.3 Cara mereproduksi
```
node scripts\_mobile-audit.mjs "<daftar-halaman-dipisah-koma>" "<halaman-untuk-screenshot>"
```
Skrip menulis `docs/simulasi/mobile/hasil-viewport.json` dan menyimpan screenshot ke `docs/simulasi/mobile/after/`.
