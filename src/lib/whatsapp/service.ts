import "server-only";

import { randomUUID } from "node:crypto";
import type { WhatsappMessageStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSettings, type AppSettings } from "@/lib/settings";
import { normalizePhone } from "./phone";
import {
  DEFAULT_TEMPLATE_BILLING,
  DEFAULT_TEMPLATE_BILLING_ITEM,
  TEMPLATE_BILLING,
  TEMPLATE_BILLING_ITEM,
  renderBillingMessage,
  type BillingInvoiceItem,
  type BillingMessageData,
} from "./template";
import { getWhatsappProvider } from "./provider";

/**
 * Logika bisnis WhatsApp Auto Tagih.
 * - Sumber data: Invoice / PaymentAllocation / MeterReading / Customer yang sudah ada.
 * - Outbox tersimpan di DB, diproses worker di proses Node yang sama.
 */

const UNPAID_STATUSES = ["UNPAID", "PARTIAL", "OVERDUE"] as const;
const ACTIVE_MESSAGE_STATUSES: WhatsappMessageStatus[] = ["QUEUED", "SENDING", "SENT", "DELIVERED", "READ"];

export type LoadedInvoice = BillingInvoiceItem & { id: string };

type InvoiceRow = {
  id: string;
  invoiceNo: string;
  total: number;
  dueDate: Date;
  status: "UNPAID" | "PARTIAL" | "OVERDUE";
  period: { name: string };
  reading: { prevReading: number; reading: number; usage: number } | null;
  allocations: { amount: number; payment: { status: "POSTED" | "VOID" } }[];
};

function toLoadedInvoice(row: InvoiceRow): LoadedInvoice | null {
  const paid = row.allocations.filter((a) => a.payment.status === "POSTED").reduce((s, a) => s + a.amount, 0);
  const remaining = Math.max(0, row.total - paid);
  if (remaining <= 0) return null;
  return {
    id: row.id,
    invoiceNo: row.invoiceNo,
    periodName: row.period.name,
    meterStart: row.reading?.prevReading ?? null,
    meterEnd: row.reading?.reading ?? null,
    usage: row.reading?.usage ?? null,
    total: row.total,
    paid,
    remaining,
    dueDate: row.dueDate,
    status: row.status,
  };
}

const INVOICE_SELECT = {
  id: true,
  invoiceNo: true,
  total: true,
  dueDate: true,
  status: true,
  period: { select: { name: true } },
  reading: { select: { prevReading: true, reading: true, usage: true } },
  allocations: { select: { amount: true, payment: { select: { status: true } } } },
} as const;

export async function loadUnpaidInvoices(customerId: string): Promise<LoadedInvoice[]> {
  const rows = await prisma.invoice.findMany({
    where: { customerId, status: { in: [...UNPAID_STATUSES] } },
    orderBy: [{ dueDate: "asc" }, { issuedAt: "asc" }],
    select: INVOICE_SELECT,
  });
  return rows
    .map((r) => toLoadedInvoice(r as InvoiceRow))
    .filter((r): r is LoadedInvoice => r !== null);
}

export function totalRemaining(items: BillingInvoiceItem[]): number {
  return items.reduce((s, i) => s + i.remaining, 0);
}

/** Pastikan template default tersedia (bukan data produksi, hanya kerangka teks). */
export async function ensureDefaultTemplates(): Promise<void> {
  await prisma.whatsappTemplate.upsert({
    where: { name: TEMPLATE_BILLING },
    create: { name: TEMPLATE_BILLING, content: DEFAULT_TEMPLATE_BILLING },
    update: {},
  });
  await prisma.whatsappTemplate.upsert({
    where: { name: TEMPLATE_BILLING_ITEM },
    create: { name: TEMPLATE_BILLING_ITEM, content: DEFAULT_TEMPLATE_BILLING_ITEM },
    update: {},
  });
}

export async function getTemplates(): Promise<{ main: string; item: string }> {
  await ensureDefaultTemplates();
  const rows = await prisma.whatsappTemplate.findMany({
    where: { name: { in: [TEMPLATE_BILLING, TEMPLATE_BILLING_ITEM] } },
    select: { name: true, content: true },
  });
  return {
    main: rows.find((r) => r.name === TEMPLATE_BILLING)?.content ?? DEFAULT_TEMPLATE_BILLING,
    item: rows.find((r) => r.name === TEMPLATE_BILLING_ITEM)?.content ?? DEFAULT_TEMPLATE_BILLING_ITEM,
  };
}

function messageData(
  customer: { customerNo: string; name: string },
  items: BillingInvoiceItem[],
  settings: AppSettings
): BillingMessageData {
  return {
    customerNo: customer.customerNo,
    customerName: customer.name,
    items,
    paymentInfo: settings.whatsappPaymentInfo ?? settings.invoiceFooter ?? "-",
    contact: settings.whatsappContact ?? settings.orgPhone ?? "-",
    orgName: settings.orgName ?? "PAM Mandiri Annur",
  };
}

export async function composeBillingMessage(customerId: string): Promise<{
  customer: { id: string; customerNo: string; name: string; phone: string | null; status: string };
  items: LoadedInvoice[];
  message: string;
} | null> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { id: true, customerNo: true, name: true, phone: true, status: true },
  });
  if (!customer) return null;
  const [items, settings, templates] = await Promise.all([loadUnpaidInvoices(customerId), getSettings(), getTemplates()]);
  const message = renderBillingMessage(templates.main, templates.item, messageData(customer, items, settings));
  return { customer, items, message };
}

/* ------------------------------------------------------------------ queue -- */

type QueueState = {
  chain: Promise<void>;
  timer: ReturnType<typeof setInterval> | null;
  bootstrapped: boolean;
  hasManager: boolean;
};

const QUEUE_KEY = "__pamWhatsappQueue";

function queueState(): QueueState {
  const g = globalThis as unknown as Record<string, QueueState | undefined>;
  if (!g[QUEUE_KEY]) g[QUEUE_KEY] = { chain: Promise.resolve(), timer: null, bootstrapped: false, hasManager: false };
  return g[QUEUE_KEY];
}

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const state = queueState();
  const run = state.chain.then(fn, fn);
  state.chain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function backoffMs(attemptCount: number): number {
  if (attemptCount <= 0) return 0;
  return Math.min(30000, 5000 * 2 ** (attemptCount - 1));
}

function clampError(message: string): string {
  return message.replace(/\s+/g, " ").trim().slice(0, 400);
}

async function nextQueued(): Promise<{ id: string } | null> {
  const rows = await prisma.whatsappMessageLog.findMany({
    where: { status: "QUEUED" },
    orderBy: { createdAt: "asc" },
    take: 20,
    select: { id: true, attemptCount: true, updatedAt: true },
  });
  const now = Date.now();
  const ready = rows.find((r) => now - r.updatedAt.getTime() >= backoffMs(r.attemptCount));
  return ready ? { id: ready.id } : null;
}

async function processOne(id: string, senderNumber: string | null): Promise<void> {
  const claimed = await prisma.whatsappMessageLog.updateMany({
    where: { id, status: "QUEUED" },
    data: { status: "SENDING", attemptCount: { increment: 1 } },
  });
  if (claimed.count === 0) return;

  const log = await prisma.whatsappMessageLog.findUnique({
    where: { id },
    include: {
      customer: {
        select: { id: true, customerNo: true, name: true, phone: true, status: true, whatsappConsent: { select: { optIn: true } } },
      },
    },
  });
  if (!log) return;

  const settings = await getSettings();
  const fail = (status: WhatsappMessageStatus, error: string) =>
    prisma.whatsappMessageLog.update({ where: { id }, data: { status, error: clampError(error) } });

  if (log.customer.status === "ARCHIVED") {
    await fail("FAILED", "Pelanggan berstatus arsip; pengiriman dibatalkan.");
    return;
  }
  if (!log.customer.whatsappConsent?.optIn) {
    await fail("FAILED", "Pelanggan belum memberikan persetujuan WhatsApp (opt-in).");
    return;
  }
  const phone = normalizePhone(log.customer.phone);
  if (!phone.ok) {
    await fail("FAILED", `Nomor telepon pelanggan tidak valid: ${phone.reason}`);
    return;
  }

  // Ambil saldo terbaru tepat sebelum pengiriman.
  const items = await loadUnpaidInvoices(log.customerId);
  if (items.length === 0) {
    await fail("FAILED", "Seluruh tagihan pelanggan sudah lunas sebelum pengiriman diproses; pesan tidak dikirim.");
    return;
  }
  const templates = await getTemplates();
  const snapshot = renderBillingMessage(templates.main, templates.item, messageData(log.customer, items, settings));

  const refreshed = await prisma.whatsappMessageLog.update({
    where: { id },
    data: {
      messageSnapshot: snapshot,
      invoiceIds: items.map((i) => i.id),
      invoiceNos: items.map((i) => i.invoiceNo),
      totalDue: totalRemaining(items),
      recipientPhone: phone.normalized,
      senderNumber,
    },
    select: { attemptCount: true },
  });

  const outcome = await getWhatsappProvider().sendText(phone.normalized, snapshot);

  if (outcome.ok && outcome.providerMessageId.trim() !== "") {
    await prisma.whatsappMessageLog.update({
      where: { id },
      data: {
        status: "SENT",
        providerMessageId: outcome.providerMessageId,
        sentAt: new Date(),
        error: null,
        senderNumber,
      },
    });
    return;
  }

  if (outcome.ok) {
    // Provider tidak memberi ID pesan: status tidak boleh diklaim SENT.
    await fail("UNKNOWN", "Provider tidak mengembalikan ID pesan; status pengiriman tidak dapat dipastikan.");
    return;
  }

  if (outcome.code === "NOT_CONNECTED") {
    if (refreshed.attemptCount >= settings.whatsappMaxAttempts) {
      await fail("FAILED", `WhatsApp tidak terhubung setelah ${refreshed.attemptCount} percobaan; pengiriman dibatalkan.`);
    } else {
      await prisma.whatsappMessageLog.update({
        where: { id },
        data: { status: "QUEUED", error: "WhatsApp belum terhubung; pengiriman menunggu koneksi." },
      });
    }
    return;
  }

  if (outcome.code === "UNKNOWN") {
    await fail("UNKNOWN", `${outcome.error} Periksa WhatsApp sebelum mengirim ulang agar tidak terjadi pesan ganda.`);
    return;
  }

  await fail("FAILED", outcome.error);
}

export async function processQueue(options: { limit?: number } = {}): Promise<{ processed: number }> {
  return withLock(async () => {
    const limit = options.limit ?? 5;
    let processed = 0;
    let senderNumber: string | null = null;
    for (let i = 0; i < limit; i += 1) {
      const candidate = await nextQueued();
      if (!candidate) break;
      const status = await getWhatsappProvider().getStatus();
      if (status.status !== "CONNECTED") break;
      senderNumber = status.senderNumber;
      await processOne(candidate.id, senderNumber);
      processed += 1;
    }
    return { processed };
  });
}

export function ensureQueueLoop(): void {
  const state = queueState();
  if (state.timer) return;
  state.timer = setInterval(() => {
    void processQueue({ limit: 5 }).catch((e) => {
      console.error("[whatsapp] worker gagal:", e instanceof Error ? e.message : "unknown");
    });
  }, 3000);
  state.timer.unref?.();
}

export async function bootstrapWhatsapp(): Promise<void> {
  const state = queueState();
  if (!state.bootstrapped) {
    state.bootstrapped = true;
    ensureQueueLoop();
    const manager = await import("./manager").catch(() => null);
    if (!manager) return;
    manager.onWhatsappConnected(() => {
      void processQueue({ limit: 5 }).catch(() => undefined);
    });
    state.hasManager = true;
  }
  if (!state.hasManager) return;
  try {
    const { initManager } = await import("./manager");
    await initManager();
  } catch (e) {
    console.error("[whatsapp] inisialisasi koneksi gagal:", e instanceof Error ? e.message : "unknown");
  }
}

/* ------------------------------------------------------------- pengiriman -- */

export type WaSendResult = {
  ok: boolean;
  message: string;
  logId?: string;
  status?: WhatsappMessageStatus;
};

export type EnqueueInput = {
  customerId: string;
  userId: string;
  idempotencyKey?: string | null;
  retryOfId?: string | null;
  bypassGuards?: boolean;
};

export async function enqueueBillingMessage(input: EnqueueInput): Promise<WaSendResult> {
  return withLock(async () => {
    const settings = await getSettings();
    const key = (input.idempotencyKey ?? "").trim() || randomUUID();

    const existing = await prisma.whatsappMessageLog.findUnique({ where: { idempotencyKey: key } });
    if (existing) {
      return {
        ok: existing.status !== "FAILED" && existing.status !== "UNKNOWN",
        message:
          existing.status === "FAILED" || existing.status === "UNKNOWN"
            ? `Permintaan ini sudah diproses sebelumnya dengan status ${existing.status}.`
            : "Permintaan pengiriman ini sudah diproses sebelumnya.",
        logId: existing.id,
        status: existing.status,
      };
    }

    const customer = await prisma.customer.findUnique({
      where: { id: input.customerId },
      select: {
        id: true,
        customerNo: true,
        name: true,
        phone: true,
        status: true,
        whatsappConsent: { select: { optIn: true } },
      },
    });
    if (!customer) return { ok: false, message: "Pelanggan tidak ditemukan." };
    if (customer.status === "ARCHIVED") return { ok: false, message: "Pelanggan sudah diarsipkan." };

    const phone = normalizePhone(customer.phone);
    if (!phone.ok) {
      return {
        ok: false,
        message:
          customer.phone === null || customer.phone.trim() === ""
            ? "Nomor telepon pelanggan belum tersedia. Lengkapi profil pelanggan terlebih dahulu."
            : `Nomor telepon pelanggan tidak valid (${phone.reason}). Perbaiki nomor pada profil pelanggan.`,
      };
    }

    if (!customer.whatsappConsent?.optIn) {
      return { ok: false, message: "Pelanggan belum memberikan persetujuan menerima pengingat WhatsApp." };
    }

    const status = await getWhatsappProvider().getStatus();
    if (status.status !== "CONNECTED") {
      return { ok: false, message: "Hubungkan WhatsApp PAM Annur terlebih dahulu." };
    }

    const items = await loadUnpaidInvoices(customer.id);
    if (items.length === 0) {
      return { ok: false, message: "Pelanggan tidak memiliki tagihan belum lunas." };
    }

    const now = Date.now();
    if (!input.bypassGuards) {
      const rateFrom = new Date(now - settings.whatsappRateLimitMinutes * 60_000);
      if (settings.whatsappRateLimitMinutes > 0) {
        const recent = await prisma.whatsappMessageLog.findFirst({
          where: {
            customerId: customer.id,
            status: { in: ACTIVE_MESSAGE_STATUSES },
            createdAt: { gte: rateFrom },
          },
          orderBy: { createdAt: "desc" },
          select: { createdAt: true },
        });
        if (recent) {
          return {
            ok: false,
            message: `Batas frekuensi pengiriman: tagihan terakhir diproses ${recent.createdAt.toLocaleTimeString(
              "id-ID",
              { hour: "2-digit", minute: "2-digit" }
            )}. Tunggu minimal ${settings.whatsappRateLimitMinutes} menit sebelum mengirim lagi.`,
          };
        }
      }

      if (settings.whatsappDuplicateWindowMinutes > 0) {
        const dupFrom = new Date(now - settings.whatsappDuplicateWindowMinutes * 60_000);
        const duplicate = await prisma.whatsappMessageLog.findFirst({
          where: {
            customerId: customer.id,
            status: { in: ACTIVE_MESSAGE_STATUSES },
            createdAt: { gte: dupFrom },
            invoiceNos: { hasEvery: items.map((i) => i.invoiceNo) },
          },
          orderBy: { createdAt: "desc" },
          select: { id: true },
        });
        if (duplicate) {
          return {
            ok: false,
            message:
              "Terdapat riwayat pengiriman tagihan sebelumnya untuk daftar tagihan yang sama. Gunakan tombol Kirim Ulang di Riwayat WhatsApp bila memang ingin mengirim lagi.",
          };
        }
      }
    }

    const templates = await getTemplates();
    const snapshot = renderBillingMessage(templates.main, templates.item, messageData(customer, items, settings));

    let logId: string;
    try {
      const created = await prisma.whatsappMessageLog.create({
        data: {
          customerId: customer.id,
          customerName: customer.name,
          recipientPhone: phone.normalized,
          senderNumber: status.senderNumber,
          invoiceIds: items.map((i) => i.id),
          invoiceNos: items.map((i) => i.invoiceNo),
          totalDue: totalRemaining(items),
          messageSnapshot: snapshot,
          status: "QUEUED",
          initiatedById: input.userId,
          retryOfId: input.retryOfId ?? null,
          idempotencyKey: key,
        },
        select: { id: true },
      });
      logId = created.id;
    } catch (e) {
      // Duplikat key dari klik ganda: ambil baris yang sudah ada.
      const again = await prisma.whatsappMessageLog.findUnique({ where: { idempotencyKey: key } });
      if (again) {
        return { ok: true, message: "Permintaan pengiriman ini sudah tercatat.", logId: again.id, status: again.status };
      }
      throw e;
    }

    void processQueue({ limit: 3 }).catch(() => undefined);
    return { ok: true, message: "Permintaan pengiriman masuk antrean.", logId, status: "QUEUED" };
  });
}

function resultFromStatus(status: WhatsappMessageStatus, error: string | null): WaSendResult {
  switch (status) {
    case "SENT":
      return { ok: true, message: "Tagihan berhasil dikirim ke WhatsApp pelanggan.", status };
    case "DELIVERED":
      return { ok: true, message: "Tagihan terkirim dan sudah sampai ke WhatsApp pelanggan.", status };
    case "READ":
      return { ok: true, message: "Tagihan terkirim dan sudah dibaca pelanggan.", status };
    case "QUEUED":
    case "SENDING":
      return {
        ok: true,
        message: "Permintaan pengiriman tercatat di antrean. Pesan akan dikirim begitu WhatsApp terhubung.",
        status,
      };
    case "FAILED":
      return { ok: false, message: `Pengiriman gagal. ${error ?? "Silakan periksa koneksi WhatsApp atau nomor pelanggan."}`, status };
    case "UNKNOWN":
      return {
        ok: false,
        message: `Status pengiriman tidak dapat dipastikan. ${error ?? "Periksa WhatsApp sebelum mengirim ulang."}`,
        status,
      };
    default:
      return { ok: false, message: "Status pengiriman tidak dikenali.", status };
  }
}

export async function sendBillingToCustomer(input: EnqueueInput): Promise<WaSendResult> {
  const enqueued = await enqueueBillingMessage(input);
  if (!enqueued.ok || !enqueued.logId) return enqueued;
  await processQueue({ limit: 3 });
  const log = await prisma.whatsappMessageLog.findUnique({ where: { id: enqueued.logId } });
  if (!log) return enqueued;
  return { ...resultFromStatus(log.status, log.error), logId: log.id };
}

/* -------------------------------------------------------------- riwayat --- */

export type HistoryFilters = {
  q?: string;
  status?: string;
  userId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

const HISTORY_STATUSES: WhatsappMessageStatus[] = [
  "QUEUED",
  "SENDING",
  "SENT",
  "DELIVERED",
  "READ",
  "FAILED",
  "UNKNOWN",
];

export async function listMessageLogs(filters: HistoryFilters) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, filters.pageSize ?? 25));
  const q = (filters.q ?? "").trim();
  const status = filters.status && HISTORY_STATUSES.includes(filters.status as WhatsappMessageStatus)
    ? (filters.status as WhatsappMessageStatus)
    : undefined;
  const from = filters.from ? new Date(`${filters.from}T00:00:00`) : null;
  const to = filters.to ? new Date(`${filters.to}T23:59:59`) : null;

  const where = {
    ...(status ? { status } : {}),
    ...(filters.userId ? { initiatedById: filters.userId } : {}),
    ...(q
      ? {
          OR: [
            { customerName: { contains: q, mode: "insensitive" as const } },
            { recipientPhone: { contains: q.replace(/\D/g, "") } },
            { invoiceNos: { has: q } },
          ],
        }
      : {}),
    ...(from || to
      ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
      : {}),
  };

  const [rows, total, officers] = await Promise.all([
    prisma.whatsappMessageLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { initiatedBy: { select: { id: true, name: true } } },
    }),
    prisma.whatsappMessageLog.count({ where }),
    prisma.user.findMany({
      where: { whatsappMessages: { some: {} } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return { rows, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)), officers };
}

export async function getMessageLog(id: string) {
  return prisma.whatsappMessageLog.findUnique({
    where: { id },
    include: {
      initiatedBy: { select: { id: true, name: true } },
      retryOf: { select: { id: true } },
      retries: { select: { id: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" } },
      customer: { select: { id: true, customerNo: true, name: true, phone: true } },
    },
  });
}

/* ----------------------------------------------------- daftar pelanggan ---- */

export type BillingCustomerRow = {
  id: string;
  customerNo: string;
  name: string;
  phone: string | null;
  phoneNormalized: string | null;
  phoneReason: string | null;
  optIn: boolean;
  remainingTotal: number;
  invoiceCount: number;
  lastStatus: WhatsappMessageStatus | null;
  lastSentAt: Date | null;
  disabledReason: string | null;
  idempotencyKey: string;
};

export async function listBillingCustomers(options: { q?: string; take?: number }): Promise<BillingCustomerRow[]> {
  const q = (options.q ?? "").trim();
  const take = options.take ?? 100;

  const invoices = await prisma.invoice.findMany({
    where: {
      status: { in: [...UNPAID_STATUSES] },
      ...(q
        ? {
            customer: {
              OR: [
                { name: { contains: q, mode: "insensitive" as const } },
                { customerNo: { contains: q, mode: "insensitive" as const } },
              ],
            },
          }
        : {}),
    },
    select: {
      ...INVOICE_SELECT,
      customer: {
        select: {
          id: true,
          customerNo: true,
          name: true,
          phone: true,
          status: true,
          whatsappConsent: { select: { optIn: true } },
        },
      },
    },
  });

  const connection = await getWhatsappProvider().getStatus();
  const connected = connection.status === "CONNECTED";

  const grouped = new Map<string, { customer: (typeof invoices)[number]["customer"]; items: LoadedInvoice[] }>();
  for (const row of invoices) {
    const item = toLoadedInvoice(row as InvoiceRow);
    if (!item) continue;
    const bucket = grouped.get(row.customer.id) ?? { customer: row.customer, items: [] };
    bucket.items.push(item);
    grouped.set(row.customer.id, bucket);
  }

  const customers = [...grouped.values()].sort((a, b) => a.customer.customerNo.localeCompare(b.customer.customerNo)).slice(0, take);
  const ids = customers.map((c) => c.customer.id);
  const lastMessages = ids.length
    ? await prisma.whatsappMessageLog.findMany({
        where: { customerId: { in: ids } },
        orderBy: { createdAt: "desc" },
        select: { customerId: true, status: true, createdAt: true },
      })
    : [];
  const lastByCustomer = new Map<string, { status: WhatsappMessageStatus; createdAt: Date }>();
  for (const m of lastMessages) {
    if (!lastByCustomer.has(m.customerId)) lastByCustomer.set(m.customerId, { status: m.status, createdAt: m.createdAt });
  }

  return customers.map(({ customer, items }) => {
    const phone = normalizePhone(customer.phone);
    const last = lastByCustomer.get(customer.id) ?? null;
    let disabledReason: string | null = null;
    if (customer.status === "ARCHIVED") disabledReason = "Pelanggan diarsipkan.";
    else if (!connected) disabledReason = "WhatsApp PAM Annur belum terhubung.";
    else if (customer.phone === null || customer.phone.trim() === "") disabledReason = "Nomor telepon belum tersedia.";
    else if (!phone.ok) disabledReason = `Nomor tidak valid: ${phone.reason}`;
    else if (!customer.whatsappConsent?.optIn) disabledReason = "Belum ada persetujuan WhatsApp (opt-in).";

    return {
      id: customer.id,
      customerNo: customer.customerNo,
      name: customer.name,
      phone: customer.phone,
      phoneNormalized: phone.ok ? phone.normalized : null,
      phoneReason: phone.ok ? null : phone.reason,
      optIn: customer.whatsappConsent?.optIn ?? false,
      remainingTotal: totalRemaining(items),
      invoiceCount: items.length,
      lastStatus: last?.status ?? null,
      lastSentAt: last?.createdAt ?? null,
      disabledReason,
      idempotencyKey: randomUUID(),
    };
  });
}

/* ------------------------------------------------------------- persetujuan -- */

export async function setConsent(customerId: string, optIn: boolean, source: string): Promise<void> {
  const now = new Date();
  await prisma.whatsappConsent.upsert({
    where: { customerId },
    create: {
      customerId,
      optIn,
      source,
      consentedAt: optIn ? now : null,
      revokedAt: optIn ? null : now,
    },
    update: {
      optIn,
      source,
      ...(optIn ? { consentedAt: now, revokedAt: null } : { revokedAt: now }),
    },
  });
}

export async function getConsent(customerId: string) {
  return prisma.whatsappConsent.findUnique({ where: { customerId } });
}

/* --------------------------------------------------------------- statistik -- */

export async function whatsappStats() {
  const [sent, failed, consented, total] = await Promise.all([
    prisma.whatsappMessageLog.count({ where: { status: { in: ["SENT", "DELIVERED", "READ"] } } }),
    prisma.whatsappMessageLog.count({ where: { status: { in: ["FAILED", "UNKNOWN"] } } }),
    prisma.whatsappConsent.count({ where: { optIn: true } }),
    prisma.whatsappMessageLog.count(),
  ]);
  return { sent, failed, consented, total };
}
