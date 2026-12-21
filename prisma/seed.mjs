// Seed data referensi (bukan data bisnis).
// Tidak ada tarif, nominal, atau pelanggan yang dibuat di sini: administrator mengisinya sendiri.
//
// GUARD: script ini menulis data, jadi menolak jalan sebelum koneksi/query pertama
// bila target bukan database uji berakhiran `_test`. Pengecualian hanya lewat
// bypass ganda eksplisit (ALLOW_NON_TEST_DB=1 + ALLOW_NON_TEST_DB_NAME=<nama>),
// dan database produksi tetap ditolak tanpa bypass. Pesan guard tidak pernah
// memuat URL/password.
//
// Catatan: sengaja TIDAK didaftarkan sebagai `prisma.seed` di package.json supaya
// `prisma migrate reset` / `prisma db seed` tidak memicu seed otomatis.

import { guardDatabase } from "../scripts/lib/db-guard.mjs";

await guardDatabase({ destructive: false, label: "seed referensi" });

// Import Prisma setelah guard lolos: koneksi tidak mungkin dibuka lebih dulu.
const { PrismaClient } = await import("@prisma/client");

const prisma = new PrismaClient();

const PAYMENT_METHODS = ["Tunai", "Transfer Bank"];
const CASH_ACCOUNTS = ["Kas Utama"];
const EXPENSE_CATEGORIES = ["Operasional", "Pemeliharaan", "Gaji dan Honor", "Listrik dan Air", "Lain-lain"];

async function main() {
  for (const name of PAYMENT_METHODS) {
    await prisma.paymentMethod.upsert({ where: { name }, create: { name }, update: {} });
  }
  for (const name of CASH_ACCOUNTS) {
    await prisma.cashAccount.upsert({ where: { name }, create: { name }, update: {} });
  }
  for (const name of EXPENSE_CATEGORIES) {
    await prisma.expenseCategory.upsert({ where: { name }, create: { name }, update: {} });
  }
  console.log("Seed referensi selesai: metode pembayaran, akun kas, kategori pengeluaran.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
