// Data contoh tagihan untuk uji coba WhatsApp Auto Tagih.
// Idempoten: boleh dijalankan berulang; data yang sudah ada tidak diduplikasi.
//
// Jalankan: node --conditions=react-server --env-file=.env --import tsx scripts/seed-billing-demo.mjs
// (atau: node scripts/seed-billing-demo.mjs bila @prisma/client sudah resolve langsung)

import { guardDatabase } from "./lib/db-guard.mjs";

// Fail-closed: script ini menulis data tagihan demo. Guard dijalankan sebelum
// modul DB dimuat/dikoneksikan.
await guardDatabase({ destructive: true, label: "seed tagihan demo" });

const { prisma } = await import("../src/lib/db.ts");

const pad = (n, len = 6) => String(n).padStart(len, "0");
const MONTHS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

const admin = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" } });
if (!admin) throw new Error("Butuh satu SUPER_ADMIN (admin@annur.local).");

let tariff = await prisma.tariffPlan.findFirst({ where: { active: true }, orderBy: { createdAt: "asc" } });
if (!tariff) {
  tariff = await prisma.tariffPlan.create({
    data: {
      name: "Rumah Tangga 2026",
      type: "FLAT",
      pricePerM3: 6000,
      minimumPolicy: "NONE",
      effectiveFrom: new Date(2026, 0, 1),
    },
  });
}

const area =
  (await prisma.serviceArea.findUnique({ where: { code: "ANN-U" } })) ??
  (await prisma.serviceArea.create({ data: { code: "ANN-U", name: "Annur Utara", address: "Jl. Melati" } }));
const category =
  (await prisma.customerCategory.findUnique({ where: { code: "RT" } })) ??
  (await prisma.customerCategory.create({ data: { code: "RT", name: "Rumah Tangga" } }));

// --- periode ------------------------------------------------------------
async function ensurePeriod(year, month, status) {
  const name = `${MONTHS[month - 1]} ${year}`;
  return prisma.billingPeriod.upsert({
    where: { year_month: { year, month } },
    create: { year, month, name, status },
    update: { name },
  });
}
const nov = await ensurePeriod(2026, 11, "CLOSED");
const dec = await ensurePeriod(2026, 12, "OPEN");

// --- pelanggan contoh ---------------------------------------------------
// Pelanggan pertama yang sudah ada (dibuat manual) tetap dipakai ulang.
const existing = await prisma.customer.findFirst({ orderBy: { customerNo: "asc" } });

const samples = [
  ["Ahmad Fauzi", "0812-1111-0001", "Jl. Melati No. 3"],
  ["Siti Aminah", "0812-1111-0002", "Jl. Melati No. 7"],
  ["Budi Santoso", "0812-1111-0003", "Jl. Melati No. 11"],
  ["Dewi Lestari", "0812-1111-0004", "Jl. Kenanga No. 2"],
  ["Warung Bu Tini", "0812-1111-0005", "Jl. Kenanga No. 24"],
];

const customers = [];
if (existing) {
  customers.push(existing);
} else {
  const first = await prisma.customer.create({
    data: {
      customerNo: "ANN-000001",
      name: "Ahmad Fauzi",
      phone: "0812-1111-0001",
      address: "Jl. Melati No. 3",
      areaId: area.id,
      categoryId: category.id,
      tariffPlanId: tariff.id,
      joinedAt: new Date(2025, 5, 1),
    },
  });
  customers.push(first);
  samples.shift();
}

for (const [name, phone, address] of samples) {
  const no = await prisma.customer.findFirst({ where: { name } });
  if (no) {
    customers.push(no);
    continue;
  }
  const count = await prisma.customer.count();
  const created = await prisma.customer.create({
    data: {
      customerNo: `ANN-${pad(count + 1)}`,
      name,
      phone,
      address,
      areaId: area.id,
      categoryId: category.id,
      tariffPlanId: tariff.id,
      joinedAt: new Date(2025, 5, 1),
    },
  });
  customers.push(created);
}

// Lengkapi area/kategori/tarif pelanggan yang belum punya (mis. dibuat manual).
for (const c of customers) {
  if (!c.areaId || !c.categoryId || !c.tariffPlanId) {
    await prisma.customer.update({
      where: { id: c.id },
      data: {
        areaId: c.areaId ?? area.id,
        categoryId: c.categoryId ?? category.id,
        tariffPlanId: c.tariffPlanId ?? tariff.id,
      },
    });
  }
}

// --- meter + bacaan + tagihan -------------------------------------------
const invoiceSeq = {
  11: await prisma.invoice.count({ where: { periodId: nov.id } }),
  12: await prisma.invoice.count({ where: { periodId: dec.id } }),
};

async function ensureInvoice(customer, meter, period, month, usage) {
  const reading = await prisma.meterReading.upsert({
    where: { periodId_customerId: { periodId: period.id, customerId: customer.id } },
    create: {
      periodId: period.id,
      customerId: customer.id,
      meterId: meter.id,
      prevReading: 100 + month * 10,
      reading: 100 + month * 10 + usage,
      usage,
      status: "APPROVED",
      recordedById: admin.id,
      recordedAt: new Date(period.year, period.month - 1, 26),
      verifiedById: admin.id,
      verifiedAt: new Date(period.year, period.month - 1, 28),
    },
    update: {},
  });

  const existingInvoice = await prisma.invoice.findUnique({ where: { readingId: reading.id } });
  if (existingInvoice) return existingInvoice;

  const plan = await prisma.tariffPlan.findUnique({ where: { id: tariff.id } });
  const water = usage * (plan?.pricePerM3 ?? 6000);
  const adminFee = plan?.adminFee ?? 0;
  const maintenanceFee = plan?.maintenanceFee ?? 0;
  const total = water + adminFee + maintenanceFee;

  invoiceSeq[month] += 1;
  const invoiceNo = `INV/${period.year}${String(period.month).padStart(2, "0")}/${pad(invoiceSeq[month], 5)}`;

  return prisma.invoice.create({
    data: {
      invoiceNo,
      customerId: customer.id,
      periodId: period.id,
      readingId: reading.id,
      tariffPlanId: tariff.id,
      usage,
      waterCharge: water,
      adminFee,
      maintenanceFee,
      total,
      snapshot: { tariffPlanName: plan?.name ?? "Tarif", usage, pricePerM3: plan?.pricePerM3 ?? 6000, total },
      issuedAt: new Date(period.year, period.month - 1, 27),
      dueDate: new Date(period.year, period.month, 15),
      status: "UNPAID",
      items: {
        create: [
          { label: `Pemakaian air ${usage} m3 x Rp${plan?.pricePerM3 ?? 6000}`, kind: "WATER", amount: water },
          ...(adminFee ? [{ label: "Biaya administrasi", kind: "ADMIN", amount: adminFee }] : []),
          ...(maintenanceFee ? [{ label: "Biaya pemeliharaan", kind: "MAINTENANCE", amount: maintenanceFee }] : []),
        ],
      },
    },
  });
}

let meterSeq = 1000;
for (const c of customers) {
  let meter = await prisma.meter.findFirst({ where: { customerId: c.id } });
  if (!meter) {
    meterSeq += 1;
    meter = await prisma.meter.create({
      data: {
        customerId: c.id,
        serialNumber: `MTR-${meterSeq}`,
        size: "1/2 inch",
        brand: "Itron",
        initialReading: 100,
        installedAt: new Date(2025, 5, 1),
      },
    });
  }
  const idx = customers.indexOf(c);
  await ensureInvoice(c, meter, nov, 11, 12 + idx);
  await ensureInvoice(c, meter, dec, 12, 10 + idx);
}

// --- selaraskan counter --------------------------------------------------
const maxCustomer = await prisma.customer.count();
await prisma.counter.upsert({
  where: { key: "customer" },
  create: { key: "customer", value: maxCustomer },
  update: { value: Math.max(maxCustomer, (await prisma.counter.findUnique({ where: { key: "customer" } }))?.value ?? 0) },
});
for (const [month, period] of [[11, nov], [12, dec]]) {
  const key = `invoice-${period.year}-${String(month).padStart(2, "0")}`;
  const total = await prisma.invoice.count({ where: { periodId: period.id } });
  const cur = await prisma.counter.findUnique({ where: { key } });
  await prisma.counter.upsert({
    where: { key },
    create: { key, value: total },
    update: { value: Math.max(total, cur?.value ?? 0) },
  });
}

const summary = await prisma.invoice.groupBy({ by: ["status"], _count: true });
console.log("Pelanggan:", customers.length);
console.log("Tagihan:", JSON.stringify(summary));
await prisma.$disconnect();
