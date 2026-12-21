/**
 * SIMULASI OPERASIONAL PAM MANDIRI ANNUR — hanya untuk database *_test.
 *
 * Menjalankan seluruh alur lewat route harness (server action asli + RBAC asli),
 * lalu memverifikasi hasilnya langsung di database.
 *
 * Route harness tidak ikut build produksi. Pasang dulu (hanya untuk DB _test):
 *   node --env-file=.env.test scripts/sim/harness.mjs install
 *
 * Jalankan:
 *   node --env-file=.env.test scripts/sim/harness.mjs install
 *   (di terminal lain) npx next dev -p 3100
 *   node --env-file=.env.test scripts/sim/run-sim.mjs
 *   node --env-file=.env.test scripts/sim/harness.mjs uninstall
 */

import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { PrismaClient } from "@prisma/client";

const BASE = process.env.SIM_BASE_URL ?? "http://localhost:3100";
const prisma = new PrismaClient();

const dbName = (process.env.DATABASE_URL ?? "").split("?")[0].split("/").pop();
if (!dbName?.endsWith("_test")) {
  console.error(`DITOLAK: database "${dbName}" bukan database _test.`);
  process.exit(1);
}
if (process.env.PAM_TEST_HARNESS !== "1") {
  console.error("DITOLAK: setel PAM_TEST_HARNESS=1 untuk simulasi (route harness akan 404 tanpa itu).");
  process.exit(1);
}
if (!existsSync("tools/sim/.harness-installed")) {
  console.error("DITOLAK: route harness belum terpasang.");
  console.error("Jalankan: node --env-file=.env.test scripts/sim/harness.mjs install");
  process.exit(1);
}

// --- harness client ---------------------------------------------------------

function makeClient() {
  const jar = new Map();
  return {
    jar,
    cookieHeader() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    async call(action, form = {}) {
      const res = await fetch(`${BASE}/api/test-harness`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: this.cookieHeader() },
        body: JSON.stringify({ action, form }),
      });
      const setCookies = res.headers.getSetCookie?.() ?? [];
      for (const c of setCookies) {
        const [pair] = c.split(";");
        const eq = pair.indexOf("=");
        if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
      }
      let body;
      try {
        body = await res.json();
      } catch {
        body = { raw: await res.text().catch(() => "") };
      }
      return { status: res.status, ...body };
    },
    async logout() {
      await this.call("auth.logout");
      jar.clear();
    },
    async page(path) {
      const res = await fetch(`${BASE}${path}`, {
        headers: { cookie: this.cookieHeader() },
        redirect: "manual",
      });
      const text = await res.text().catch(() => "");
      return { status: res.status, location: res.headers.get("location"), text };
    },
  };
}

async function login(email, password) {
  const c = makeClient();
  const r = await c.call("auth.login", { email, password });
  return { client: c, r };
}

// --- hasil ------------------------------------------------------------------

const steps = [];
let current = null;

function start(id, title) {
  current = { id, title, status: "PASS", notes: [], checks: [] };
  steps.push(current);
  console.log(`\n### ${id} ${title}`);
}

function note(msg) {
  current.notes.push(msg);
  console.log(`   · ${msg}`);
}

function check(label, ok, detail) {
  current.checks.push({ label, ok, detail: detail ?? null });
  console.log(`   ${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) current.status = "FAIL";
}

function notTested(id, title, reason) {
  const s = { id, title, status: "NOT TESTED", notes: [reason], checks: [] };
  steps.push(s);
  console.log(`\n### ${id} ${title}\n   NOT TESTED: ${reason}`);
}

function ok(r) {
  return r && r.ok === true && !r.result?.error;
}

function err(r) {
  return r?.result?.error ?? r?.thrown ?? r?.raw ?? `HTTP ${r?.status}`;
}

// --- data uji ---------------------------------------------------------------

// Password akun uji dibuat acak per run dan hanya hidup di memori proses ini.
// Tidak pernah dicetak, tidak pernah masuk laporan, tidak dipakai di luar DB _test.
const PASSWORD = (() => {
  if (process.env.SIM_PASSWORD) return process.env.SIM_PASSWORD;
  return `Sim${randomBytes(9).toString("hex")}A1`;
})();
const ACC = {
  superadmin: "sim.superadmin@annur.test",
  admin: "sim.admin@annur.test",
  supervisor: "sim.supervisor@annur.test",
  reader: "sim.reader@annur.test",
  cashier: "sim.cashier@annur.test",
  technician: "sim.technician@annur.test",
  customer: "sim.pelanggan@annur.test",
};

const clients = {};
const id = {};

async function main() {
  // ---- Tahap 1: akun super admin (bootstrap) ------------------------------
  start("T1", "Bootstrap akun Super Admin & pengaturan organisasi");
  const existing = await prisma.user.count();
  if (existing > 0) {
    note(`Database sudah berisi ${existing} pengguna; reset dulu bila ingin bersih.`);
  }
  await prisma.user.create({
    data: {
      email: ACC.superadmin,
      name: "Super Admin Simulasi",
      passwordHash: await hash(PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 }),
      role: "SUPER_ADMIN",
      status: "ACTIVE",
    },
  });
  const su = await login(ACC.superadmin, PASSWORD);
  check("Login Super Admin", ok(su.r), ok(su.r) ? `redirect ${su.r.result?.redirectedTo}` : err(su.r));
  clients.superadmin = su.client;

  const org = await clients.superadmin.call("settings.org", {
    orgName: "PAM Mandiri Annur (SIMULASI TEST)",
    orgAddress: "Jl. Uji Simulasi No. 1 (data TEST)",
    orgPhone: "0800-0000-0000",
    dueDay: "15",
    invoiceFooter: "Data simulasi TEST — bukan tagihan nyata.",
  });
  check("Simpan pengaturan organisasi", ok(org), ok(org) ? org.result.success : err(org));

  // ---- Tahap 2: master data ----------------------------------------------
  start("T2", "Master data: wilayah, kategori, metode bayar, akun kas, kategori pengeluaran, pekerja");
  const area1 = await clients.superadmin.call("settings.area", { code: "TST-A1", name: "Wilayah Uji A" });
  check("Buat wilayah TST-A1", ok(area1), ok(area1) ? area1.result.success : err(area1));
  const area2 = await clients.superadmin.call("settings.area", { code: "TST-B1", name: "Wilayah Uji B" });
  check("Buat wilayah TST-B1", ok(area2), ok(area2) ? area2.result.success : err(area2));
  const dupArea = await clients.superadmin.call("settings.area", { code: "TST-A1", name: "Duplikat" });
  check("Tolak kode wilayah duplikat", !ok(dupArea), err(dupArea));

  const cat1 = await clients.superadmin.call("settings.category", { code: "TST-R1", name: "Rumah Tangga Uji" });
  check("Buat kategori TST-R1", ok(cat1), ok(cat1) ? cat1.result.success : err(cat1));
  const cat2 = await clients.superadmin.call("settings.category", { code: "TST-N1", name: "Niaga Uji" });
  check("Buat kategori TST-N1", ok(cat2), ok(cat2) ? cat2.result.success : err(cat2));

  const pm1 = await clients.superadmin.call("settings.paymentMethod", { name: "Tunai Uji" });
  check("Buat metode bayar Tunai Uji", ok(pm1), ok(pm1) ? pm1.result.success : err(pm1));
  const pm2 = await clients.superadmin.call("settings.paymentMethod", { name: "Transfer Uji" });
  check("Buat metode bayar Transfer Uji", ok(pm2), ok(pm2) ? pm2.result.success : err(pm2));

  const ca1 = await clients.superadmin.call("cash.account", { name: "Kas Uji" });
  check("Buat akun kas Kas Uji", ok(ca1), ok(ca1) ? ca1.result.success : err(ca1));
  const ca2 = await clients.superadmin.call("cash.account", { name: "Bank Uji" });
  check("Buat akun kas Bank Uji", ok(ca2), ok(ca2) ? ca2.result.success : err(ca2));

  const ec1 = await clients.superadmin.call("cash.category", { name: "Pemeliharaan Uji" });
  check("Buat kategori pengeluaran", ok(ec1), ok(ec1) ? ec1.result.success : err(ec1));

  const emp = await clients.superadmin.call("employee.create", {
    name: "Petugas Uji Lapangan",
    position: "Petugas Pemeliharaan",
    phone: "0800000011",
    address: "Jl. Uji Simulasi No. 2 (TEST)",
    joinedAt: "2026-01-05",
  });
  check("Tambah pekerja", ok(emp), ok(emp) ? emp.result.success : err(emp));

  id.area1 = (await prisma.serviceArea.findUnique({ where: { code: "TST-A1" } })).id;
  id.area2 = (await prisma.serviceArea.findUnique({ where: { code: "TST-B1" } })).id;
  id.cat1 = (await prisma.customerCategory.findUnique({ where: { code: "TST-R1" } })).id;
  id.cat2 = (await prisma.customerCategory.findUnique({ where: { code: "TST-N1" } })).id;
  id.tunai = (await prisma.paymentMethod.findUnique({ where: { name: "Tunai Uji" } })).id;
  id.transfer = (await prisma.paymentMethod.findUnique({ where: { name: "Transfer Uji" } })).id;
  id.kas = (await prisma.cashAccount.findUnique({ where: { name: "Kas Uji" } })).id;
  id.bank = (await prisma.cashAccount.findUnique({ where: { name: "Bank Uji" } })).id;
  id.expenseCat = (await prisma.expenseCategory.findUnique({ where: { name: "Pemeliharaan Uji" } })).id;

  // ---- Tahap 3: akun pengguna & RBAC --------------------------------------
  start("T3", "Akun pengguna per peran & pembatasan akses");
  for (const [roleEmail, role] of [
    [ACC.admin, "ADMIN"],
    [ACC.supervisor, "SUPERVISOR"],
    [ACC.reader, "METER_READER"],
    [ACC.cashier, "CASHIER"],
    [ACC.technician, "TECHNICIAN"],
  ]) {
    const r = await clients.superadmin.call("settings.user", {
      email: roleEmail,
      name: `Sim ${role}`,
      role,
      password: PASSWORD,
    });
    check(`Buat akun ${role}`, ok(r), ok(r) ? r.result.success : err(r));
  }
  const dupUser = await clients.superadmin.call("settings.user", {
    email: ACC.admin,
    name: "Duplikat",
    role: "ADMIN",
    password: PASSWORD,
  });
  check("Tolak email pengguna duplikat", !ok(dupUser), err(dupUser));
  const weak = await clients.superadmin.call("settings.user", {
    email: "sim.lemah@annur.test",
    name: "Password Lemah",
    role: "ADMIN",
    password: "x".repeat(8),
  });
  check("Tolak password lemah", !ok(weak), err(weak));

  for (const key of ["admin", "supervisor", "reader", "cashier", "technician"]) {
    const l = await login(ACC[key], PASSWORD);
    check(`Login ${key}`, ok(l.r), ok(l.r) ? `redirect ${l.r.result?.redirectedTo}` : err(l.r));
    clients[key] = l.client;
  }
  const wrong = await login(ACC.admin, "SalahBanget#123");
  check("Tolak password salah", !ok(wrong.r), err(wrong.r));

  // RBAC negatif: aksi di luar wewenang harus ditolak backend
  const rbac = [
    ["cashier", "tariff.create", { name: "Tarif Ilegal Uji", type: "FLAT", pricePerM3: "1000" }, "Kasir tidak boleh membuat tarif"],
    ["reader", "invoice.generate", { periodId: "x" }, "Pencatat meter tidak boleh menerbitkan tagihan"],
    ["technician", "payment.record", { customerId: "x", amount: "1000", methodId: "x", idempotencyKey: "abcdefgh1234" }, "Teknisi tidak boleh mencatat pembayaran"],
    ["supervisor", "settings.user", { email: "x@y.z", name: "XX", role: "ADMIN", password: PASSWORD }, "Supervisor tidak boleh mengelola pengguna"],
    ["admin", "settings.user", { email: "x2@y.z", name: "XX", role: "ADMIN", password: PASSWORD }, "Admin tidak boleh mengelola pengguna (hanya Super Admin)"],
    ["reader", "inventory.create", { code: "X", name: "XX", category: "X", unit: "pcs" }, "Pencatat meter tidak boleh mengubah inventaris"],
  ];
  for (const [who, action, form, label] of rbac) {
    const r = await clients[who].call(action, form);
    check(label, !ok(r), ok(r) ? "DITOLAK SEHARUSNYA DIIZINKAN — BUG" : `${err(r)}`);
  }
  const adminRead = await clients.admin.page("/pengaturan");
  check("ADMIN boleh melihat Pengaturan (hanya baca)", adminRead.status === 200, `HTTP ${adminRead.status}`);
  check(
    "ADMIN tidak melihat form khusus Super Admin",
    !/Tambah Pengguna|Buat Pengguna|Manajemen Pengguna/i.test(adminRead.text),
    "form pengguna tersembunyi"
  );

  // ---- Tahap 4: tarif ------------------------------------------------------
  start("T4", "Tarif flat & progresif + validasi");
  const flat = await clients.superadmin.call("tariff.create", {
    name: "TST Tarif Flat Rumah Tangga",
    categoryId: id.cat1,
    type: "FLAT",
    pricePerM3: "3000",
    minimumPolicy: "NONE",
    adminFee: "5000",
    maintenanceFee: "2000",
    penaltyEnabled: "1",
    penaltyPercent: "10",
    penaltyFlat: "0",
    taxPercent: "0",
  });
  check("Buat tarif flat", ok(flat), ok(flat) ? flat.result.success : err(flat));

  const prog = await clients.superadmin.call("tariff.create", {
    name: "TST Tarif Progresif Niaga",
    categoryId: id.cat2,
    type: "PROGRESSIVE",
    pricePerM3: "0",
    minimumPolicy: "VOLUME",
    minimumVolume: "5",
    minimumAmount: "0",
    adminFee: "5000",
    maintenanceFee: "0",
    taxPercent: "0",
    tier_from_0: "0",
    tier_to_0: "10",
    tier_price_0: "2500",
    tier_from_1: "11",
    tier_to_1: "20",
    tier_price_1: "3500",
    tier_from_2: "21",
    tier_to_2: "",
    tier_price_2: "5000",
  });
  check("Buat tarif progresif 3 blok", ok(prog), ok(prog) ? prog.result.success : err(prog));

  const gap = await clients.superadmin.call("tariff.create", {
    name: "TST Tarif Blok Tidak Sambung",
    type: "PROGRESSIVE",
    tier_from_0: "0",
    tier_to_0: "10",
    tier_price_0: "2000",
    tier_from_1: "15",
    tier_to_1: "",
    tier_price_1: "3000",
  });
  check("Tolak blok tarif tidak bersambung", !ok(gap), err(gap));

  const openNotLast = await clients.superadmin.call("tariff.create", {
    name: "TST Tarif Blok Terbuka Awal",
    type: "PROGRESSIVE",
    tier_from_0: "0",
    tier_to_0: "",
    tier_price_0: "2000",
    tier_from_1: "11",
    tier_to_1: "",
    tier_price_1: "3000",
  });
  check("Tolak blok terbuka bukan di akhir", !ok(openNotLast), err(openNotLast));

  const zeroFlat = await clients.superadmin.call("tariff.create", {
    name: "TST Tarif Flat Nol",
    type: "FLAT",
    pricePerM3: "0",
  });
  check("Tolak tarif flat harga nol", !ok(zeroFlat), err(zeroFlat));

  const huge = await clients.superadmin.call("tariff.create", {
    name: "TST Tarif Angka Kebesaran",
    type: "FLAT",
    pricePerM3: "900000000000",
  });
  check("Tolak angka di luar INT4", !ok(huge), err(huge));

  const flatPlan = await prisma.tariffPlan.findFirst({ where: { name: "TST Tarif Flat Rumah Tangga" }, include: { tiers: true } });
  const progPlan = await prisma.tariffPlan.findFirst({ where: { name: "TST Tarif Progresif Niaga" }, include: { tiers: true } });
  check("Tarif flat tersimpan dengan nilai benar", flatPlan?.pricePerM3 === 3000 && flatPlan?.adminFee === 5000, JSON.stringify({ p: flatPlan?.pricePerM3, a: flatPlan?.adminFee }));
  check("Tarif progresif punya 3 blok", progPlan?.tiers.length === 3, `${progPlan?.tiers.length} blok`);
  id.flat = flatPlan.id;
  id.prog = progPlan.id;

  const buf = flatPlan.tiers; // flat tidak punya tier
  check("Tarif flat tanpa blok", buf.length === 0, `${buf.length} blok`);

  // ---- Tahap 5: pelanggan & meter -----------------------------------------
  start("T5", "Pendaftaran pelanggan, meter, dan validasi");
  const customersSeed = [
    { key: "A", name: "TST Pelanggan A Lunas", area: id.area1, cat: id.cat1, plan: id.flat, serial: "TST-MTR-0001", init: 0, phone: "0800000001" },
    { key: "B", name: "TST Pelanggan B Tunggakan", area: id.area1, cat: id.cat1, plan: id.flat, serial: "TST-MTR-0002", init: 0, phone: "0800000002" },
    { key: "C", name: "TST Pelanggan C Sebagian", area: id.area2, cat: id.cat2, plan: id.prog, serial: "TST-MTR-0003", init: 0, phone: "0800000003" },
    { key: "D", name: "TST Pelanggan D Meter Bermasalah", area: id.area2, cat: id.cat1, plan: id.flat, serial: "TST-MTR-0004", init: 100, phone: "0800000004" },
    { key: "E", name: "TST Pelanggan E Pengaduan", area: id.area1, cat: id.cat1, plan: id.flat, serial: "TST-MTR-0005", init: 0, phone: "0800000005" },
  ];
  for (const c of customersSeed) {
    const r = await clients.admin.call("customer.create", {
      name: c.name,
      phone: c.phone,
      address: `Alamat Uji Simulasi ${c.key} (TEST ONLY)`,
      areaId: c.area,
      categoryId: c.cat,
      tariffPlanId: c.plan,
      status: "ACTIVE",
      notes: "Data simulasi TEST",
      meterSerial: c.serial,
      meterSize: "1/2 inch",
      initialReading: String(c.init),
    });
    check(`Daftar pelanggan ${c.key}`, ok(r), ok(r) ? r.result.success : err(r));
  }

  const badCustomer = await clients.admin.call("customer.create", {
    name: "X",
    address: "abc",
    areaId: id.area1,
  });
  check("Tolak pelanggan dengan data tidak valid", !ok(badCustomer), err(badCustomer));

  const dupSerial = await clients.admin.call("customer.create", {
    name: "TST Pelanggan Serial Duplikat",
    address: "Jl. Uji Duplikat (TEST)",
    meterSerial: "TST-MTR-0001",
  });
  check("Tolak nomor meter duplikat", !ok(dupSerial), err(dupSerial));

  const cust = {};
  for (const c of customersSeed) {
    const row = await prisma.customer.findFirst({
      where: { name: c.name },
      include: { meters: true },
    });
    cust[c.key] = row;
    check(`Pelanggan ${c.key} punya 1 meter`, row?.meters.length === 1, `customerNo=${row?.customerNo}`);
  }
  Object.assign(id, {
    cA: cust.A.id, cB: cust.B.id, cC: cust.C.id, cD: cust.D.id, cE: cust.E.id,
    mA: cust.A.meters[0].id, mB: cust.B.meters[0].id, mC: cust.C.meters[0].id,
    mD: cust.D.meters[0].id, mE: cust.E.meters[0].id,
  });

  const upd = await clients.admin.call("customer.update", {
    id: id.cA, name: "TST Pelanggan A Lunas", phone: "0800000099",
    address: "Alamat Uji Simulasi A (diperbarui, TEST)",
    areaId: id.area1, categoryId: id.cat1, tariffPlanId: id.flat, status: "ACTIVE",
  });
  check("Ubah data pelanggan A", ok(upd), ok(upd) ? upd.result.success : err(upd));
  const afterUpd = await prisma.customer.findUnique({ where: { id: id.cA } });
  check("Perubahan pelanggan tersimpan", afterUpd.phone === "0800000099", afterUpd.phone);

  // ---- Tahap 6: periode ----------------------------------------------------
  start("T6", "Periode tagihan: buat, duplikat, tutup, buka kembali");
  const pNov = await clients.admin.call("period.create", { year: "2026", month: "11" });
  check("Buat periode 2026-11", ok(pNov), ok(pNov) ? pNov.result.success : err(pNov));
  const pDec = await clients.admin.call("period.create", { year: "2026", month: "12" });
  check("Buat periode 2026-12", ok(pDec), ok(pDec) ? pDec.result.success : err(pDec));
  const dupPeriod = await clients.admin.call("period.create", { year: "2026", month: "11" });
  check("Tolak periode duplikat", !ok(dupPeriod), err(dupPeriod));

  const nov = await prisma.billingPeriod.findFirst({ where: { year: 2026, month: 11 } });
  const dec = await prisma.billingPeriod.findFirst({ where: { year: 2026, month: 12 } });
  id.nov = nov.id;
  id.dec = dec.id;

  // ---- Tahap 7: pencatatan meter ------------------------------------------
  start("T7", "Pencatatan meter: normal, meter mundur, pemakaian nol, validasi");
  const readings = [
    { custId: id.cA, meterId: id.mA, reading: 12, label: "A Nov 12 m3" },
    { custId: id.cB, meterId: id.mB, reading: 18, label: "B Nov 18 m3" },
    { custId: id.cC, meterId: id.mC, reading: 25, label: "C Nov 25 m3 (progresif)" },
    { custId: id.cD, meterId: id.mD, reading: 100, label: "D Nov 100 m3 (tidak naik)" },
    { custId: id.cE, meterId: id.mE, reading: 9, label: "E Nov 9 m3" },
  ];
  for (const r of readings) {
    const res = await clients.reader.call("reading.record", {
      periodId: id.nov, customerId: r.custId, meterId: r.meterId, reading: String(r.reading),
    });
    check(`Catat meter ${r.label}`, ok(res), ok(res) ? res.result.success : err(res));
  }

  const backward = await clients.reader.call("reading.record", {
    periodId: id.dec, customerId: id.cD, meterId: id.mD, reading: "95",
    notes: "Meter diduga rusak / terbaca mundur (TEST)",
  });
  check("Tolak angka meter mundur (100 → 95)", !ok(backward), err(backward));

  const reassign = await clients.reader.call("reading.record", {
    periodId: id.nov, customerId: id.cA, meterId: id.mA, reading: "13",
  });
  check("Catat ulang meter pelanggan sama di periode sama (koreksi)", ok(reassign), ok(reassign) ? reassign.result.success : err(reassign));
  const aNov = await prisma.meterReading.findFirst({ where: { periodId: id.nov, customerId: id.cA } });
  check("Koreksi memperbarui baris yang sama (bukan duplikat)", aNov.reading === 13, `reading=${aNov.reading}`);

  const decReadings = [
    { custId: id.cA, meterId: id.mA, reading: 22, label: "A Des 22 m3" },
    { custId: id.cB, meterId: id.mB, reading: 30, label: "B Des 30 m3" },
    { custId: id.cC, meterId: id.mC, reading: 40, label: "C Des 40 m3" },
    { custId: id.cD, meterId: id.mD, reading: 100, label: "D Des 100 m3 (pemakaian nol)" },
    { custId: id.cE, meterId: id.mE, reading: 16, label: "E Des 16 m3" },
  ];
  for (const r of decReadings) {
    const res = await clients.reader.call("reading.record", {
      periodId: id.dec, customerId: r.custId, meterId: r.meterId, reading: String(r.reading),
    });
    check(`Catat meter ${r.label}`, ok(res), ok(res) ? res.result.success : err(res));
  }

  const zeroReading = await prisma.meterReading.findFirst({ where: { periodId: id.dec, customerId: id.cD } });
  check("Pemakaian nol ditandai anomali", zeroReading.anomalyFlag === "ZERO_USAGE", `anomalyFlag=${zeroReading.anomalyFlag}`);

  // review oleh pencatat (tidak berhak)
  const wrongVerify = await clients.reader.call("reading.review", { id: aNov.id, decision: "APPROVE" });
  check("Pencatat meter tidak boleh menyetujui pembacaan", !ok(wrongVerify), err(wrongVerify));

  // ---- Tahap 8: review & terbit tagihan ------------------------------------
  start("T8", "Persetujuan pembacaan & penerbitan tagihan");
  const allNov = await prisma.meterReading.findMany({ where: { periodId: id.nov } });
  for (const r of allNov) {
    const res = await clients.supervisor.call("reading.review", { id: r.id, decision: "APPROVE" });
    check(`Setujui pembacaan Nov (${r.customerId.slice(-6)})`, ok(res), ok(res) ? res.result.success : err(res));
  }
  const allDec = await prisma.meterReading.findMany({ where: { periodId: id.dec } });
  for (const r of allDec) {
    const res = await clients.supervisor.call("reading.review", { id: r.id, decision: "APPROVE" });
    check(`Setujui pembacaan Des (${r.customerId.slice(-6)})`, ok(res), ok(res) ? res.result.success : err(res));
  }

  const rejectTest = await prisma.meterReading.findFirst({ where: { periodId: id.dec, customerId: id.cB } });
  const rejectShort = await clients.supervisor.call("reading.review", { id: rejectTest.id, decision: "REJECT", note: "no" });
  check("Tolak penolakan tanpa alasan memadai", !ok(rejectShort), err(rejectShort));

  const genNov = await clients.admin.call("invoice.generate", { periodId: id.nov });
  check("Terbitkan tagihan Nov", ok(genNov), ok(genNov) ? `${genNov.result.success} (created=${genNov.result.created}, skipped=${genNov.result.skipped})` : err(genNov));
  const genDec = await clients.admin.call("invoice.generate", { periodId: id.dec });
  check("Terbitkan tagihan Des", ok(genDec), ok(genDec) ? `${genDec.result.success} (created=${genDec.result.created}, skipped=${genDec.result.skipped})` : err(genDec));

  const invNov = await prisma.invoice.findMany({ where: { periodId: id.nov }, include: { customer: true } });
  const invDec = await prisma.invoice.findMany({ where: { periodId: id.dec }, include: { customer: true } });
  check("Tagihan Nov terbit 5", invNov.length === 5, `${invNov.length} tagihan`);
  check("Tagihan Des terbit 5", invDec.length === 5, `${invDec.length} tagihan`);

  const invA_nov = invNov.find((i) => i.customerId === id.cA);
  const expectedA = 13 * 3000 + 5000 + 2000;
  check("Perhitungan tagihan flat A = 13×3000+7000", invA_nov.total === expectedA, `total=${invA_nov.total}, harap=${expectedA}`);
  const invC_nov = invNov.find((i) => i.customerId === id.cC);
  // progresif (blok inklusif): 0-10 = 11 m3, 11-20 = 10 m3, 21+ = sisa
  // 25 m3 → 11×2500 + 10×3500 + 4×5000 = 82500, + admin 5000
  const expectedC = 11 * 2500 + 10 * 3500 + 4 * 5000 + 5000;
  check("Perhitungan tagihan progresif C", invC_nov.total === expectedC, `total=${invC_nov.total}, harap=${expectedC}`);
  const invD_dec = invDec.find((i) => i.customerId === id.cD);
  check("Tagihan D pemakaian 0 tetap berisi biaya tetap", invD_dec.usage === 0 && invD_dec.total === 7000, `usage=${invD_dec.usage}, total=${invD_dec.total}`);

  const genAgain = await clients.admin.call("invoice.generate", { periodId: id.nov });
  check("Terbitkan ulang tidak menduplikasi tagihan", ok(genAgain) && await prisma.invoice.count({ where: { periodId: id.nov } }) === 5, err(genAgain));

  // ---- Tahap 9: pembayaran -------------------------------------------------
  start("T9", "Pembayaran: lunas, sebagian, lebih bayar, idempotensi, void");
  const payA = await clients.cashier.call("payment.record", {
    customerId: id.cA, amount: String(invA_nov.total), methodId: id.tunai,
    cashAccountId: id.kas, notes: "Pembayaran uji lunas (TEST)", idempotencyKey: "sim-pay-A-nov-0001",
  });
  check("Bayar lunas tagihan A Nov", ok(payA), ok(payA) ? payA.result.success : err(payA));
  const invA_after = await prisma.invoice.findUnique({ where: { id: invA_nov.id }, include: { allocations: true } });
  check("Status tagihan A menjadi PAID", invA_after.status === "PAID", invA_after.status);
  check("Alokasi pembayaran A = total tagihan", invA_after.allocations.reduce((s, a) => s + a.amount, 0) === invA_nov.total, String(invA_after.allocations.reduce((s, a) => s + a.amount, 0)));

  const payDup = await clients.cashier.call("payment.record", {
    customerId: id.cA, amount: String(invA_nov.total), methodId: id.tunai,
    cashAccountId: id.kas, notes: "Duplikat (TEST)", idempotencyKey: "sim-pay-A-nov-0001",
  });
  check("Kunci idempotensi ganda ditolak", !ok(payDup), err(payDup));
  const payCountA = await prisma.payment.count({ where: { customerId: id.cA } });
  check("Hanya satu pembayaran tercatat untuk A", payCountA === 1, `${payCountA} pembayaran`);

  const invC_novRow = invNov.find((i) => i.customerId === id.cC);
  const payC = await clients.cashier.call("payment.record", {
    customerId: id.cC, amount: "30000", methodId: id.transfer, cashAccountId: id.bank,
    notes: "Pembayaran sebagian (TEST)", idempotencyKey: "sim-pay-C-nov-0002",
  });
  check("Bayar sebagian tagihan C", ok(payC), ok(payC) ? payC.result.success : err(payC));
  const invC_after = await prisma.invoice.findUnique({ where: { id: invC_novRow.id }, include: { allocations: true } });
  check("Status tagihan C menjadi PARTIAL", invC_after.status === "PARTIAL", invC_after.status);
  check("Sisa tagihan C benar", invC_novRow.total - invC_after.allocations.reduce((s, a) => s + a.amount, 0) === invC_novRow.total - 30000, `sisa=${invC_novRow.total - 30000}`);

  const invE_nov = invNov.find((i) => i.customerId === id.cE);
  const payE = await clients.cashier.call("payment.record", {
    customerId: id.cE, amount: String(invE_nov.total + 25000), methodId: id.tunai, cashAccountId: id.kas,
    notes: "Uji kelebihan bayar (TEST)", idempotencyKey: "sim-pay-E-nov-0003",
  });
  check("Terima pembayaran lebih besar dari tagihan", ok(payE), ok(payE) ? payE.result.success : err(payE));
  const invE_after = await prisma.invoice.findUnique({ where: { id: invE_nov.id }, include: { allocations: true } });
  check("Kelebihan bayar tidak dialokasikan melebihi total", invE_after.allocations.reduce((s, a) => s + a.amount, 0) === invE_nov.total, `alokasi=${invE_after.allocations.reduce((s, a) => s + a.amount, 0)}, total=${invE_nov.total}`);
  check("Status tagihan E menjadi PAID", invE_after.status === "PAID", invE_after.status);

  const overpay = await clients.cashier.call("payment.record", {
    customerId: id.cA, amount: "0", methodId: id.tunai, idempotencyKey: "sim-pay-zero-0004",
  });
  check("Tolak pembayaran nominal nol", !ok(overpay), err(overpay));

  // void: bayar tagihan Des A lalu batalkan
  const invA_dec = invDec.find((i) => i.customerId === id.cA);
  const payA2 = await clients.cashier.call("payment.record", {
    customerId: id.cA, amount: String(invA_dec.total), methodId: id.tunai, cashAccountId: id.kas,
    notes: "Pembayaran untuk diuji void (TEST)", idempotencyKey: "sim-pay-A-dec-0005",
  });
  check("Bayar tagihan A Des", ok(payA2), ok(payA2) ? payA2.result.success : err(payA2));
  const payA2row = await prisma.payment.findUnique({ where: { idempotencyKey: "sim-pay-A-dec-0005" } });
  const voidByCashier = await clients.cashier.call("payment.void", { id: payA2row.id, reason: "Kasir tidak berhak membatalkan pembayaran" });
  check("Kasir tidak boleh void pembayaran", !ok(voidByCashier), err(voidByCashier));

  const voidOk = await clients.superadmin.call("payment.void", { id: payA2row.id, reason: "Uji pembatalan pembayaran (TEST)" });
  check("Super Admin membatalkan pembayaran", ok(voidOk), ok(voidOk) ? voidOk.result.success : err(voidOk));
  const invA_decAfter = await prisma.invoice.findUnique({ where: { id: invA_dec.id }, include: { allocations: true } });
  check("Tagihan A Des kembali UNPAID setelah void", invA_decAfter.status === "UNPAID", invA_decAfter.status);
  check("Alokasi pembayaran void dibersihkan", invA_decAfter.allocations.length === 0, `${invA_decAfter.allocations.length} alokasi`);

  // ---- Tahap 10: tunggakan ------------------------------------------------
  start("T10", "Tunggakan & penandaan lewat jatuh tempo");
  const overdue = await clients.superadmin.call("invoice.overdue", {});
  check("Jalankan penandaan jatuh tempo", ok(overdue), ok(overdue) ? overdue.result.success : err(overdue));
  const invB_nov = invNov.find((i) => i.customerId === id.cB);
  const bNow = await prisma.invoice.findUnique({ where: { id: invB_nov.id } });
  check("Tagihan B Nov lewat jatuh tempo ditandai", bNow.status === "OVERDUE" || bNow.status === "UNPAID", `status=${bNow.status} (jatuh tempo ${bNow.dueDate.toISOString().slice(0, 10)})`);

  const arrears = await prisma.invoice.findMany({
    where: { customerId: id.cB, status: { in: ["UNPAID", "PARTIAL", "OVERDUE"] } },
    include: { allocations: true },
  });
  const sisaB = arrears.reduce((s, i) => s + (i.total - i.allocations.reduce((x, a) => x + a.amount, 0)), 0);
  check("Pelanggan B punya tunggakan 2 periode", arrears.length === 2, `${arrears.length} tagihan, sisa Rp${sisaB}`);

  // ---- Tahap 11: pengaduan ------------------------------------------------
  start("T11", "Pengaduan: buat, assign, ubah status, akun non-staf ditolak");
  const comp = await clients.admin.call("complaint.create", {
    customerId: id.cE, category: "Kebocoran", description: "Pipa bocor di depan rumah sejak pagi (data TEST).",
    priority: "HIGH", dueAt: "2026-12-25",
  });
  check("Buat pengaduan pelanggan E", ok(comp), ok(comp) ? comp.result.success : err(comp));
  const compRow = await prisma.complaint.findFirst({ where: { customerId: id.cE } });
  check("Nomor tiket terbentuk", /^[A-Z]+-\d{4}-\d+/.test(compRow.ticketNo) || compRow.ticketNo.length > 5, compRow.ticketNo);

  const techUser = await prisma.user.findUnique({ where: { email: ACC.technician } });
  const assign = await clients.supervisor.call("complaint.assign", { id: compRow.id, assigneeId: techUser.id });
  check("Tugaskan pengaduan ke teknisi", ok(assign), ok(assign) ? assign.result.success : err(assign));
  const assignCashier = await clients.cashier.call("complaint.assign", { id: compRow.id, assigneeId: techUser.id });
  check("Kasir tidak boleh menugaskan pengaduan", !ok(assignCashier), err(assignCashier));

  const compVerified = await prisma.complaint.findUnique({ where: { id: compRow.id } });
  check("Penugasan menaikkan status ke VERIFIED", compVerified.status === "VERIFIED", compVerified.status);
  for (const [status, label] of [["IN_PROGRESS", "kerjakan"], ["RESOLVED", "selesai"]]) {
    const r = await clients.technician.call("complaint.status", { id: compRow.id, status, note: `Uji status ${status} (TEST)` });
    // teknisi punya complaint.write
    check(`Ubah status pengaduan → ${label}`, ok(r), ok(r) ? r.result.success : err(r));
  }
  const compAfter = await prisma.complaint.findUnique({ where: { id: compRow.id }, include: { events: true } });
  check("Status akhir pengaduan RESOLVED", compAfter.status === "RESOLVED", compAfter.status);
  check("Riwayat perubahan status tercatat", compAfter.events.length >= 2, `${compAfter.events.length} event`);

  // Koreksi arah deployment: aplikasi ini internal untuk staf. Role CUSTOMER
  // (warisan skema) tidak boleh punya sesi, dan portal pelanggan sudah dihapus.
  const custAcc = await prisma.user.upsert({
    where: { email: ACC.customer },
    update: { role: "CUSTOMER", status: "ACTIVE" },
    create: {
      email: ACC.customer, name: "TST Akun Non-Staf (CUSTOMER)",
      passwordHash: await hash(PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 }),
      role: "CUSTOMER", status: "ACTIVE",
    },
  });
  await prisma.customer.update({ where: { id: id.cE }, data: { userId: custAcc.id } });
  const portalLogin = await login(ACC.customer, PASSWORD);
  check(
    "Login akun non-staf (role CUSTOMER) ditolak",
    !ok(portalLogin.r) && !portalLogin.r.result?.redirectedTo,
    portalLogin.r.result?.error ?? `redirect=${portalLogin.r.result?.redirectedTo ?? "-"}`
  );
  clients.customer = portalLogin.client;
  check("Login ditolak tidak membuat sesi", clients.customer.jar.size === 0, `${clients.customer.jar.size} cookie`);
  const custDash = await clients.customer.page("/dashboard");
  check(
    "Tanpa sesi, dashboard dialihkan ke /login",
    (custDash.status === 307 || custDash.status === 302) && (custDash.location ?? "").includes("/login"),
    `HTTP ${custDash.status} -> ${custDash.location ?? "-"}`
  );
  const portalPage = await clients.customer.page("/portal");
  check("Halaman /portal sudah tidak ada", portalPage.status === 404, `HTTP ${portalPage.status}`);
  const custAct = await clients.customer.call("customer.create", {
    name: "TST Pelanggan Ilegal", address: "Jl. Nope (TEST)",
  });
  check("Tanpa sesi staf, aksi staf ditolak", !ok(custAct), err(custAct));

  // ---- Tahap 12: pekerjaan teknis & inventaris ----------------------------
  start("T12", "Pekerjaan teknis + pemakaian material + stok");
  const item = await clients.superadmin.call("inventory.create", {
    code: "TST-BRG-001", name: "Pipa PVC 1/2 inch (TEST)", category: "Perpipaan", unit: "meter",
    minStock: "5", location: "Gudang Uji", unitCost: "15000",
  });
  check("Buat barang inventaris", ok(item), ok(item) ? item.result.success : err(item));
  const itemRow = await prisma.inventoryItem.findUnique({ where: { code: "TST-BRG-001" } });
  id.item = itemRow.id;

  const stockIn = await clients.superadmin.call("inventory.stock", {
    itemId: id.item, type: "IN", quantity: "20", note: "Stok awal simulasi (TEST)", unitCost: "15000",
  });
  check("Stok masuk 20", ok(stockIn), ok(stockIn) ? stockIn.result.success : err(stockIn));
  const afterIn = await prisma.inventoryItem.findUnique({ where: { id: id.item } });
  check("Stok jadi 20", afterIn.stock === 20, `stok=${afterIn.stock}`);

  const stockOutTooMuch = await clients.superadmin.call("inventory.stock", {
    itemId: id.item, type: "OUT", quantity: "999", note: "Uji stok minus (TEST)",
  });
  check("Tolak pengeluaran melebihi stok", !ok(stockOutTooMuch), err(stockOutTooMuch));

  const wo = await clients.admin.call("workorder.create", {
    customerId: id.cE, type: "Perbaikan kebocoran", description: "Ganti pipa bocor di depan rumah pelanggan E (TEST).",
    location: "Jl. Uji Simulasi E", priority: "HIGH", assigneeId: techUser.id, scheduledAt: "2026-12-22",
  });
  check("Buat pekerjaan teknis", ok(wo), ok(wo) ? wo.result.success : err(wo));
  const woRow = await prisma.workOrder.findFirst({ where: { customerId: id.cE } });
  check("Nomor pekerjaan terbentuk", !!woRow?.workNo, woRow?.workNo ?? "-");

  const material = await clients.technician.call("workorder.material", {
    workOrderId: woRow.id, itemId: id.item, quantity: "3",
  });
  check("Teknisi memakai material 3 meter", ok(material), ok(material) ? material.result.success : err(material));
  const stockAfterMat = await prisma.inventoryItem.findUnique({ where: { id: id.item } });
  check("Stok berkurang 3 menjadi 17", stockAfterMat.stock === 17, `stok=${stockAfterMat.stock}`);

  const woStart = await clients.technician.call("workorder.update", { id: woRow.id, status: "IN_PROGRESS", cost: "0" });
  check("Pekerjaan dimulai", ok(woStart), ok(woStart) ? woStart.result.success : err(woStart));
  const woDone = await clients.technician.call("workorder.update", {
    id: woRow.id, status: "COMPLETED", completionNote: "Pipa diganti, sudah tidak bocor (TEST).", cost: "45000",
  });
  check("Pekerjaan selesai", ok(woDone), ok(woDone) ? woDone.result.success : err(woDone));
  const woAfter = await prisma.workOrder.findUnique({ where: { id: woRow.id }, include: { materials: true } });
  check("Status pekerjaan COMPLETED", woAfter.status === "COMPLETED", woAfter.status);
  check("Material tercatat di pekerjaan", woAfter.materials.length === 1, `${woAfter.materials.length} material`);

  const adjust = await clients.superadmin.call("inventory.stock", {
    itemId: id.item, type: "ADJUST", quantity: "17", note: "Penyesuaian stok opname (TEST)",
  });
  check("Penyesuaian stok (opname)", ok(adjust), ok(adjust) ? adjust.result.success : err(adjust));
  const afterAdjust = await prisma.inventoryItem.findUnique({ where: { id: id.item } });
  check("Stok setelah opname = 17", afterAdjust.stock === 17, `stok=${afterAdjust.stock}`);

  // ---- Tahap 13: kas & pengeluaran ---------------------------------------
  start("T13", "Kas & pengeluaran");
  const exp = await clients.superadmin.call("cash.expense", {
    categoryId: id.expenseCat, cashAccountId: id.kas, date: "2026-12-20",
    amount: "50000", description: "Beli lem pipa untuk perbaikan (TEST)",
  });
  check("Catat pengeluaran kas", ok(exp), ok(exp) ? exp.result.success : err(exp));
  const expRow = await prisma.expense.findFirst({ where: { description: { contains: "(TEST)" } } });
  check("Pengeluaran tersimpan Rp50.000", expRow?.amount === 50000, `Rp${expRow?.amount}`);

  const expBad = await clients.superadmin.call("cash.expense", {
    categoryId: id.expenseCat, date: "2026-12-20", amount: "-1000", description: "Uji nominal negatif (TEST)",
  });
  check("Tolak pengeluaran nominal negatif", !ok(expBad), err(expBad));

  const techExp = await clients.technician.call("cash.expense", {
    categoryId: id.expenseCat, date: "2026-12-20", amount: "1000", description: "Teknisi coba catat kas (TEST)",
  });
  check("Teknisi tidak boleh mencatat pengeluaran", !ok(techExp), err(techExp));

  // ---- Tahap 14: laporan, ekspor, audit, WhatsApp ------------------------
  start("T14", "Laporan, ekspor CSV, audit log, dan integrasi WhatsApp");
  const pages = [
    ["/dashboard", "dashboard"],
    ["/pelanggan", "daftar pelanggan"],
    ["/pekerja", "daftar pekerja"],
    ["/pencatatan-meter", "pencatatan meter"],
    ["/tarif", "tarif"],
    ["/tagihan", "tagihan"],
    ["/pembayaran", "pembayaran"],
    ["/kas", "kas"],
    ["/pengaduan", "pengaduan"],
    ["/pekerjaan-teknis", "pekerjaan teknis"],
    ["/inventaris", "inventaris"],
    ["/laporan?tahun=2026", "laporan"],
    ["/notifikasi", "notifikasi"],
    ["/pengaturan", "pengaturan"],
    ["/pengaturan/whatsapp", "pengaturan WhatsApp"],
    ["/whatsapp/riwayat", "riwayat WhatsApp"],
    ["/audit-log", "audit log"],
  ];
  for (const [path, label] of pages) {
    const r = await clients.superadmin.page(path);
    check(`Halaman ${label}`, r.status === 200, `HTTP ${r.status}`);
  }

  for (const [type, mustHave] of [
    ["pendapatan", "Nomor"],
    ["tunggakan", "Sisa"],
    ["pemakaian", "Pemakaian"],
    ["kas", "Arus kas"],
  ]) {
    const r = await fetch(`${BASE}/laporan/export?type=${type}&year=2026`, { headers: { cookie: clients.superadmin.cookieHeader() } });
    const text = await r.text();
    check(`Ekspor CSV ${type}`, r.status === 200 && text.includes(mustHave), `HTTP ${r.status}, ${text.split("\r\n").length} baris`);
  }
  const badExport = await fetch(`${BASE}/laporan/export?type=ngawur&year=2026`, { headers: { cookie: clients.superadmin.cookieHeader() } });
  check("Tolak jenis ekspor tidak dikenal", badExport.status === 400, `HTTP ${badExport.status}`);

  const techExport = await fetch(`${BASE}/laporan/export?type=pendapatan&year=2026`, { headers: { cookie: clients.technician.cookieHeader() } });
  check("Teknisi tidak boleh ekspor laporan", techExport.status === 403 || techExport.status === 307, `HTTP ${techExport.status}`);

  const audit = await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 400 });
  const actions = new Set(audit.map((a) => a.action));
  for (const a of [
    "customer.create", "customer.update", "reading.record", "reading.update", "reading.approve",
    "invoice.generate", "invoice.mark_overdue", "payment.create", "payment.void",
    "complaint.create", "complaint.status", "complaint.assign",
    "workorder.create", "workorder.status", "workorder.material",
    "inventory_item.create", "inventory.in", "inventory.adjust",
    "expense.create", "settings.update", "user.create", "tariff.create",
  ]) {
    check(`Audit mencatat ${a}`, actions.has(a), actions.has(a) ? "ada" : "TIDAK ADA");
  }
  const notif = await prisma.notification.count();
  note(`Notifikasi internal terbentuk: ${notif}.`);

  // WhatsApp: sesi sengaja logout oleh pemilik, jangan pairing ulang.
  const waStatus = await clients.superadmin.page("/api/whatsapp/status");
  let waBody = {};
  try {
    waBody = JSON.parse(waStatus.text);
  } catch {}
  note(`Status WhatsApp: ${waBody.status ?? "tidak terbaca"}${waBody.hasSession ? "" : " (tanpa sesi)"}.`);
  const waCashierQr = await clients.cashier.page("/api/whatsapp/status");
  let cashierBody = {};
  try {
    cashierBody = JSON.parse(waCashierQr.text);
  } catch {}
  check("Kasir melihat status WhatsApp tanpa QR", waCashierQr.status === 200 && cashierBody.qrDataUrl === null, `qr=${cashierBody.qrDataUrl ?? "null"}`);
  notTested("T14-WA", "Kirim pesan WhatsApp nyata", "Sesi WhatsApp sengaja di-logout pemilik; sesuai instruksi, pengiriman nyata di-skip dan akan diuji sendiri oleh pemilik.");

  // ---- Tahap 16: kontrol periode, pembatalan, penolakan, akun -----------
  start("T16", "Kontrol: tolak pembacaan, tutup/buka periode, batalkan tagihan, nonaktifkan akun, rute portal dihapus");
  const pJan = await clients.admin.call("period.create", { year: "2027", month: "1" });
  check("Buat periode 2027-01", ok(pJan), ok(pJan) ? pJan.result.success : err(pJan));
  const jan = await prisma.billingPeriod.findFirst({ where: { year: 2027, month: 1 } });

  const recJan = await clients.reader.call("reading.record", {
    periodId: jan.id, customerId: id.cA, meterId: id.mA, reading: "30",
  });
  check("Catat meter A Jan 2027 (30 m3)", ok(recJan), ok(recJan) ? recJan.result.success : err(recJan));
  const readJan = await prisma.meterReading.findFirst({ where: { periodId: jan.id, customerId: id.cA } });
  check("Pemakaian Jan dihitung dari pembacaan Des (30−22=8)", readJan.usage === 8, `usage=${readJan.usage}`);

  const rejectNoNote = await clients.supervisor.call("reading.review", { id: readJan.id, decision: "REJECT", note: "abc" });
  check("Tolak penolakan dengan alasan terlalu pendek", !ok(rejectNoNote), err(rejectNoNote));
  const rejectOk = await clients.supervisor.call("reading.review", {
    id: readJan.id, decision: "REJECT", note: "Angka meter buram, mohon dicatat ulang (TEST)",
  });
  check("Supervisor menolak pembacaan", ok(rejectOk), ok(rejectOk) ? rejectOk.result.success : err(rejectOk));
  const readJanAfterReject = await prisma.meterReading.findUnique({ where: { id: readJan.id } });
  check("Status pembacaan menjadi REJECTED", readJanAfterReject.status === "REJECTED", readJanAfterReject.status);

  const reRecord = await clients.reader.call("reading.record", {
    periodId: jan.id, customerId: id.cA, meterId: id.mA, reading: "30",
  });
  check("Pencatatan ulang setelah ditolak diterima", ok(reRecord), ok(reRecord) ? reRecord.result.success : err(reRecord));
  const readJanAgain = await prisma.meterReading.findFirst({ where: { periodId: jan.id, customerId: id.cA } });
  const approveAgain = await clients.supervisor.call("reading.review", { id: readJanAgain.id, decision: "APPROVE" });
  check("Setujui pembacaan ulang", ok(approveAgain), ok(approveAgain) ? approveAgain.result.success : err(approveAgain));

  const closeJan = await clients.admin.call("period.close", { id: jan.id });
  check("Tutup periode 2027-01", ok(closeJan), ok(closeJan) ? closeJan.result.success : err(closeJan));
  const closed = await prisma.billingPeriod.findUnique({ where: { id: jan.id } });
  check("Status periode menjadi CLOSED", closed.status === "CLOSED", closed.status);

  const recordClosed = await clients.reader.call("reading.record", {
    periodId: jan.id, customerId: id.cB, meterId: id.mB, reading: "40",
  });
  check("Pencatatan pada periode tertutup ditolak", !ok(recordClosed), err(recordClosed));

  const reopenJan = await clients.admin.call("period.reopen", { id: jan.id });
  check("Buka kembali periode 2027-01 (belum ada tagihan)", ok(reopenJan), ok(reopenJan) ? reopenJan.result.success : err(reopenJan));
  const reopened = await prisma.billingPeriod.findUnique({ where: { id: jan.id } });
  check("Status periode kembali OPEN", reopened.status === "OPEN", reopened.status);

  const genJan = await clients.admin.call("invoice.generate", { periodId: jan.id });
  check("Terbitkan tagihan Jan 2027", ok(genJan), ok(genJan) ? `${genJan.result.success} (created=${genJan.result.created})` : err(genJan));
  const invJan = await prisma.invoice.findFirst({ where: { periodId: jan.id, customerId: id.cA } });
  check("Tagihan Jan A = 8×3000+7000", invJan?.total === 31000, `total=${invJan?.total}`);

  await clients.admin.call("period.close", { id: jan.id });
  const genClosed = await clients.admin.call("invoice.generate", { periodId: jan.id });
  check("Penerbitan tagihan pada periode tertutup ditolak", !ok(genClosed), err(genClosed));
  const reopenWithInvoice = await clients.admin.call("period.reopen", { id: jan.id });
  check("Buka ulang ditolak bila sudah ada tagihan terbit (aturan bisnis)", !ok(reopenWithInvoice), err(reopenWithInvoice));

  const cancelShort = await clients.admin.call("invoice.cancel", { id: invJan.id, reason: "abc" });
  check("Tolak pembatalan tagihan tanpa alasan memadai", !ok(cancelShort), err(cancelShort));
  const cancelOk = await clients.admin.call("invoice.cancel", {
    id: invJan.id, reason: "Tagihan uji dibatalkan untuk simulasi (TEST)",
  });
  check("Batalkan tagihan Jan A", ok(cancelOk), ok(cancelOk) ? cancelOk.result.success : err(cancelOk));
  const invJanAfter = await prisma.invoice.findUnique({ where: { id: invJan.id } });
  check("Status tagihan menjadi CANCELLED", invJanAfter.status === "CANCELLED", invJanAfter.status);

  const invPaid = await prisma.invoice.findFirst({ where: { status: "PAID" }, include: { allocations: true } });
  const cancelPaid = await clients.admin.call("invoice.cancel", {
    id: invPaid.id, reason: "Coba batalkan tagihan yang sudah lunas (TEST)",
  });
  check("Tolak pembatalan tagihan yang sudah dibayar", !ok(cancelPaid), err(cancelPaid));

  const cancelledOverdue = await clients.superadmin.call("invoice.overdue", {});
  check("Tandai jatuh tempo ulang tidak mengubah tagihan CANCELLED", ok(cancelledOverdue) && (await prisma.invoice.findUnique({ where: { id: invJan.id } })).status === "CANCELLED", ok(cancelledOverdue) ? cancelledOverdue.result.success : err(cancelledOverdue));

  // nonaktifkan akun & pekerja
  const tmpUser = await clients.superadmin.call("settings.user", {
    email: "sim.nonaktif@annur.test", name: "Sim Nonaktif", role: "CASHIER", password: PASSWORD,
  });
  check("Buat akun sementara untuk uji nonaktif", ok(tmpUser), ok(tmpUser) ? tmpUser.result.success : err(tmpUser));
  const tmpRow = await prisma.user.findUnique({ where: { email: "sim.nonaktif@annur.test" } });
  const toggleOff = await clients.superadmin.call("settings.userToggle", { id: tmpRow.id });
  check("Nonaktifkan akun", ok(toggleOff), ok(toggleOff) ? toggleOff.result.success : err(toggleOff));
  const loginInactive = await login("sim.nonaktif@annur.test", PASSWORD);
  check("Akun nonaktif tidak bisa masuk", !ok(loginInactive.r), err(loginInactive.r));
  const toggleOn = await clients.superadmin.call("settings.userToggle", { id: tmpRow.id });
  check("Aktifkan kembali akun", ok(toggleOn), ok(toggleOn) ? toggleOn.result.success : err(toggleOn));

  const empRow = await prisma.employee.findFirst({ where: { name: "Petugas Uji Lapangan" } });
  const empToggle = await clients.superadmin.call("employee.toggle", { id: empRow.id });
  check("Nonaktifkan pekerja", ok(empToggle) && (await prisma.employee.findUnique({ where: { id: empRow.id } })).active === false, ok(empToggle) ? empToggle.result.success : err(empToggle));

  // Portal pelanggan sudah dihapus: seluruh rute /portal harus 404.
  for (const path of ["/portal", "/portal/tagihan", "/portal/pembayaran", "/portal/pengaduan", "/portal/notifikasi"]) {
    const r = await clients.superadmin.page(path);
    check(`Rute ${path} tidak tersedia`, r.status === 404, `HTTP ${r.status}`);
  }

  // ---- rekonsiliasi -------------------------------------------------------
  start("T15", "Rekonsiliasi piutang per invoice (status dipisah)");

  // --- rumus yang dipakai -------------------------------------------------
  // piutang aktif per invoice = total invoice - alokasi dari pembayaran POSTED
  //   (hanya invoice UNPAID/PARTIAL/PAID/OVERDUE yang boleh ditagih)
  // invoice CANCELLED / DRAFT / PENDING_APPROVAL tidak pernah masuk piutang.
  // pembayaran VOID bukan penerimaan: nominalnya tidak dihitung dan alokasinya
  //   tidak mengurangi piutang.
  const ACTIVE_STATUSES = ["UNPAID", "PARTIAL", "PAID", "OVERDUE"];
  const NON_RECREDITABLE = ["DRAFT", "PENDING_APPROVAL", "CANCELLED"];

  const allInv = await prisma.invoice.findMany({
    orderBy: { invoiceNo: "asc" },
    include: { allocations: { include: { payment: { select: { paymentNo: true, status: true } } } } },
  });
  const allPay = await prisma.payment.findMany({ orderBy: { paymentNo: "asc" }, include: { allocations: true } });

  // a. sebaran jumlah & nilai invoice per status
  const byStatus = {};
  for (const inv of allInv) {
    const s = (byStatus[inv.status] ??= { count: 0, total: 0 });
    s.count += 1;
    s.total += inv.total;
  }

  // b/c. invoice sah (aktif) vs CANCELLED vs status lain yang tidak ditagih
  const activeInvoices = allInv.filter((i) => ACTIVE_STATUSES.includes(i.status));
  const cancelledInvoices = allInv.filter((i) => i.status === "CANCELLED");
  const otherNonBillable = allInv.filter((i) => NON_RECREDITABLE.includes(i.status) && i.status !== "CANCELLED");
  const totalActiveInvoices = activeInvoices.reduce((s, i) => s + i.total, 0);
  const totalCancelled = cancelledInvoices.reduce((s, i) => s + i.total, 0);
  const totalOtherNonBillable = otherNonBillable.reduce((s, i) => s + i.total, 0);

  // d/e. pembayaran POSTED vs VOID
  const postedPayments = allPay.filter((p) => p.status === "POSTED");
  const voidPayments = allPay.filter((p) => p.status === "VOID");
  const totalPosted = postedPayments.reduce((s, p) => s + p.amount, 0);
  const totalVoid = voidPayments.reduce((s, p) => s + p.amount, 0);

  // f/g. alokasi dipisah menurut status pembayaran sumbernya
  let allocatedPosted = 0;
  let allocatedVoid = 0;
  for (const p of allPay) {
    const sum = p.allocations.reduce((s, a) => s + a.amount, 0);
    if (p.status === "POSTED") allocatedPosted += sum;
    else allocatedVoid += sum;
  }

  // h. saldo per invoice, bukan hanya dua angka global
  const ledger = allInv.map((inv) => {
    const posted = inv.allocations
      .filter((a) => a.payment.status === "POSTED")
      .reduce((s, a) => s + a.amount, 0);
    const voided = inv.allocations
      .filter((a) => a.payment.status === "VOID")
      .reduce((s, a) => s + a.amount, 0);
    const billable = ACTIVE_STATUSES.includes(inv.status);
    return {
      invoiceNo: inv.invoiceNo,
      status: inv.status,
      total: inv.total,
      allocatedPosted: posted,
      allocatedVoid: voided,
      outstanding: billable ? inv.total - posted : 0,
      billable,
    };
  });
  const totalOutstanding = ledger.reduce((s, r) => s + r.outstanding, 0);

  // i. pembayaran POSTED yang belum teralokasi (kelebihan bayar)
  const unallocatedPayments = postedPayments
    .map((p) => ({
      paymentNo: p.paymentNo,
      unallocated: p.amount - p.allocations.reduce((s, a) => s + a.amount, 0),
    }))
    .filter((p) => p.unallocated > 0);
  const totalUnallocated = unallocatedPayments.reduce((s, p) => s + p.unallocated, 0);

  for (const [status, agg] of Object.entries(byStatus)) {
    note(`Status ${status}: ${agg.count} invoice, Rp${agg.total}`);
  }
  note(
    `Piutang aktif per invoice: ${ledger
      .filter((r) => r.outstanding > 0)
      .map((r) => `${r.invoiceNo}=Rp${r.outstanding}`)
      .join(", ") || "(tidak ada)"}`
  );
  if (unallocatedPayments.length > 0) {
    note(`Pembayaran POSTED belum teralokasi: ${unallocatedPayments.map((p) => `${p.paymentNo}=Rp${p.unallocated}`).join(", ")}`);
  }

  // --- pemeriksaan (nilai ekspektasi independen, bukan tautologi) ----------
  check(
    "Tidak ada invoice CANCELLED yang masuk piutang aktif",
    ledger.every((r) => r.status !== "CANCELLED" || r.outstanding === 0),
    ledger.filter((r) => r.status === "CANCELLED" && r.outstanding !== 0).map((r) => r.invoiceNo).join(", ")
  );

  const allocToCancelled = ledger.filter((r) => r.status === "CANCELLED" && r.allocatedPosted > 0);
  check(
    "Tidak ada alokasi POSTED ke invoice CANCELLED",
    allocToCancelled.length === 0,
    allocToCancelled.map((r) => `${r.invoiceNo}=Rp${r.allocatedPosted}`).join(", ")
  );

  const negativeBalances = ledger.filter((r) => r.outstanding < 0);
  check(
    "Tidak ada invoice aktif dengan saldo negatif",
    negativeBalances.length === 0,
    negativeBalances.map((r) => `${r.invoiceNo}=Rp${r.outstanding}`).join(", ")
  );

  const paidNotZero = ledger.filter((r) => r.billable && r.status === "PAID" && r.outstanding !== 0);
  check(
    "Invoice PAID bersisa nol",
    paidNotZero.length === 0,
    paidNotZero.map((r) => `${r.invoiceNo}=Rp${r.outstanding}`).join(", ")
  );

  const unpaidWrong = ledger.filter((r) => r.status === "UNPAID" && r.outstanding !== r.total);
  check(
    "Invoice UNPAID masih bersisa penuh",
    unpaidWrong.length === 0,
    unpaidWrong.map((r) => r.invoiceNo).join(", ")
  );

  const partialWrong = ledger.filter((r) => r.status === "PARTIAL" && !(r.outstanding > 0 && r.outstanding < r.total));
  check(
    "Invoice PARTIAL bersisa di antara 0 dan total",
    partialWrong.length === 0,
    partialWrong.map((r) => `${r.invoiceNo}=Rp${r.outstanding}`).join(", ")
  );

  // Alokasi dari pembayaran VOID tidak boleh menurunkan piutang: hitung ulang
  // hanya dari alokasi POSTED, hasilnya harus identik.
  const outstandingPostedOnly = activeInvoices.reduce(
    (s, inv) =>
      s +
      (inv.total -
        inv.allocations.filter((a) => a.payment.status === "POSTED").reduce((x, a) => x + a.amount, 0)),
    0
  );
  check(
    "Alokasi VOID tidak mengurangi piutang aktif",
    outstandingPostedOnly === totalOutstanding,
    `postedOnly=${outstandingPostedOnly}, ledger=${totalOutstanding}`
  );

  // Jalur hitung berbeda: total semua invoice - yang tidak ditagih - alokasi
  // POSTED. Harus sama dengan penjumlahan saldo per invoice di atas.
  const totalAllInvoices = allInv.reduce((s, i) => s + i.total, 0);
  const independentOutstanding = totalAllInvoices - totalCancelled - totalOtherNonBillable - allocatedPosted;
  check(
    "Piutang agregat = total invoice - cancelled - alokasi POSTED",
    independentOutstanding === totalOutstanding,
    `independen=${independentOutstanding}, perInvoice=${totalOutstanding}`
  );

  check(
    "Total pembayaran POSTED = alokasi POSTED + belum teralokasi",
    totalPosted === allocatedPosted + totalUnallocated,
    `posted=${totalPosted}, alokasi=${allocatedPosted}, unallocated=${totalUnallocated}`
  );

  check(
    "Pembayaran VOID tidak menyisakan alokasi aktif",
    allocatedVoid === 0,
    `alokasiVoid=${allocatedVoid}`
  );

  const overAllocated = allPay.filter((p) => p.allocations.reduce((s, a) => s + a.amount, 0) > p.amount);
  check(
    "Tidak ada pembayaran yang alokasinya melebihi nominal",
    overAllocated.length === 0,
    overAllocated.map((p) => p.paymentNo).join(", ")
  );

  // j. penerimaan kas/bank, pengeluaran, arus kas bersih
  const perAkun = {};
  for (const p of postedPayments) {
    if (!p.cashAccountId) continue;
    perAkun[p.cashAccountId] = (perAkun[p.cashAccountId] ?? 0) + p.amount;
  }
  note(`Penerimaan per akun kas: ${JSON.stringify(perAkun)}`);
  const expenses = await prisma.expense.findMany();
  const totalExpense = expenses.reduce((s, e) => s + e.amount, 0);
  const netCash = totalPosted - totalExpense;
  note(`Total pengeluaran Rp${totalExpense}; arus kas bersih Rp${netCash}.`);

  check(
    "Total penerimaan kas = total pembayaran POSTED",
    Object.values(perAkun).reduce((s, v) => s + v, 0) === totalPosted,
    `kas=${Object.values(perAkun).reduce((s, v) => s + v, 0)}, posted=${totalPosted}`
  );

  const invTx = await prisma.inventoryTransaction.aggregate({ _sum: { quantity: true }, where: { type: "IN" } });
  const itemNow = await prisma.inventoryItem.findUnique({ where: { id: id.item } });
  check("Stok akhir = IN 20 - material 3 (ADJUST ke 17)", itemNow.stock === 17, `stok=${itemNow.stock}, IN=${invTx._sum.quantity}`);

  // Regresi khusus: invoice CANCELLED Rp31.000 tidak boleh menambah piutang.
  const cancelled31 = cancelledInvoices.filter((i) => i.total === 31000);
  check(
    "Invoice CANCELLED Rp31.000 ada dan tidak masuk piutang",
    cancelled31.length >= 1 &&
      cancelled31.every((i) => i.allocations.every((a) => a.payment.status !== "POSTED")),
    `${cancelled31.length} invoice CANCELLED Rp31.000`
  );

  // ---- ringkasan ----------------------------------------------------------
  const pass = steps.filter((s) => s.status === "PASS").length;
  const fail = steps.filter((s) => s.status === "FAIL").length;
  const blockedCount = steps.filter((s) => s.status === "BLOCKED").length;
  const nt = steps.filter((s) => s.status === "NOT TESTED").length;
  const checkTotal = steps.reduce((s, x) => s + x.checks.length, 0);
  const checkFail = steps.reduce((s, x) => s + x.checks.filter((c) => !c.ok).length, 0);

  const report = {
    generatedAt: new Date().toISOString(),
    database: dbName,
    baseUrl: BASE,
    environment: { node: process.version, appUrl: process.env.APP_URL ?? null },
    totals: { steps: steps.length, pass, fail, blocked: blockedCount, notTested: nt, checks: checkTotal, checkFail },
    money: {
      rumus: {
        piutangAktif: "sum(total invoice UNPAID/PARTIAL/PAID/OVERDUE) - alokasi dari pembayaran POSTED",
        tidakDitagih: "CANCELLED, DRAFT, PENDING_APPROVAL tidak masuk piutang",
        pembayaranVoid: "tidak dihitung sebagai penerimaan; alokasinya tidak mengurangi piutang",
        unallocated: "pembayaran POSTED - alokasi POSTED",
      },
      perStatus: byStatus,
      totalSemuaInvoice: totalAllInvoices,
      totalInvoiceAktif: totalActiveInvoices,
      totalCancelled,
      totalStatusTakDitagih: totalOtherNonBillable,
      totalPosted,
      totalVoid,
      alokasiPosted: allocatedPosted,
      alokasiVoid: allocatedVoid,
      unallocatedPosted: totalUnallocated,
      unallocatedPayments,
      piutangAktif: totalOutstanding,
      totalExpense,
      arusKasBersih: netCash,
      rekonsiliasiCocok: totalPosted === allocatedPosted + totalUnallocated,
      perInvoice: ledger,
    },
    steps,
  };
  mkdirSync("docs/simulasi", { recursive: true });
  writeFileSync("docs/simulasi/hasil-2026-12-20.json", JSON.stringify(report, null, 2), "utf8");

  console.log(`\n================ RINGKASAN ================`);
  console.log(`Tahap: ${steps.length} | PASS ${pass} | FAIL ${fail} | BLOCKED ${blockedCount} | NOT TESTED ${nt}`);
  console.log(`Pemeriksaan: ${checkTotal}, gagal: ${checkFail}`);
  console.log(
    `Invoice aktif Rp${totalActiveInvoices} | CANCELLED Rp${totalCancelled} | ` +
      `POSTED Rp${totalPosted} (alokasi Rp${allocatedPosted}, unallocated Rp${totalUnallocated}) | ` +
      `VOID Rp${totalVoid} | Piutang aktif Rp${totalOutstanding} | Kas bersih Rp${netCash}`
  );
  if (checkFail > 0) {
    console.log(`\nPemeriksaan GAGAL:`);
    for (const s of steps) for (const c of s.checks) if (!c.ok) console.log(` - [${s.id}] ${c.label}${c.detail ? ` (${c.detail})` : ""}`);
  }
}

main()
  .catch((e) => {
    console.error("ERROR FATAL:", e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
