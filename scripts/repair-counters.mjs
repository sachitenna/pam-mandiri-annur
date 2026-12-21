/**
 * Selaraskan tabel Counter dengan nomor dokumen yang sudah ada.
 * Aman dijalankan berulang: hanya menaikkan nilai, tidak pernah menurunkan.
 */
import { PrismaClient } from "@prisma/client";
import { guardDatabase } from "./lib/db-guard.mjs";

// Script ini menulis tabel Counter. Fail-closed: hanya database _test yang
// dikonfirmasi, dan tidak pernah database produksi.
await guardDatabase({ destructive: true, label: "perbaiki counter dokumen" });

const prisma = new PrismaClient();
const num = (s) => Number.parseInt(String(s ?? "").replace(/\D/g, ""), 10) || 0;

const desired = new Map();
const bump = (key, value) => desired.set(key, Math.max(desired.get(key) ?? 0, value));

for (const c of await prisma.customer.findMany({ select: { customerNo: true } })) bump("customer", num(c.customerNo));
for (const i of await prisma.invoice.findMany({ select: { invoiceNo: true } })) {
  const m = /^INV\/(\d{4})(\d{2})\/(\d+)$/.exec(i.invoiceNo);
  if (m) bump(`invoice-${m[1]}-${m[2]}`, Number(m[3]));
}
for (const p of await prisma.payment.findMany({ select: { paymentNo: true } })) bump("payment", num(p.paymentNo.split("/").pop()));
for (const c of await prisma.complaint.findMany({ select: { ticketNo: true } })) bump("complaint", num(c.ticketNo));
for (const w of await prisma.workOrder.findMany({ select: { workNo: true } })) bump("workorder", num(w.workNo));
for (const e of await prisma.employee.findMany({ select: { employeeNo: true } })) bump("employee", num(e.employeeNo));

let changed = 0;
for (const [key, value] of desired) {
  const existing = await prisma.counter.findUnique({ where: { key } });
  if (!existing || existing.value < value) {
    await prisma.counter.upsert({ where: { key }, create: { key, value }, update: { value } });
    console.log(`counter ${key}: ${existing?.value ?? "-"} -> ${value}`);
    changed++;
  }
}
console.log(changed === 0 ? "Semua counter sudah sinkron." : `${changed} counter diselaraskan.`);
await prisma.$disconnect();
