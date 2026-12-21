import "server-only";

import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/**
 * Penomoran dokumen memakai tabel Counter di dalam transaksi yang sama,
 * sehingga dua permintaan bersamaan tidak menghasilkan nomor kembar.
 */
function pad(n: number, width = 6): string {
  return String(n).padStart(width, "0");
}

export async function nextSequence(tx: Tx, key: string): Promise<number> {
  const counter = await tx.counter.upsert({
    where: { key },
    create: { key, value: 1 },
    update: { value: { increment: 1 } },
    select: { value: true },
  });
  return counter.value;
}

export async function nextCustomerNo(tx: Tx): Promise<string> {
  const n = await nextSequence(tx, "customer");
  return `ANN-${pad(n)}`;
}

export async function nextInvoiceNo(tx: Tx, period: { year: number; month: number }): Promise<string> {
  const n = await nextSequence(tx, `invoice-${period.year}-${String(period.month).padStart(2, "0")}`);
  return `INV/${period.year}${String(period.month).padStart(2, "0")}/${pad(n, 5)}`;
}

export async function nextPaymentNo(tx: Tx): Promise<string> {
  const n = await nextSequence(tx, "payment");
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
  return `PAY/${stamp}/${pad(n, 6)}`;
}

export async function nextComplaintNo(tx: Tx): Promise<string> {
  const n = await nextSequence(tx, "complaint");
  return `ADU-${pad(n)}`;
}

export async function nextWorkOrderNo(tx: Tx): Promise<string> {
  const n = await nextSequence(tx, "workorder");
  return `WO-${pad(n)}`;
}

export async function nextEmployeeNo(tx: Tx): Promise<string> {
  const n = await nextSequence(tx, "employee");
  return `PGW-${pad(n, 4)}`;
}

/** Pastikan counter tidak pernah di bawah nilai yang sudah terpakai (dipakai saat seed/import). */
export async function ensureCounterAtLeast(tx: Tx, key: string, value: number): Promise<void> {
  const existing = await tx.counter.findUnique({ where: { key }, select: { value: true } });
  if (!existing) {
    await tx.counter.create({ data: { key, value } });
    return;
  }
  // Sebelumnya update: {} membuat counter yang tertinggal tidak pernah dinaikkan.
  if (existing.value < value) {
    await tx.counter.update({ where: { key }, data: { value } });
  }
}

/** Bantu data awal: jaga counter tetap sinkron dengan jumlah baris yang ada. */
export async function syncCounter(tx: Tx, key: string, currentMax: number): Promise<void> {
  const existing = await tx.counter.findUnique({ where: { key } });
  if (!existing || existing.value < currentMax) {
    await tx.counter.upsert({
      where: { key },
      create: { key, value: currentMax },
      update: { value: currentMax },
    });
  }
}

export { pad };
