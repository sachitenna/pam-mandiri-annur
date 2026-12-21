// Data demo untuk keperluan pratinjau. Bukan data produksi.
// Dijalankan sekali; jika sudah ada pelanggan, script berhenti.
import { guardDatabase } from "./lib/db-guard.mjs";
import { PrismaClient } from "@prisma/client";
import { hash as argonHash } from "@node-rs/argon2";

// Fail-closed: seed ini menulis data, jadi hanya boleh ke database _test
// dan harus dikonfirmasi (ketik nama DB) sebelum koneksi pertama.
await guardDatabase({ destructive: true, label: "seed data demo" });

const adminPassword = process.env.DEMO_ADMIN_PASSWORD;
if (!adminPassword) {
  console.error(
    "[demo-seed] DEMO_ADMIN_PASSWORD wajib diisi. Tidak ada password default di kode."
  );
  process.exit(1);
}
// Peran demo boleh punya password sendiri; bila kosong memakai password admin demo.
const demoPassword = (envKey) => process.env[envKey] || adminPassword;

const prisma = new PrismaClient();

const hash = (plain) =>
  argonHash(plain, { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 });

const existing = await prisma.customer.count();
if (existing > 0) {
  console.log(`Lewati: sudah ada ${existing} pelanggan.`);
  await prisma.$disconnect();
  process.exit(0);
}

const admin = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" } });
if (!admin) throw new Error("Butuh satu SUPER_ADMIN.");

// --- akun ---------------------------------------------------------------
const demoAdmin = await prisma.user.upsert({
  where: { email: "admin@annur.local" },
  update: { passwordHash: await hash(adminPassword) },
  create: {
    email: "admin@annur.local",
    name: "Rudi Rasyid",
    role: "SUPER_ADMIN",
    passwordHash: await hash(adminPassword),
  },
});

const cashier = await prisma.user.upsert({
  where: { email: "kasir@annur.local" },
  update: {},
  create: {
    email: "kasir@annur.local",
    name: "Siti Kasir",
    role: "CASHIER",
    passwordHash: await hash(demoPassword("DEMO_CASHIER_PASSWORD")),
  },
});

const tech = await prisma.user.upsert({
  where: { email: "teknisi@annur.local" },
  update: {},
  create: {
    email: "teknisi@annur.local",
    name: "Bayu Teknisi",
    role: "TECHNICIAN",
    passwordHash: await hash(demoPassword("DEMO_TECHNICIAN_PASSWORD")),
  },
});

const reader = await prisma.user.upsert({
  where: { email: "meter@annur.local" },
  update: {},
  create: {
    email: "meter@annur.local",
    name: "Agus Pencatat",
    role: "METER_READER",
    passwordHash: await hash(demoPassword("DEMO_METER_READER_PASSWORD")),
  },
});

// --- pengaturan ---------------------------------------------------------
const settings = {
  "org.name": "PAM Mandiri Annur",
  "org.address": "Jl. Annur Raya No. 12, Kec. Sukamaju",
  "org.phone": "0812-3456-7890",
  "billing.dueDay": 15,
  "billing.footer": "Terima kasih telah membayar tepat waktu.",
  "billing.currency": "IDR",
  "onboarding.completed": true,
};
for (const [key, value] of Object.entries(settings)) {
  await prisma.systemSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

// --- wilayah & kategori -------------------------------------------------
const utara = await prisma.serviceArea.create({ data: { code: "ANN-U", name: "Annur Utara", address: "Jl. Melati" } });
const selatan = await prisma.serviceArea.create({ data: { code: "ANN-S", name: "Annur Selatan", address: "Jl. Kenanga" } });
const rumah = await prisma.customerCategory.create({ data: { code: "RT", name: "Rumah Tangga" } });
const niaga = await prisma.customerCategory.create({ data: { code: "NG", name: "Niaga" } });

// --- tarif --------------------------------------------------------------
const tariffRT = await prisma.tariffPlan.create({
  data: {
    name: "Rumah Tangga 2026",
    categoryId: rumah.id,
    type: "FLAT",
    pricePerM3: 4000,
    adminFee: 5000,
    maintenanceFee: 2000,
    minimumPolicy: "VOLUME",
    minimumVolume: 5,
    effectiveFrom: new Date(2026, 0, 1),
    tiers: { create: [{ fromM3: 0, toM3: null, pricePerM3: 4000, sortOrder: 0 }] },
  },
});
const tariffNiaga = await prisma.tariffPlan.create({
  data: {
    name: "Niaga 2026",
    categoryId: niaga.id,
    type: "PROGRESSIVE",
    pricePerM3: 5000,
    adminFee: 7500,
    maintenanceFee: 3000,
    effectiveFrom: new Date(2026, 0, 1),
    tiers: {
      create: [
        { fromM3: 0, toM3: 10, pricePerM3: 5000, sortOrder: 0 },
        { fromM3: 11, toM3: 20, pricePerM3: 6500, sortOrder: 1 },
        { fromM3: 21, toM3: null, pricePerM3: 8000, sortOrder: 2 },
      ],
    },
  },
});

// --- pelanggan ----------------------------------------------------------
const people = [
  ["Ahmad Fauzi", "0812-1111-0001", "Jl. Melati No. 3", utara, rumah, tariffRT],
  ["Siti Aminah", "0812-1111-0002", "Jl. Melati No. 7", utara, rumah, tariffRT],
  ["Budi Santoso", "0812-1111-0003", "Jl. Melati No. 11", utara, rumah, tariffRT],
  ["Dewi Lestari", "0812-1111-0004", "Jl. Kenanga No. 2", selatan, rumah, tariffRT],
  ["H. Abdul Rahman", "0812-1111-0005", "Jl. Kenanga No. 18", selatan, niaga, tariffNiaga],
  ["Warung Bu Tini", "0812-1111-0006", "Jl. Kenanga No. 24", selatan, niaga, tariffNiaga],
  ["Joko Widodo", "0812-1111-0007", "Jl. Melati No. 21", utara, rumah, tariffRT],
  ["Rina Marlina", "0812-1111-0008", "Jl. Kenanga No. 30", selatan, rumah, tariffRT],
];

let seq = 0;
const customers = [];
for (const [name, phone, address, area, category, plan] of people) {
  seq += 1;
  const customer = await prisma.customer.create({
    data: {
      customerNo: `ANN-${String(seq).padStart(6, "0")}`,
      name,
      phone,
      address,
      areaId: area.id,
      categoryId: category.id,
      tariffPlanId: plan.id,
      joinedAt: new Date(2025, 5, 1),
    },
  });
  const meter = await prisma.meter.create({
    data: {
      customerId: customer.id,
      serialNumber: `MTR-${String(1000 + seq)}`,
      size: "1/2 inch",
      brand: "Itron",
      initialReading: 0,
      installedAt: new Date(2025, 5, 1),
    },
  });
  customers.push({ customer, meter });
}
await prisma.counter.upsert({ where: { key: "customer" }, create: { key: "customer", value: seq }, update: { value: seq } });

// Pelanggan bukan pengguna aplikasi: tidak ada akun/portal pelanggan.
// (Role CUSTOMER warisan skema sengaja tidak dibuat di data demo.)

// --- periode ------------------------------------------------------------
const periods = [];
for (const [year, month, status] of [
  [2026, 9, "CLOSED"],
  [2026, 10, "CLOSED"],
  [2026, 11, "CLOSED"],
  [2026, 12, "OPEN"],
]) {
  periods.push(
    await prisma.billingPeriod.create({
      data: { year, month, name: `${["Januari","Februari","Maret","April","Mei","Juni","Juli","Agustus","September","Oktober","November","Desember"][month - 1]} ${year}`, status },
    })
  );
}

const usageByCustomer = [12, 8, 15, 6, 32, 24, 9, 11];
const invoiceCounter = new Map();
let paySeq = 0;

async function nextInvNo(p) {
  const key = `invoice-${p.year}-${String(p.month).padStart(2, "0")}`;
  const n = (invoiceCounter.get(key) ?? 0) + 1;
  invoiceCounter.set(key, n);
  return `INV/${p.year}${String(p.month).padStart(2, "0")}/${String(n).padStart(5, "0")}`;
}

for (let i = 0; i < 3; i += 1) {
  const period = periods[i];
  for (let c = 0; c < customers.length; c += 1) {
    const { customer, meter } = customers[c];
    const usage = usageByCustomer[c] + i * 2;
    const prev = 100 + i * 40 + c * 3;
    const reading = await prisma.meterReading.create({
      data: {
        periodId: period.id,
        customerId: customer.id,
        meterId: meter.id,
        prevReading: prev,
        reading: prev + usage,
        usage,
        status: "APPROVED",
        recordedById: reader.id,
        verifiedById: admin.id,
        verifiedAt: new Date(period.year, period.month - 1, 28),
        recordedAt: new Date(period.year, period.month - 1, 26),
      },
    });

    const plan = customer.categoryId === niaga.id ? tariffNiaga : tariffRT;
    const tiers = plan.id === tariffNiaga.id
      ? [{ fromM3: 0, toM3: 10, pricePerM3: 5000 }, { fromM3: 11, toM3: 20, pricePerM3: 6500 }, { fromM3: 21, toM3: null, pricePerM3: 8000 }]
      : [{ fromM3: 0, toM3: null, pricePerM3: 4000 }];

    let remaining = Math.max(usage, plan.minimumVolume || 0);
    let water = 0;
    const lines = [];
    for (const t of tiers) {
      if (remaining <= 0) break;
      const size = t.toM3 === null ? Infinity : t.toM3 - t.fromM3 + 1;
      const used = Math.min(remaining, size);
      const amount = used * t.pricePerM3;
      water += amount;
      lines.push({ label: `Pemakaian air ${used} m3 x Rp${t.pricePerM3}`, kind: "WATER", amount });
      remaining -= used;
    }
    const total = water + plan.adminFee + plan.maintenanceFee;
    lines.push({ label: "Biaya administrasi", kind: "ADMIN", amount: plan.adminFee });
    lines.push({ label: "Biaya pemeliharaan", kind: "MAINTENANCE", amount: plan.maintenanceFee });

    const invoice = await prisma.invoice.create({
      data: {
        invoiceNo: await nextInvNo(period),
        customerId: customer.id,
        periodId: period.id,
        readingId: reading.id,
        tariffPlanId: plan.id,
        usage,
        waterCharge: water,
        adminFee: plan.adminFee,
        maintenanceFee: plan.maintenanceFee,
        total,
        snapshot: { tariffPlanName: plan.name, usage, total },
        issuedAt: new Date(period.year, period.month - 1, 27),
        dueDate: new Date(period.year, period.month - 1, 15),
        status: "UNPAID",
        items: { create: lines },
      },
    });

    // dua periode pertama sudah dibayar (satu dibuat kurang bayar)
    if (i < 2) {
      const partial = c === 4 && i === 1;
      const amount = partial ? Math.round(total / 2) : total;
      paySeq += 1;
      const stamp = `${period.year}${String(period.month).padStart(2, "0")}`;
      const payment = await prisma.payment.create({
        data: {
          paymentNo: `PAY/${stamp}/${String(paySeq).padStart(6, "0")}`,
          customerId: customer.id,
          amount,
          methodId: (await prisma.paymentMethod.findFirst({ where: { name: "Tunai" } })).id,
          cashAccountId: (await prisma.cashAccount.findFirst()).id,
          paidAt: new Date(period.year, period.month - 1, 10),
          receivedById: cashier.id,
          idempotencyKey: `demo-${invoice.id}`,
        },
      });
      await prisma.paymentAllocation.create({ data: { paymentId: payment.id, invoiceId: invoice.id, amount } });
      await prisma.invoice.update({ where: { id: invoice.id }, data: { status: partial ? "PARTIAL" : "PAID" } });
    }
  }
}
for (const [key, value] of invoiceCounter) {
  await prisma.counter.upsert({ where: { key }, create: { key, value }, update: { value } });
}
await prisma.counter.upsert({ where: { key: "payment" }, create: { key: "payment", value: paySeq }, update: { value: paySeq } });

// periode Desember: pencatatan APPROVED, belum ditagih -> untuk uji terbit tagihan
for (let c = 0; c < customers.length; c += 1) {
  const { customer, meter } = customers[c];
  const usage = usageByCustomer[c];
  const prev = 100 + 3 * 40 + c * 3;
  await prisma.meterReading.create({
    data: {
      periodId: periods[3].id,
      customerId: customer.id,
      meterId: meter.id,
      prevReading: prev,
      reading: prev + usage,
      usage,
      status: "APPROVED",
      recordedById: reader.id,
      verifiedById: admin.id,
      verifiedAt: new Date(2026, 11, 14),
    },
  });
}

// --- inventaris ---------------------------------------------------------
const items = [
  ["INV-001", "Pipa PVC 1/2 inch", "Pipa", "batang", 40, 10, 45000],
  ["INV-002", "Meteran Air 1/2 inch", "Meter", "unit", 12, 4, 320000],
  ["INV-003", "Kran Stop 1/2 inch", "Aksesoris", "pcs", 60, 15, 28000],
  ["INV-004", "Fitting Elbow", "Aksesoris", "pcs", 8, 20, 6000],
  ["INV-005", "Lem PVC 100ml", "Bahan", "kaleng", 5, 6, 18000],
];
for (const [code, name, category, unit, stock, minStock, unitCost] of items) {
  await prisma.inventoryItem.create({ data: { code, name, category, unit, stock, minStock, unitCost, location: "Gudang Utama" } });
}

// --- pengaduan ----------------------------------------------------------
const complaints = [
  ["Kebocoran", "Pipa di depan rumah bocor sejak kemarin.", "HIGH", "IN_PROGRESS", 0],
  ["Air keruh", "Air keluar keruh di pagi hari.", "NORMAL", "VERIFIED", 3],
  ["Meter macet", "Angka meteran tidak berputar.", "NORMAL", "NEW", 5],
];
for (const [category, description, priority, status, idx] of complaints) {
  const n = complaints.indexOf(complaints.find((c) => c[1] === description)) + 1;
  await prisma.complaint.create({
    data: {
      ticketNo: `ADU-${String(n).padStart(6, "0")}`,
      customerId: customers[idx].customer.id,
      category,
      description,
      priority,
      status,
      assigneeId: status === "NEW" ? null : tech.id,
      dueAt: new Date(2026, 11, 22),
      events: { create: [{ status: "NEW", note: "Diterima petugas", actorId: admin.id }] },
    },
  });
}

// --- pekerjaan teknis ---------------------------------------------------
for (const [type, desc, status, idx] of [
  ["Perbaikan Pipa", "Ganti pipa bocor depan rumah pelanggan", "IN_PROGRESS", 0],
  ["Penggantian Meter", "Meter macet, jadwal penggantian", "ASSIGNED", 5],
  ["Pembersihan Bak", "Bersihkan bak penampung", "COMPLETED", 3],
]) {
  const n = ["Perbaikan Pipa", "Penggantian Meter", "Pembersihan Bak"].indexOf(type) + 1;
  await prisma.workOrder.create({
    data: {
      workNo: `WO-${String(n).padStart(6, "0")}`,
      customerId: customers[idx].customer.id,
      location: customers[idx].customer.address,
      type,
      description: desc,
      assigneeId: tech.id,
      scheduledAt: new Date(2026, 11, 19 + n),
      status,
      completionNote: status === "COMPLETED" ? "Selesai, sudah dicek pelanggan." : null,
    },
  });
}

// --- selaraskan counter penomoran dokumen ---------------------------------
// Tanpa ini, penomoran tiket/WO/pegawai berikutnya mulai dari 1 dan bentrok.
for (const [key, model, field] of [
  ["complaint", "complaint", "ticketNo"],
  ["workorder", "workOrder", "workNo"],
  ["employee", "employee", "employeeNo"],
]) {
  const rows = await prisma[model].findMany({ select: { [field]: true } });
  const max = rows.reduce((m, r) => Math.max(m, Number.parseInt(String(r[field]).replace(/\D/g, ""), 10) || 0), 0);
  await prisma.counter.upsert({ where: { key }, create: { key, value: max }, update: { value: max } });
}

// --- pengeluaran --------------------------------------------------------
const catOps = await prisma.expenseCategory.findFirst({ where: { name: "Operasional" } });
const cash = await prisma.cashAccount.findFirst();
for (const [month, amount, desc] of [
  [10, 1250000, "Beli bahan kimia pembersih"],
  [11, 2400000, "Servis pompa distribusi"],
  [12, 900000, "BBM kendaraan operasional"],
]) {
  await prisma.expense.create({
    data: { categoryId: catOps.id, cashAccountId: cash.id, date: new Date(2026, month - 1, 12), amount, description: desc, createdById: admin.id },
  });
}

// --- notifikasi ---------------------------------------------------------
await prisma.notification.create({
  data: { userId: demoAdmin.id, type: "LOW_STOCK", title: "Stok menipis: Lem PVC", body: "Sisa 5 kaleng, minimum 6.", link: "/inventaris" },
});
await prisma.notification.create({
  data: { customerId: customers[0].customer.id, type: "INVOICE_ISSUED", title: "Tagihan November 2026 terbit", body: "Tagihan sudah dibuat dan siap ditagih oleh staf.", link: "/tagihan" },
});

console.log("Seed demo selesai.");
console.log("Admin:", demoAdmin.email, "(password dari env DEMO_ADMIN_PASSWORD)");
await prisma.$disconnect();
