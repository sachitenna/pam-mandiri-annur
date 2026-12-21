import "server-only";

import { formatRupiah, formatTanggal } from "@/lib/money";

/**
 * Template pesan tagihan WhatsApp.
 *
 * Tidak ada nominal atau data pelanggan yang ditanam di sini: seluruh nilai
 * diambil dari database saat pesan dirender. Yang tersimpan di sini hanya
 * kerangka teks default (dapat diubah administrator di menu Template).
 */

export const TEMPLATE_BILLING = "billing";
export const TEMPLATE_BILLING_ITEM = "billing_item";

export const DEFAULT_TEMPLATE_BILLING = `Yth. Bapak/Ibu {{nama_pelanggan}},

Kami dari PAM MANDIRI ANNUR ingin menginformasikan bahwa terdapat tagihan air yang belum diselesaikan.

Berikut rincian tagihan Anda:

{{daftar_tagihan}}

--------------------------------
TOTAL SISA TAGIHAN: {{total_tunggakan}}
--------------------------------

Informasi pembayaran:
{{informasi_pembayaran}}

Mohon melakukan pembayaran sesuai tagihan yang tertera.

Apabila pembayaran telah dilakukan, silakan abaikan pesan ini. Apabila terdapat ketidaksesuaian data, silakan hubungi petugas PAM Mandiri Annur melalui {{nomor_kontak_pam}}.

Terima kasih atas perhatian dan kerja sama Anda.

PAM MANDIRI ANNUR
Pelayanan Air Bersih.`;

export const DEFAULT_TEMPLATE_BILLING_ITEM = `{{nomor_urut}}. Tagihan {{periode_tagihan}}
   Nomor: {{nomor_tagihan}}
   Pemakaian: {{pemakaian}} m3
   Total tagihan: {{total_tagihan}}
   Sudah dibayar: {{sudah_dibayar}}
   Sisa: {{sisa_tagihan}}
   Jatuh tempo: {{jatuh_tempo}}
   Status: {{status_tagihan}}`;

/** Placeholder yang boleh dipakai di template utama. */
export const MAIN_PLACEHOLDERS = [
  "nama_pelanggan",
  "id_pelanggan",
  "nomor_tagihan",
  "periode_tagihan",
  "meter_awal",
  "meter_akhir",
  "pemakaian",
  "total_tagihan",
  "sudah_dibayar",
  "sisa_tagihan",
  "jatuh_tempo",
  "total_tunggakan",
  "daftar_tagihan",
  "informasi_pembayaran",
  "nomor_kontak_pam",
] as const;

/** Placeholder yang boleh dipakai di template rincian per tagihan. */
export const ITEM_PLACEHOLDERS = [
  "nomor_urut",
  "nama_pelanggan",
  "id_pelanggan",
  "nomor_tagihan",
  "periode_tagihan",
  "meter_awal",
  "meter_akhir",
  "pemakaian",
  "total_tagihan",
  "sudah_dibayar",
  "sisa_tagihan",
  "jatuh_tempo",
  "status_tagihan",
  "total_tunggakan",
] as const;

/** Placeholder yang wajib ada di template utama agar pesan tetap informatif. */
export const REQUIRED_MAIN_PLACEHOLDERS = ["nama_pelanggan", "daftar_tagihan", "total_tunggakan"] as const;

export type BillingInvoiceItem = {
  invoiceNo: string;
  periodName: string;
  meterStart: number | null;
  meterEnd: number | null;
  usage: number | null;
  total: number;
  paid: number;
  remaining: number;
  dueDate: Date;
  status: string;
};

export type BillingMessageData = {
  customerNo: string;
  customerName: string;
  items: BillingInvoiceItem[];
  paymentInfo: string;
  contact: string;
  orgName: string;
};

export type TemplateCheck = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  unknownPlaceholders: string[];
};

const TOKEN_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

export function extractPlaceholders(content: string): string[] {
  const found = new Set<string>();
  for (const m of content.matchAll(TOKEN_RE)) found.add(m[1]);
  return [...found];
}

export function checkTemplate(
  content: string,
  allowed: readonly string[],
  options: { required?: readonly string[]; label?: string } = {}
): TemplateCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const tokens = extractPlaceholders(content);
  const unknown = tokens.filter((t) => !allowed.includes(t));

  if (content.trim() === "") errors.push("Isi template tidak boleh kosong.");
  if (unknown.length > 0) {
    errors.push(`Placeholder tidak dikenal: ${unknown.map((t) => `{{${t}}}`).join(", ")}.`);
  }
  for (const req of options.required ?? []) {
    if (!tokens.includes(req)) {
      warnings.push(`Placeholder penting {{${req}}} belum dipakai di ${options.label ?? "template"}.`);
    }
  }
  return { ok: errors.length === 0, errors, warnings, unknownPlaceholders: unknown };
}

function statusTagihanLabel(status: string): string {
  switch (status) {
    case "PARTIAL":
      return "Dibayar Sebagian";
    case "OVERDUE":
      return "Lewat Jatuh Tempo";
    default:
      return "Belum Dibayar";
  }
}

function renderTokens(content: string, values: Record<string, string>): string {
  return content.replace(TOKEN_RE, (whole, key: string) => {
    return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : whole;
  });
}

function joinUnique(values: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    if (v && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out.join(", ");
}

export function summarize(data: BillingMessageData) {
  const sum = (pick: (i: BillingInvoiceItem) => number, items = data.items) =>
    items.reduce((acc, i) => acc + pick(i), 0);
  const withMeter = data.items.filter((i) => i.usage !== null);
  const earliestDue = data.items.reduce<Date | null>(
    (min, i) => (min === null || i.dueDate.getTime() < min.getTime() ? i.dueDate : min),
    null
  );
  return {
    total: sum((i) => i.total),
    paid: sum((i) => i.paid),
    remaining: sum((i) => i.remaining),
    usage: sum((i) => i.usage ?? 0, withMeter),
    meterStart: withMeter.length > 0 ? Math.min(...withMeter.map((i) => i.meterStart ?? 0)) : null,
    meterEnd: withMeter.length > 0 ? Math.max(...withMeter.map((i) => i.meterEnd ?? 0)) : null,
    earliestDue,
  };
}

export function renderBillingMessage(
  mainTemplate: string,
  itemTemplate: string,
  data: BillingMessageData
): string {
  const s = summarize(data);
  const shared: Record<string, string> = {
    nama_pelanggan: data.customerName,
    id_pelanggan: data.customerNo,
    total_tunggakan: formatRupiah(s.remaining),
    informasi_pembayaran: data.paymentInfo,
    nomor_kontak_pam: data.contact,
  };

  const itemBlocks = data.items.map((item, idx) =>
    renderTokens(itemTemplate, {
      ...shared,
      nomor_urut: String(idx + 1),
      nomor_tagihan: item.invoiceNo,
      periode_tagihan: item.periodName,
      meter_awal: item.meterStart === null ? "-" : String(item.meterStart),
      meter_akhir: item.meterEnd === null ? "-" : String(item.meterEnd),
      pemakaian: item.usage === null ? "-" : String(item.usage),
      total_tagihan: formatRupiah(item.total),
      sudah_dibayar: formatRupiah(item.paid),
      sisa_tagihan: formatRupiah(item.remaining),
      jatuh_tempo: formatTanggal(item.dueDate),
      status_tagihan: statusTagihanLabel(item.status),
    })
  );

  const mainValues: Record<string, string> = {
    ...shared,
    nomor_tagihan: joinUnique(data.items.map((i) => i.invoiceNo)),
    periode_tagihan: joinUnique(data.items.map((i) => i.periodName)),
    meter_awal: s.meterStart === null ? "-" : String(s.meterStart),
    meter_akhir: s.meterEnd === null ? "-" : String(s.meterEnd),
    pemakaian: String(s.usage),
    total_tagihan: formatRupiah(s.total),
    sudah_dibayar: formatRupiah(s.paid),
    sisa_tagihan: formatRupiah(s.remaining),
    jatuh_tempo: s.earliestDue ? formatTanggal(s.earliestDue) : "-",
    daftar_tagihan: itemBlocks.join("\n\n"),
  };

  return renderTokens(mainTemplate, mainValues).trim();
}

/** Data contoh untuk fitur Preview Template (bukan data produksi). */
export function sampleBillingData(paymentInfo: string, contact: string, orgName: string): BillingMessageData {
  const now = new Date();
  const due1 = new Date(now.getFullYear(), now.getMonth(), 20);
  const due2 = new Date(now.getFullYear(), now.getMonth() + 1, 20);
  return {
    customerNo: "ANN-CONTOH",
    customerName: "Nama Pelanggan",
    paymentInfo: paymentInfo || "(informasi pembayaran belum diatur)",
    contact: contact || "(nomor kontak belum diatur)",
    orgName,
    items: [
      {
        invoiceNo: "INV-CONTOH-1",
        periodName: "Contoh Periode 1",
        meterStart: 100,
        meterEnd: 115,
        usage: 15,
        total: 45000,
        paid: 0,
        remaining: 45000,
        dueDate: due1,
        status: "UNPAID",
      },
      {
        invoiceNo: "INV-CONTOH-2",
        periodName: "Contoh Periode 2",
        meterStart: 115,
        meterEnd: 125,
        usage: 10,
        total: 30000,
        paid: 0,
        remaining: 30000,
        dueDate: due2,
        status: "UNPAID",
      },
    ],
  };
}
