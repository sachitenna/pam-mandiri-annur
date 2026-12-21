/**
 * Definisi tunggal "piutang aktif" yang dipakai dashboard, daftar tagihan,
 * laporan, dan ekspor.
 *
 * Aturan (jangan diubah tanpa keputusan pemilik):
 * - Tagihan aktif = status UNPAID, PARTIAL, atau OVERDUE. CANCELLED dan PAID
 *   tidak dihitung sebagai piutang.
 * - Piutang bruto = jumlah `total` tagihan aktif.
 * - Piutang bersih = bruto - alokasi pembayaran yang sah (status payment POSTED).
 *   Alokasi pembayaran VOID sudah dihapus saat void, jadi tidak perlu filter tambahan
 *   pada tabel alokasi; pemanggil tetap memfilter `payment.status = POSTED` untuk
 *   keamanan berlapis.
 * - Saldo satu tagihan = max(0, total - jumlah alokasi).
 *
 * Modul murni (tanpa import Prisma/runtime) supaya bisa diuji langsung.
 */

export const ACTIVE_RECEIVABLE_STATUSES = ["UNPAID", "PARTIAL", "OVERDUE"] as const;

export type ReceivableStatus = (typeof ACTIVE_RECEIVABLE_STATUSES)[number];

export function isActiveReceivableStatus(status: string): status is ReceivableStatus {
  return (ACTIVE_RECEIVABLE_STATUSES as readonly string[]).includes(status);
}

/** Total nilai tagihan aktif (sebelum dikurangi pembayaran). */
export function grossReceivable(rows: { status: string; total: number }[]): number {
  return rows.reduce((sum, r) => (isActiveReceivableStatus(r.status) ? sum + (r.total ?? 0) : sum), 0);
}

/** Jumlahkan alokasi pembayaran; abaikan nilai non-finite. */
export function sumAllocations(allocations: { amount: number }[]): number {
  return allocations.reduce((sum, a) => sum + (Number.isFinite(a.amount) ? a.amount : 0), 0);
}

/** Piutang bersih, tidak pernah negatif (kelebihan bayar bukan piutang). */
export function netReceivable(gross: number, allocated: number): number {
  return Math.max(0, gross - allocated);
}

/** Sisa hutang satu tagihan. */
export function invoiceBalance(total: number, allocations: { amount: number }[]): number {
  return Math.max(0, total - sumAllocations(allocations));
}
