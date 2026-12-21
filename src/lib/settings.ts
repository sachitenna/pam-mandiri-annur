import "server-only";

import { prisma } from "./db";
import type { Prisma } from "@prisma/client";

/**
 * Pengaturan sistem. Tidak ada nilai bisnis yang ditanam di kode:
 * jatuh tempo, identitas organisasi, dan kebijakan tagihan wajib diisi administrator
 * lewat alur onboarding sebelum tagihan pertama diterbitkan.
 */

export const SETTING_KEYS = {
  orgName: "org.name",
  orgAddress: "org.address",
  orgPhone: "org.phone",
  orgLogoUrl: "org.logoUrl",
  dueDay: "billing.dueDay",
  invoiceFooter: "billing.footer",
  currency: "billing.currency",
  onboardingDone: "onboarding.completed",
  whatsappPaymentInfo: "whatsapp.paymentInfo",
  whatsappContact: "whatsapp.contact",
  whatsappRateLimitMinutes: "whatsapp.rateLimitMinutes",
  whatsappDuplicateWindowMinutes: "whatsapp.duplicateWindowMinutes",
  whatsappMaxAttempts: "whatsapp.maxAttempts",
} as const;

export type AppSettings = {
  orgName: string | null;
  orgAddress: string | null;
  orgPhone: string | null;
  orgLogoUrl: string | null;
  dueDay: number | null;
  invoiceFooter: string | null;
  onboardingDone: boolean;
  whatsappPaymentInfo: string | null;
  whatsappContact: string | null;
  whatsappRateLimitMinutes: number;
  whatsappDuplicateWindowMinutes: number;
  whatsappMaxAttempts: number;
};

const DEFAULTS: AppSettings = {
  orgName: null,
  orgAddress: null,
  orgPhone: null,
  orgLogoUrl: null,
  dueDay: null,
  invoiceFooter: null,
  onboardingDone: false,
  whatsappPaymentInfo: null,
  whatsappContact: null,
  whatsappRateLimitMinutes: 30,
  whatsappDuplicateWindowMinutes: 720,
  whatsappMaxAttempts: 3,
};

function asString(v: Prisma.JsonValue | undefined): string | null {
  return typeof v === "string" && v.trim() !== "" ? v : null;
}

function asNumber(v: Prisma.JsonValue | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export async function getSettings(): Promise<AppSettings> {
  const rows = await prisma.systemSetting.findMany();
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const dueDay = asNumber(map.get(SETTING_KEYS.dueDay));

  return {
    orgName: asString(map.get(SETTING_KEYS.orgName)) ?? DEFAULTS.orgName,
    orgAddress: asString(map.get(SETTING_KEYS.orgAddress)) ?? DEFAULTS.orgAddress,
    orgPhone: asString(map.get(SETTING_KEYS.orgPhone)) ?? DEFAULTS.orgPhone,
    orgLogoUrl: asString(map.get(SETTING_KEYS.orgLogoUrl)) ?? DEFAULTS.orgLogoUrl,
    dueDay: dueDay !== null && dueDay >= 1 && dueDay <= 28 ? dueDay : null,
    invoiceFooter: asString(map.get(SETTING_KEYS.invoiceFooter)) ?? DEFAULTS.invoiceFooter,
    onboardingDone: map.get(SETTING_KEYS.onboardingDone) === true,
    whatsappPaymentInfo: asString(map.get(SETTING_KEYS.whatsappPaymentInfo)) ?? DEFAULTS.whatsappPaymentInfo,
    whatsappContact:
      asString(map.get(SETTING_KEYS.whatsappContact)) ?? asString(map.get(SETTING_KEYS.orgPhone)) ?? DEFAULTS.whatsappContact,
    whatsappRateLimitMinutes: clampNumber(
      asNumber(map.get(SETTING_KEYS.whatsappRateLimitMinutes)),
      0,
      7 * 24 * 60,
      DEFAULTS.whatsappRateLimitMinutes
    ),
    whatsappDuplicateWindowMinutes: clampNumber(
      asNumber(map.get(SETTING_KEYS.whatsappDuplicateWindowMinutes)),
      0,
      30 * 24 * 60,
      DEFAULTS.whatsappDuplicateWindowMinutes
    ),
    whatsappMaxAttempts: clampNumber(asNumber(map.get(SETTING_KEYS.whatsappMaxAttempts)), 1, 10, DEFAULTS.whatsappMaxAttempts),
  };
}

function clampNumber(value: number | null, min: number, max: number, fallback: number): number {
  if (value === null || !Number.isFinite(value)) return fallback;
  const n = Math.round(value);
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

/**
 * Konfigurasi minimum agar tagihan boleh diterbitkan.
 * Tanpa ini, alur terbit tagihan diblokir — bukan diam-diam memakai angka karangan.
 */
export type ConfigStatus = {
  ready: boolean;
  problems: string[];
};

export function checkBillingReady(settings: AppSettings, counts: { tariffs: number; customers: number }): ConfigStatus {
  const problems: string[] = [];
  if (!settings.orgName) problems.push("Nama organisasi belum diisi.");
  if (settings.dueDay === null) problems.push("Tanggal jatuh tempo tagihan belum diatur (1-28).");
  if (counts.tariffs === 0) problems.push("Belum ada tarif air aktif.");
  if (counts.customers === 0) problems.push("Belum ada pelanggan terdaftar.");
  return { ready: problems.length === 0, problems };
}

export async function setSetting(key: string, value: Prisma.InputJsonValue): Promise<void> {
  await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}
