"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";
import { setSetting, SETTING_KEYS, getSettings } from "@/lib/settings";
import { getWhatsappProvider } from "@/lib/whatsapp/provider";
import {
  enqueueBillingMessage,
  ensureDefaultTemplates,
  processQueue,
  sendBillingToCustomer,
  setConsent,
} from "@/lib/whatsapp/service";
import {
  checkTemplate,
  ITEM_PLACEHOLDERS,
  MAIN_PLACEHOLDERS,
  REQUIRED_MAIN_PLACEHOLDERS,
  renderBillingMessage,
  sampleBillingData,
  TEMPLATE_BILLING,
  TEMPLATE_BILLING_ITEM,
} from "@/lib/whatsapp/template";

function refreshWhatsappPages(): void {
  revalidatePath("/pengaturan/whatsapp");
  revalidatePath("/pengaturan/whatsapp/template");
  revalidatePath("/tagihan");
  revalidatePath("/whatsapp/riwayat");
}

export async function connectWhatsappAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("whatsapp.manage");
    const snapshot = await getWhatsappProvider().connect();
    await writeAudit({
      actorId: user.id,
      action: "whatsapp.connect",
      entity: "WhatsappConnection",
      entityId: "primary",
      after: { status: snapshot.status },
    });
    refreshWhatsappPages();
    return {
      success:
        snapshot.status === "CONNECTED"
          ? "WhatsApp sudah terhubung."
          : "Proses koneksi dimulai. QR Code akan muncul dan diperbarui otomatis.",
    };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function resetWhatsappAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("whatsapp.manage");
    const snapshot = await getWhatsappProvider().connect({ fresh: true });
    await writeAudit({
      actorId: user.id,
      action: "whatsapp.reset_session",
      entity: "WhatsappConnection",
      entityId: "primary",
      after: { status: snapshot.status },
    });
    refreshWhatsappPages();
    return {
      success:
        snapshot.status === "CONNECTED"
          ? "WhatsApp sudah terhubung."
          : "Sesi baru dibuat. QR Code akan muncul dan diperbarui otomatis.",
    };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function reconnectWhatsappAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("whatsapp.manage");
    const snapshot = await getWhatsappProvider().reconnect();
    await writeAudit({
      actorId: user.id,
      action: "whatsapp.reconnect",
      entity: "WhatsappConnection",
      entityId: "primary",
      after: { status: snapshot.status },
    });
    refreshWhatsappPages();
    return { success: "Upaya menghubungkan ulang dijalankan." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function disconnectWhatsappAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("whatsapp.manage");
    await getWhatsappProvider().disconnect();
    await writeAudit({
      actorId: user.id,
      action: "whatsapp.disconnect",
      entity: "WhatsappConnection",
      entityId: "primary",
      after: { status: "DISCONNECTED" },
    });
    refreshWhatsappPages();
    return { success: "Koneksi WhatsApp diputus. Sesi tetap tersimpan untuk disambungkan kembali." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function logoutWhatsappAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("whatsapp.manage");
    await getWhatsappProvider().logout();
    await writeAudit({
      actorId: user.id,
      action: "whatsapp.logout",
      entity: "WhatsappConnection",
      entityId: "primary",
      after: { status: "LOGGED_OUT" },
    });
    refreshWhatsappPages();
    return { success: "WhatsApp telah diputuskan (logout). Sesi lama dihapus; hubungkan ulang dengan scan QR baru." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const sendSchema = z.object({
  customerId: z.string().min(1, "Pelanggan tidak ditemukan."),
  idempotencyKey: z.string().trim().min(8, "Kunci permintaan tidak valid.").max(120),
});

export async function sendBillingWhatsappAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("whatsapp.send");
    const parsed = sendSchema.safeParse({
      customerId: formData.get("customerId"),
      idempotencyKey: formData.get("idempotencyKey"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const result = await sendBillingToCustomer({
      customerId: parsed.data.customerId,
      userId: user.id,
      idempotencyKey: parsed.data.idempotencyKey,
    });

    await writeAudit({
      actorId: user.id,
      action: "whatsapp.send",
      entity: "WhatsappMessageLog",
      entityId: result.logId ?? null,
      after: { customerId: parsed.data.customerId, ok: result.ok, status: result.status ?? null },
      reason: result.ok ? null : result.message,
    });
    refreshWhatsappPages();
    return result.ok ? { success: result.message } : { error: result.message };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function retryWhatsappAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("whatsapp.send");
    const logId = String(formData.get("logId") ?? "").trim();
    const key = String(formData.get("idempotencyKey") ?? "").trim();
    if (!logId) return { error: "Riwayat pengiriman tidak ditemukan." };

    const old = await prisma.whatsappMessageLog.findUnique({
      where: { id: logId },
      select: { id: true, customerId: true, status: true },
    });
    if (!old) return { error: "Riwayat pengiriman tidak ditemukan." };

    const enqueued = await enqueueBillingMessage({
      customerId: old.customerId,
      userId: user.id,
      idempotencyKey: key || undefined,
      retryOfId: old.id,
      bypassGuards: true,
    });
    let result: ActionState;
    if (!enqueued.ok) {
      result = { error: enqueued.message };
    } else {
      if (enqueued.logId) await processQueue({ limit: 3 });
      const fresh = enqueued.logId
        ? await prisma.whatsappMessageLog.findUnique({ where: { id: enqueued.logId }, select: { status: true, error: true } })
        : null;
      result = fresh
        ? fresh.status === "SENT" || fresh.status === "DELIVERED" || fresh.status === "READ"
          ? { success: "Kirim ulang berhasil: tagihan telah dikirim ke WhatsApp pelanggan." }
          : fresh.status === "QUEUED" || fresh.status === "SENDING"
            ? { success: "Kirim ulang masuk antrean; menunggu koneksi WhatsApp." }
            : { error: `Kirim ulang gagal. ${fresh.error ?? "Silakan periksa koneksi WhatsApp atau nomor pelanggan."}` }
        : { success: enqueued.message };
    }

    await writeAudit({
      actorId: user.id,
      action: "whatsapp.retry",
      entity: "WhatsappMessageLog",
      entityId: enqueued.logId ?? null,
      after: { retryOfId: old.id, ok: !result.error },
      reason: result.error ?? null,
    });
    refreshWhatsappPages();
    revalidatePath(`/whatsapp/riwayat/${logId}`);
    return result;
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const settingsSchema = z.object({
  paymentInfo: z.string().trim().max(1000, "Informasi pembayaran maksimal 1000 karakter.").optional(),
  contact: z.string().trim().max(120, "Nomor kontak maksimal 120 karakter.").optional(),
  rateLimitMinutes: z.coerce.number().int().min(0).max(10080),
  duplicateWindowMinutes: z.coerce.number().int().min(0).max(43200),
  maxAttempts: z.coerce.number().int().min(1).max(10),
});

export async function saveWhatsappSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("whatsapp.manage");
    const parsed = settingsSchema.safeParse({
      paymentInfo: formData.get("paymentInfo") ?? "",
      contact: formData.get("contact") ?? "",
      rateLimitMinutes: formData.get("rateLimitMinutes") ?? 30,
      duplicateWindowMinutes: formData.get("duplicateWindowMinutes") ?? 720,
      maxAttempts: formData.get("maxAttempts") ?? 3,
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
    const d = parsed.data;

    await setSetting(SETTING_KEYS.whatsappPaymentInfo, d.paymentInfo ?? "");
    await setSetting(SETTING_KEYS.whatsappContact, d.contact ?? "");
    await setSetting(SETTING_KEYS.whatsappRateLimitMinutes, d.rateLimitMinutes);
    await setSetting(SETTING_KEYS.whatsappDuplicateWindowMinutes, d.duplicateWindowMinutes);
    await setSetting(SETTING_KEYS.whatsappMaxAttempts, d.maxAttempts);

    await writeAudit({
      actorId: user.id,
      action: "whatsapp.settings.update",
      entity: "SystemSetting",
      entityId: "whatsapp",
      after: {
        rateLimitMinutes: d.rateLimitMinutes,
        duplicateWindowMinutes: d.duplicateWindowMinutes,
        maxAttempts: d.maxAttempts,
      },
    });
    refreshWhatsappPages();
    return { success: "Pengaturan WhatsApp disimpan." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const templateSchema = z.object({
  main: z.string().min(1, "Isi template utama tidak boleh kosong.").max(6000, "Template utama terlalu panjang."),
  item: z.string().min(1, "Isi format rincian tidak boleh kosong.").max(2000, "Format rincian terlalu panjang."),
});

export async function saveWhatsappTemplateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("whatsapp.manage");
    const parsed = templateSchema.safeParse({
      main: formData.get("main"),
      item: formData.get("item"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const mainCheck = checkTemplate(parsed.data.main, MAIN_PLACEHOLDERS, {
      required: REQUIRED_MAIN_PLACEHOLDERS,
      label: "template utama",
    });
    const itemCheck = checkTemplate(parsed.data.item, ITEM_PLACEHOLDERS, { label: "format rincian" });
    if (!mainCheck.ok) return { error: mainCheck.errors.join(" ") };
    if (!itemCheck.ok) return { error: itemCheck.errors.join(" ") };

    await ensureDefaultTemplates();
    await prisma.$transaction([
      prisma.whatsappTemplate.upsert({
        where: { name: TEMPLATE_BILLING },
        create: { name: TEMPLATE_BILLING, content: parsed.data.main, updatedById: user.id },
        update: { content: parsed.data.main, updatedById: user.id },
      }),
      prisma.whatsappTemplate.upsert({
        where: { name: TEMPLATE_BILLING_ITEM },
        create: { name: TEMPLATE_BILLING_ITEM, content: parsed.data.item, updatedById: user.id },
        update: { content: parsed.data.item, updatedById: user.id },
      }),
    ]);

    await writeAudit({
      actorId: user.id,
      action: "whatsapp.template.update",
      entity: "WhatsappTemplate",
      entityId: TEMPLATE_BILLING,
    });
    refreshWhatsappPages();
    const warnings = [...mainCheck.warnings, ...itemCheck.warnings];
    return {
      success: warnings.length > 0 ? `Template disimpan. Catatan: ${warnings.join(" ")}` : "Template pesan disimpan.",
    };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export type TemplatePreviewState = ActionState & { preview?: string; warnings?: string[] };

export async function previewWhatsappTemplateAction(
  _prev: TemplatePreviewState,
  formData: FormData
): Promise<TemplatePreviewState> {
  try {
    await requirePermission("whatsapp.manage");
    const main = String(formData.get("main") ?? "");
    const item = String(formData.get("item") ?? "");
    const mainCheck = checkTemplate(main, MAIN_PLACEHOLDERS, {
      required: REQUIRED_MAIN_PLACEHOLDERS,
      label: "template utama",
    });
    const itemCheck = checkTemplate(item, ITEM_PLACEHOLDERS, { label: "format rincian" });
    const settings = await getSettings();
    const warnings = [...mainCheck.warnings, ...itemCheck.warnings];
    if (!settings.whatsappPaymentInfo) warnings.push("Informasi pembayaran belum diatur (menu Integrasi WhatsApp).");
    if (!settings.whatsappContact) warnings.push("Nomor kontak PAM belum diatur.");
    if (!mainCheck.ok || !itemCheck.ok) {
      return { error: [...mainCheck.errors, ...itemCheck.errors].join(" "), warnings };
    }
    const preview = renderBillingMessage(
      main,
      item,
      sampleBillingData(
        settings.whatsappPaymentInfo ?? "",
        settings.whatsappContact ?? "",
        settings.orgName ?? "PAM Mandiri Annur"
      )
    );
    return { preview, warnings };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function setWhatsappConsentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("customer.write");
    const customerId = String(formData.get("customerId") ?? "").trim();
    const optIn = String(formData.get("optIn") ?? "") === "1";
    if (!customerId) return { error: "Pelanggan tidak ditemukan." };

    const customer = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true } });
    if (!customer) return { error: "Pelanggan tidak ditemukan." };

    const before = await prisma.whatsappConsent.findUnique({ where: { customerId } });
    await setConsent(customerId, optIn, optIn ? `Konfirmasi pelanggan (dicatat oleh ${user.name})` : `Dicabut oleh ${user.name}`);

    await writeAudit({
      actorId: user.id,
      action: "whatsapp.consent.update",
      entity: "WhatsappConsent",
      entityId: customerId,
      before: before ? { optIn: before.optIn } : null,
      after: { optIn },
    });
    revalidatePath(`/pelanggan/${customerId}`);
    revalidatePath("/tagihan");
    return { success: optIn ? "Persetujuan WhatsApp pelanggan dicatat." : "Persetujuan WhatsApp pelanggan dicabut." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
