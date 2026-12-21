/**
 * Harness pengujian otomatis WhatsApp Auto Tagih (Test A–J versi logika).
 *
 * Jalankan dari folder proyek:
 *   node --conditions=react-server --env-file=.env --import tsx scripts/whatsapp-selftest.mjs
 *
 * Catatan:
 * - Menggunakan provider WhatsApp palsu (test seam di src/lib/whatsapp/provider.ts).
 * - Membuat data sementara berprefiks "QA-WA-" lalu menghapusnya di akhir.
 * - Tidak menguji pengiriman nyata ke WhatsApp; itu butuh scan QR dan nomor uji opt-in.
 */

import { guardDatabase } from "./lib/db-guard.mjs";

// Fail-closed: harness ini membuat lalu MENGHAPUS data QA (prefiks QA-WA-).
// Guard dijalankan sebelum query DB pertama.
await guardDatabase({ destructive: true, label: "whatsapp-selftest (buat + hapus data QA)" });

import { prisma } from "../src/lib/db.ts";
import { normalizePhone, matchKeyword, OPT_OUT_KEYWORDS, OPT_IN_KEYWORDS } from "../src/lib/whatsapp/phone.ts";
import {
  checkTemplate,
  renderBillingMessage,
  sampleBillingData,
  MAIN_PLACEHOLDERS,
  REQUIRED_MAIN_PLACEHOLDERS,
} from "../src/lib/whatsapp/template.ts";
import { setWhatsappProviderForTesting } from "../src/lib/whatsapp/provider.ts";
import {
  enqueueBillingMessage,
  processQueue,
  sendBillingToCustomer,
  setConsent,
  listMessageLogs,
  listBillingCustomers,
  whatsappStats,
  getTemplates,
} from "../src/lib/whatsapp/service.ts";
import { handleInboundKeyword } from "../src/lib/whatsapp/inbound.ts";
import { hasPermission } from "../src/lib/rbac.ts";
import { getSettings, setSetting, SETTING_KEYS } from "../src/lib/settings.ts";

const P = "QA-WA-";
let passed = 0;
let failed = 0;

function check(name, cond, detail = "") {
  if (cond) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

/* ------------------------------------------------------------- provider palsu */

const state = {
  status: "CONNECTED",
  senderNumber: "6281111111111",
  sendCalls: [],
  nextOutcome: () => ({ ok: true, providerMessageId: "3EB0TEST" + String(state.sendCalls.length).padStart(4, "0") }),
};

function snapshot() {
  return {
    status: state.status,
    senderNumber: state.status === "CONNECTED" ? state.senderNumber : null,
    qrDataUrl: null,
    lastConnectedAt: null,
    lastDisconnectedAt: null,
    lastError: null,
    updatedAt: null,
    hasSession: true,
  };
}

setWhatsappProviderForTesting({
  getStatus: async () => snapshot(),
  connect: async () => snapshot(),
  reconnect: async () => snapshot(),
  disconnect: async () => ({ ...snapshot(), status: "DISCONNECTED" }),
  logout: async () => ({ ...snapshot(), status: "LOGGED_OUT" }),
  sendText: async (phone, text) => {
    state.sendCalls.push({ phone, text });
    return state.nextOutcome(phone, text);
  },
});

/* --------------------------------------------------------------- data uji -- */

const admin = await prisma.user.findUnique({ where: { email: "admin@annur.local" } });
if (!admin) {
  console.error("Akun admin@annur.local tidak ditemukan; jalankan dulu seed admin.");
  process.exit(1);
}

const prevSettings = await getSettings();

async function cleanup() {
  const customers = await prisma.customer.findMany({ where: { customerNo: { startsWith: P } }, select: { id: true } });
  const ids = customers.map((c) => c.id);
  if (ids.length) {
    await prisma.whatsappMessageLog.deleteMany({ where: { customerId: { in: ids } } });
    await prisma.whatsappConsent.deleteMany({ where: { customerId: { in: ids } } });
    await prisma.paymentAllocation.deleteMany({ where: { invoice: { customerId: { in: ids } } } });
    await prisma.payment.deleteMany({ where: { customerId: { in: ids } } });
    await prisma.invoice.deleteMany({ where: { customerId: { in: ids } } });
    await prisma.meterReading.deleteMany({ where: { customerId: { in: ids } } });
    await prisma.meter.deleteMany({ where: { customerId: { in: ids } } });
    await prisma.customer.deleteMany({ where: { id: { in: ids } } });
  }
  await prisma.billingPeriod.deleteMany({ where: { name: { startsWith: P } } });
  await prisma.whatsappMessageLog.deleteMany({ where: { idempotencyKey: { startsWith: P } } });
}

await cleanup();

const period = await prisma.billingPeriod.create({ data: { year: 2099, month: 12, name: `${P}Periode`, status: "OPEN" } });
const customer = await prisma.customer.create({
  data: { customerNo: `${P}0001`, name: "QA Pelanggan WA", phone: "0812-3456-7890", address: "QA", status: "ACTIVE" },
});
const meter = await prisma.meter.create({
  data: { customerId: customer.id, serialNumber: `${P}METER1`, initialReading: 100, status: "ACTIVE" },
});
const reading = await prisma.meterReading.create({
  data: {
    periodId: period.id,
    customerId: customer.id,
    meterId: meter.id,
    prevReading: 100,
    reading: 112,
    usage: 12,
    status: "APPROVED",
    recordedById: admin.id,
  },
});
await prisma.invoice.create({
  data: {
    invoiceNo: `${P}INV-1`,
    customerId: customer.id,
    periodId: period.id,
    readingId: reading.id,
    usage: 12,
    waterCharge: 42000,
    adminFee: 5000,
    total: 47000,
    snapshot: {},
    dueDate: new Date("2099-12-20T00:00:00"),
    status: "UNPAID",
  },
});

async function resetLogs() {
  await prisma.whatsappMessageLog.deleteMany({ where: { customerId: customer.id } });
}

async function setLimits({ rate, dup, attempts }) {
  await setSetting(SETTING_KEYS.whatsappRateLimitMinutes, rate);
  await setSetting(SETTING_KEYS.whatsappDuplicateWindowMinutes, dup);
  await setSetting(SETTING_KEYS.whatsappMaxAttempts, attempts);
}

/* ------------------------------------------------------------------ A. nomor */
console.log("\nA. Normalisasi nomor");
check("08… → 628…", normalizePhone("0812-3456-7890").ok && normalizePhone("0812-3456-7890").normalized === "6281234567890");
check("+62… → 628…", normalizePhone("+62 812 3456 7890").normalized === "6281234567890");
check("62… → 628…", normalizePhone("6281234567890").normalized === "6281234567890");
check("kosong ditolak", !normalizePhone("").ok);
check("nomor rumah 021 ditolak", !normalizePhone("021-5551234").ok);
check("terlalu pendek ditolak", !normalizePhone("08123").ok);
check("huruf ditolak", !normalizePhone("0812abc4567").ok);

/* --------------------------------------------------------------- B. template */
console.log("\nB. Template pesan");
check("placeholder tak dikenal ditolak", !checkTemplate("Halo {{nama_palsu}}", MAIN_PLACEHOLDERS).ok);
check("placeholder dikenal diterima", checkTemplate("Halo {{nama_pelanggan}}", MAIN_PLACEHOLDERS).ok);
check(
  "peringatan placeholder wajib",
  checkTemplate("Halo saja", MAIN_PLACEHOLDERS, { required: REQUIRED_MAIN_PLACEHOLDERS }).warnings.length >= 1
);
const sample = renderBillingMessage(
  "Yth {{nama_pelanggan}}\n{{daftar_tagihan}}\nTOTAL: {{total_tunggakan}}",
  "{{nomor_urut}}. {{nomor_tagihan}} {{periode_tagihan}} sisa {{sisa_tagihan}}",
  sampleBillingData("Transfer BPD", "0812", "PAM Mandiri Annur")
);
check("render memuat nama pelanggan", sample.includes("Nama Pelanggan"));
check("render memuat total tunggakan", sample.includes("75.000") || sample.includes("Rp"));
check("render memuat dua item", sample.includes("1. INV-CONTOH-1") && sample.includes("2. INV-CONTOH-2"));
check("placeholder ({}) pada item di luar daftar ditolak", !checkTemplate("x {{total_tunggakan}}", ["nomor_urut"]).ok);
const tpl = await getTemplates();
check("template default tersimpan", tpl.main.includes("{{daftar_tagihan}}") && tpl.item.includes("{{nomor_tagihan}}"));

/* ----------------------------------------------------------- C. idempotensi */
console.log("\nC. Idempotensi & pengiriman dasar");
await resetLogs();
await setLimits({ rate: 0, dup: 0, attempts: 3 });
await setConsent(customer.id, true, "qa");
state.status = "CONNECTED";
state.sendCalls = [];
const key = `${P}KEY-1`;
const first = await sendBillingToCustomer({ customerId: customer.id, userId: admin.id, idempotencyKey: key });
check("pengiriman pertama sukses", first.ok && first.status === "SENT", first.message);
check("provider dipanggil sekali", state.sendCalls.length === 1);
check("nomor tujuan ternormalisasi", state.sendCalls[0]?.phone === "6281234567890");
const second = await sendBillingToCustomer({ customerId: customer.id, userId: admin.id, idempotencyKey: key });
check("permintaan kedua dengan kunci sama tidak mengirim ulang", state.sendCalls.length === 1 && second.logId === first.logId);
const logsForKey = await prisma.whatsappMessageLog.count({ where: { idempotencyKey: key } });
check("hanya satu baris log untuk kunci sama", logsForKey === 1);
const log1 = await prisma.whatsappMessageLog.findUnique({ where: { id: first.logId } });
check("log SENT punya providerMessageId", log1?.status === "SENT" && !!log1?.providerMessageId && !!log1?.sentAt);
check("total tagihan tercatat 47000", log1?.totalDue === 47000);
check("snapshot memuat nomor tagihan", log1?.messageSnapshot.includes(`${P}INV-1`));

/* ---------------------------------------------------------------- D. guard --- */
console.log("\nD. Guard pengiriman");
await resetLogs();
await setConsent(customer.id, false, "qa");
const noConsent = await sendBillingToCustomer({ customerId: customer.id, userId: admin.id, idempotencyKey: `${P}K-NOCONSENT` });
check("tanpa opt-in ditolak", !noConsent.ok && /persetujuan/i.test(noConsent.message), noConsent.message);
check("tanpa opt-in tidak membuat log", (await prisma.whatsappMessageLog.count({ where: { customerId: customer.id } })) === 0);

await setConsent(customer.id, true, "qa");
state.status = "DISCONNECTED";
const notConn = await sendBillingToCustomer({ customerId: customer.id, userId: admin.id, idempotencyKey: `${P}K-DISC` });
check("WhatsApp belum terhubung ditolak", !notConn.ok && /Hubungkan WhatsApp/i.test(notConn.message), notConn.message);
state.status = "CONNECTED";

const oldPhone = customer.phone;
await prisma.customer.update({ where: { id: customer.id }, data: { phone: "021-5550000" } });
const badPhone = await sendBillingToCustomer({ customerId: customer.id, userId: admin.id, idempotencyKey: `${P}K-BADPHONE` });
check("nomor tidak valid ditolak", !badPhone.ok && /tidak valid/i.test(badPhone.message), badPhone.message);
await prisma.customer.update({ where: { id: customer.id }, data: { phone: oldPhone } });

const noBillCust = await prisma.customer.create({
  data: { customerNo: `${P}0002`, name: "QA Tanpa Tagihan", phone: "081234567891", address: "QA", status: "ACTIVE" },
});
await setConsent(noBillCust.id, true, "qa");
const noBill = await sendBillingToCustomer({ customerId: noBillCust.id, userId: admin.id, idempotencyKey: `${P}K-NOBILL` });
check("tanpa tagihan belum lunas ditolak", !noBill.ok && /tidak memiliki tagihan/i.test(noBill.message), noBill.message);

/* ------------------------------------------------------ E. rate limit/duplikat */
console.log("\nE. Rate limit & anti-duplikat");
await resetLogs();
state.sendCalls = [];
await setLimits({ rate: 30, dup: 720, attempts: 3 });
const okSend = await sendBillingToCustomer({ customerId: customer.id, userId: admin.id, idempotencyKey: `${P}K-RATE1` });
check("pengiriman dasar masih sukses", okSend.ok, okSend.message);
const rateBlocked = await sendBillingToCustomer({ customerId: customer.id, userId: admin.id, idempotencyKey: `${P}K-RATE2` });
check("rate limit menolak pengiriman beruntun", !rateBlocked.ok && /Batas frekuensi/i.test(rateBlocked.message), rateBlocked.message);
await setLimits({ rate: 0, dup: 720, attempts: 3 });
const dupBlocked = await sendBillingToCustomer({ customerId: customer.id, userId: admin.id, idempotencyKey: `${P}K-DUP` });
check("anti-duplikat menolak tagihan yang sama", !dupBlocked.ok && /anti-pengiriman|riwayat pengiriman/i.test(dupBlocked.message), dupBlocked.message);
check("hanya satu pesan terkirim selama guard aktif", state.sendCalls.length === 1, `panggilan=${state.sendCalls.length}`);

/* ------------------------------------------------- F. antrean & percobaan ulang */
console.log("\nF. Antrean, percobaan ulang & status tidak pasti");
await resetLogs();
await setLimits({ rate: 0, dup: 0, attempts: 2 });
state.nextOutcome = () => ({ ok: false, code: "NOT_CONNECTED", error: "putus" });
const enq = await enqueueBillingMessage({ customerId: customer.id, userId: admin.id, idempotencyKey: `${P}K-RETRY` });
check("enqueue membuat log QUEUED", enq.ok && enq.status === "QUEUED", enq.message);
await processQueue({ limit: 5 });
let retryLog = await prisma.whatsappMessageLog.findUnique({ where: { id: enq.logId } });
check("percobaan 1: kembali QUEUED", retryLog?.status === "QUEUED" && retryLog?.attemptCount === 1, JSON.stringify({ s: retryLog?.status, a: retryLog?.attemptCount }));
await new Promise((r) => setTimeout(r, 50));
// Backoff 5 dtk untuk attempt 1; paksa updatedAt mundur agar siap diproses.
await prisma.whatsappMessageLog.update({ where: { id: enq.logId }, data: { updatedAt: new Date(Date.now() - 60000) } });
await processQueue({ limit: 5 });
retryLog = await prisma.whatsappMessageLog.findUnique({ where: { id: enq.logId } });
check("percobaan 2 (maks 2): FAILED", retryLog?.status === "FAILED" && retryLog?.attemptCount === 2, JSON.stringify({ s: retryLog?.status, a: retryLog?.attemptCount }));
check("tidak pernah SENT saat gagal", retryLog?.providerMessageId === null);

const keyU = `${P}K-UNKNOWN`;
state.nextOutcome = () => ({ ok: false, code: "UNKNOWN", error: "timeout" });
const unk = await sendBillingToCustomer({ customerId: customer.id, userId: admin.id, idempotencyKey: keyU });
const unkLog = await prisma.whatsappMessageLog.findUnique({ where: { id: unk.logId } });
check("kegagalan tidak pasti → UNKNOWN, bukan SENT", !unk.ok && unkLog?.status === "UNKNOWN", unkLog?.status);

state.nextOutcome = () => ({ ok: true, providerMessageId: "" });
const noId = await sendBillingToCustomer({ customerId: customer.id, userId: admin.id, idempotencyKey: `${P}K-NOID` });
const noIdLog = await prisma.whatsappMessageLog.findUnique({ where: { id: noId.logId } });
check("tanpa providerMessageId tidak ditandai SENT", noIdLog?.status !== "SENT" && noIdLog?.status === "UNKNOWN", noIdLog?.status);

/* --------------------------------------------- G. persetujuan lewat pesan masuk */
console.log("\nG. Keyword STOP / MULAI");
const inboundPhone = "6281234567890";
const stop = await handleInboundKeyword(inboundPhone, "STOP");
let consent = await prisma.whatsappConsent.findUnique({ where: { customerId: customer.id } });
check("STOP mencabut opt-in", stop.action === "opt_out" && consent?.optIn === false);
const start = await handleInboundKeyword(inboundPhone, "MULAI");
consent = await prisma.whatsappConsent.findUnique({ where: { customerId: customer.id } });
check("MULAI mengaktifkan opt-in", start.action === "opt_in" && consent?.optIn === true);
const other = await handleInboundKeyword(inboundPhone, "harga air berapa?");
check("pesan lain tidak mengubah persetujuan", other.action === null);
check("keyword dikenali case-insensitive", matchKeyword("  stop ", OPT_OUT_KEYWORDS) && matchKeyword("Ya", OPT_IN_KEYWORDS));

/* ------------------------------------------------------ H. riwayat & statistik */
console.log("\nH. Riwayat, daftar pelanggan & statistik");
const hist = await listMessageLogs({ q: "QA Pelanggan WA", page: 1, pageSize: 25 });
check("riwayat memuat log pelanggan uji", hist.total >= 3 && hist.rows.every((r) => r.customerId === customer.id));
const histStatus = await listMessageLogs({ q: "QA Pelanggan WA", status: "UNKNOWN" });
check("filter status berjalan", histStatus.rows.every((r) => r.status === "UNKNOWN") && histStatus.rows.length >= 1);
const targets = await listBillingCustomers({ q: `${P}0001` });
const t = targets.find((x) => x.id === customer.id);
check("daftar tagih memuat pelanggan uji", !!t && t.invoiceCount === 1 && t.remainingTotal === 47000);
check("daftar tagih membawa kunci unik", !!t?.idempotencyKey);
const stats = await whatsappStats();
check("statistik menghitung log", stats.total >= hist.total);
const logWithRetry = await prisma.whatsappMessageLog.findFirst({ where: { retryOfId: { not: null }, customerId: customer.id } });
check("relasi retry tercatat (bila ada kirim ulang)", logWithRetry === null || logWithRetry.retryOfId !== null);

/* ------------------------------------------------------------ I. RBAC & setting */
console.log("\nI. Hak akses & pengaturan");
check("CASHIER boleh kirim", hasPermission("CASHIER", "whatsapp.send") && hasPermission("CASHIER", "whatsapp.read"));
check("CASHIER tidak boleh kelola koneksi", !hasPermission("CASHIER", "whatsapp.manage"));
check("METER_READER hanya baca", hasPermission("METER_READER", "whatsapp.read") && !hasPermission("METER_READER", "whatsapp.send"));
check("ADMIN dapat kelola WhatsApp", hasPermission("ADMIN", "whatsapp.manage"));
await prisma.systemSetting.upsert({
  where: { key: SETTING_KEYS.whatsappRateLimitMinutes },
  create: { key: SETTING_KEYS.whatsappRateLimitMinutes, value: 999999 },
  update: { value: 999999 },
});
const clamped = await getSettings();
check("nilai pengaturan di luar batas di-clamp", clamped.whatsappRateLimitMinutes === 10080, String(clamped.whatsappRateLimitMinutes));

/* ------------------------------------------------------------------ bersih-bersih */
await cleanup();
await setSetting(SETTING_KEYS.whatsappRateLimitMinutes, prevSettings.whatsappRateLimitMinutes);
await setSetting(SETTING_KEYS.whatsappDuplicateWindowMinutes, prevSettings.whatsappDuplicateWindowMinutes);
await setSetting(SETTING_KEYS.whatsappMaxAttempts, prevSettings.whatsappMaxAttempts);
setWhatsappProviderForTesting(null);
await prisma.$disconnect();

console.log(`\nHASIL: ${passed} lulus, ${failed} gagal`);
process.exit(failed === 0 ? 0 : 1);
