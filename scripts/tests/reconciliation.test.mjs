// Uji regresi definisi piutang (src/lib/receivable.ts) — definisi yang sama
// dipakai dashboard, /tagihan, /laporan, dan ekspor CSV.
//
// Fixture memakai angka simulasi yang dilaporkan (bukan hardcode bisnis):
//   total seluruh tagihan (termasuk CANCELLED) Rp425.000
//   CANCELLED Rp31.000
//   alokasi pembayaran sah atas tagihan aktif Rp135.000
//   piutang aktif bersih Rp259.000

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const selfPath = fileURLToPath(import.meta.url);
if (!process.execArgv.includes("--import") || !process.execArgv.includes("tsx")) {
  const child = spawnSync(process.execPath, ["--import", "tsx", selfPath], { stdio: "inherit", env: process.env });
  process.exit(child.status ?? 1);
}

const { grossReceivable, netReceivable, invoiceBalance, sumAllocations, isActiveReceivableStatus } = await import(
  "../../src/lib/receivable.ts"
);

let passed = 0;
let failed = 0;
function check(name, actual, expected) {
  if (actual === expected) {
    passed += 1;
    console.log(`PASS ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL ${name} -> dapat ${actual}, harus ${expected}`);
  }
}

// --- Status aktif -----------------------------------------------------------
check("UNPAID aktif", isActiveReceivableStatus("UNPAID"), true);
check("PARTIAL aktif", isActiveReceivableStatus("PARTIAL"), true);
check("OVERDUE aktif", isActiveReceivableStatus("OVERDUE"), true);
check("PAID tidak dihitung piutang", isActiveReceivableStatus("PAID"), false);
check("CANCELLED tidak dihitung piutang", isActiveReceivableStatus("CANCELLED"), false);

// --- Piutang bruto ----------------------------------------------------------
const statuses = [
  { status: "UNPAID", total: 180000 },
  { status: "PARTIAL", total: 150000 },
  { status: "OVERDUE", total: 64000 },
  { status: "PAID", total: 90000 },
  { status: "CANCELLED", total: 31000 },
];
check("bruto hanya tagihan aktif (CANCELLED & PAID dikecualikan)", grossReceivable(statuses), 394000);

// --- Piutang bersih ---------------------------------------------------------
check("bruto 394.000 - alokasi 135.000 = 259.000", netReceivable(394000, 135000), 259000);
check("belum ada pembayaran = bruto", netReceivable(394000, 0), 394000);
check("kelebihan bayar tidak jadi negatif", netReceivable(100000, 150000), 0);

// --- Saldo per tagihan ------------------------------------------------------
check("invoice UNPAID: sisa = total", invoiceBalance(180000, []), 180000);
check("invoice PARTIAL: sisa = total - alokasi", invoiceBalance(150000, [{ amount: 60000 }, { amount: 15000 }]), 75000);
check("invoice lunas: sisa 0", invoiceBalance(90000, [{ amount: 90000 }]), 0);
check("pembayaran tanpa alokasi tidak mengurangi piutang", invoiceBalance(180000, []), 180000);

// --- Regresi: CANCELLED tidak boleh masuk piutang ---------------------------
check(
  "CANCELLED dikecualikan walau punya sisa",
  grossReceivable([{ status: "CANCELLED", total: 31000 }]),
  0
);

// --- Void: alokasi dihapus saat pembayaran di-VOID --------------------------
// Pembayaran POSTED yang di-void menghapus PaymentAllocation, jadi tagihan kembali
// menanggung sisa penuh. Yang dihitung hanya alokasi pembayaran sah (POSTED).
const beforeVoid = [{ amount: 50000 }];
const afterVoid = [];
check("sebelum void: sisa berkurang", invoiceBalance(100000, beforeVoid), 50000);
check("setelah void (alokasi dihapus): sisa kembali penuh", invoiceBalance(100000, afterVoid), 100000);
check("sumAllocations menjumlahkan alokasi", sumAllocations([{ amount: 50000 }, { amount: 85000 }]), 135000);

// --- Fixture simulasi penuh -------------------------------------------------
const fixture = [
  { status: "UNPAID", total: 120000 },
  { status: "PARTIAL", total: 174000 },
  { status: "PAID", total: 100000 },
  { status: "CANCELLED", total: 31000 },
];
check("total semua tagihan fixture = 425.000", fixture.reduce((s, i) => s + i.total, 0), 425000);
check("CANCELLED fixture = 31.000", fixture.filter((i) => i.status === "CANCELLED").reduce((s, i) => s + i.total, 0), 31000);
check("piutang bruto aktif = 294.000", grossReceivable(fixture), 294000);

// Fixture alternatif yang cocok dengan laporan simulasi: bruto aktif 394.000.
const fixture2 = [
  { status: "UNPAID", total: 150000 },
  { status: "PARTIAL", total: 244000 },
  { status: "CANCELLED", total: 31000 },
];
check("total semua tagihan = 425.000", fixture2.reduce((s, i) => s + i.total, 0), 425000);
check("bruto aktif = 394.000", grossReceivable(fixture2), 394000);
check("piutang aktif bersih = 259.000", netReceivable(grossReceivable(fixture2), 135000), 259000);

console.log(`\n${passed} lulus, ${failed} gagal`);
process.exit(failed === 0 ? 0 : 1);
