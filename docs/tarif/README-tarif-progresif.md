# Tarif Progresif (Blok Bertingkat)

Dokumen ini menjelaskan cara kerja **tarif progresif** di `src/lib/tariff.ts`.
Rumus dan nilai tarif **tidak diubah** oleh dokumen ini; ini hanya dokumentasi
dan dasar pengujian (`npm run test:tariff`).

## Rumus aktual

Sumber: `computeWaterCharge()` di `src/lib/tariff.ts`.

Untuk setiap blok (tier), diurutkan berdasarkan `sortOrder` lalu `fromM3`:

```
blockEnd   = tier.toM3 ?? Number.MAX_SAFE_INTEGER
blockSize  = blockEnd - tier.fromM3 + 1
used       = min(sisaVolume, blockSize)
amount     = used * tier.pricePerM3
sisaVolume = sisaVolume - used
```

- Perhitungan berhenti saat `sisaVolume <= 0`.
- Blok dengan `blockSize <= 0` dilewati.
- Jika masih ada sisa setelah blok terakhir, sisa tersebut ditagih dengan harga
  blok terakhir (baris "Sisa N m3").
- Hasil akhir: `waterCharge` = jumlah `amount` semua blok.
- Tidak ada angka desimal: semua nominal integer Rupiah.

## Batas blok bersifat INKLUSIF

Karena `blockSize = toM3 - fromM3 + 1`, kedua batas ikut dihitung:

| Blok        | Jumlah m3 |
| ----------- | --------- |
| `0 - 10`    | **11 m3** (0,1,2,...,10) |
| `11 - 20`   | **10 m3** (11,...,20)    |
| `21 - kosong` | tak terbatas           |

Artinya blok `0-10` **bukan** 10 m3, melainkan 11 m3. Jika blok berikutnya
dimulai di 11, total 21 m3 pertama sudah habis terpakai oleh blok pertama dan
kedua. Blok `21+` baru terisi mulai pemakaian **22 m3**.

## Contoh perhitungan

Tarif contoh: blok 0-10 @Rp2.000, blok 11-20 @Rp3.000, blok 21+ @Rp4.000,
tanpa biaya admin, pemeliharaan, pajak, atau minimum.

### Pemakaian 10 m3

```
Blok 0-10: 10 m3 x Rp2.000 = Rp20.000
Total air = Rp20.000
```

### Pemakaian 11 m3

```
Blok 0-10: 11 m3 x Rp2.000 = Rp22.000   <-- blok penuh (11 m3)
Total air = Rp22.000
```

Perhatikan: 11 m3 masuk seluruhnya ke blok pertama, belum menyentuh blok kedua.

### Pemakaian 25 m3

```
Blok 0-10 : 11 m3 x Rp2.000 = Rp22.000
Blok 11-20: 10 m3 x Rp3.000 = Rp30.000
Blok 21+  :  4 m3 x Rp4.000 = Rp16.000
Total air = Rp68.000
```

### Ringkasan batas (dari test `scripts/tests/tariff-boundary.test.mjs`)

| Volume | Blok terpakai        | Total     |
| ------ | -------------------- | --------- |
| 0      | -                    | Rp0       |
| 1      | 1                    | Rp2.000   |
| 10     | 10                   | Rp20.000  |
| 11     | 11                   | Rp22.000  |
| 20     | 11 + 9               | Rp49.000  |
| 21     | 11 + 10 + 0          | Rp52.000  |
| 22     | 11 + 10 + 1          | Rp56.000  |
| 25     | 11 + 10 + 4          | Rp68.000  |
| 30     | 11 + 10 + 9          | Rp88.000  |
| 31     | 11 + 10 + 10         | Rp92.000  |

Tabel di atas dihasilkan dari kode produksi (`calculateInvoice`), bukan
perhitungan manual saja. Semua baris lulus di `npm run test:tariff`
(10/10 kasus).

## Menguji

```
npm run test:tariff
```

Test memuat langsung `src/lib/tariff.ts` (bukan salinan), dengan shim
`server-only` melalui kondisi `react-server` dan `tsx` untuk TypeScript/alias.
Exit code `1` bila ada kasus gagal.

## OWNER CONFIRMATION REQUIRED

Semantik blok **inklusif** di atas (blok `0-10` = 11 m3, blok `11-20` = 10 m3,
sehingga volume 21 m3 belum masuk blok `21+`) **belum dikonfirmasi pemilik**.

Sebelum dipakai menagih pelanggan nyata, pemilik harus memutuskan:

1. Apakah blok `0-10` memang dimaksudkan berisi **11 m3**, atau seharusnya 10 m3
   (yang berarti rumus menjadi `toM3 - fromM3`, tanpa `+1`).
2. Apakah label blok di UI (`0-10`, `11-20`, `21+`) sudah sesuai dengan cara
   pelanggan menghitung pemakaian, mengingat blok `21+` baru terisi pada 22 m3.
3. Apakah perlu penyesuaian batas blok pada data tarif yang sudah ada agar
   tidak terjadi kelebihan/kekurangan 1 m3 per blok.

Sampai keputusan itu ada, jangan mengubah rumus secara sepihak dan jangan
memakai tarif progresif untuk penagihan produksi tanpa persetujuan pemilik.

## Status produksi

**BLOCKED untuk penerbitan tagihan otomatis berbasis tarif progresif** sampai
pemilik memberi persetujuan tertulis/tercatat atas interpretasi blok di atas.
Yang boleh berjalan tanpa persetujuan itu: pembuatan tagihan dengan tarif
flat/non-progresif, pencatatan meter, pembayaran, dan laporan. Status ini
tidak berubah hanya karena build/test lulus.

Pertanyaan yang harus dijawab pemilik (catat jawabannya di dokumen ini atau
`FINAL_STAGING_READINESS_REPORT.md`):

1. Blok `0-10`: 11 m3 (inklusif, kondisi sekarang) atau 10 m3 (eksklusif)?
2. Apakah blok `21+` memang baru terisi pada pemakaian 22 m3?
3. Apakah data tarif yang sudah ada perlu disesuaikan batasnya?
