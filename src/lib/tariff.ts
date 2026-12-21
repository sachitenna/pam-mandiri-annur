import "server-only";

import type { MinimumPolicy, TariffType } from "@prisma/client";
import { percentOf } from "./money";

export type TariffTierInput = {
  id: string;
  fromM3: number;
  toM3: number | null;
  pricePerM3: number;
  sortOrder: number;
};

export type TariffPlanInput = {
  id: string;
  name: string;
  type: TariffType;
  pricePerM3: number;
  minimumPolicy: MinimumPolicy;
  minimumVolume: number;
  minimumAmount: number;
  adminFee: number;
  maintenanceFee: number;
  penaltyEnabled: boolean;
  penaltyPercent: number;
  penaltyFlat: number;
  taxPercent: number;
  tiers: TariffTierInput[];
};

export type TariffLine = {
  label: string;
  kind: "WATER" | "ADMIN" | "MAINTENANCE" | "ADDITIONAL" | "PENALTY" | "TAX" | "DISCOUNT";
  amount: number;
  meta?: Record<string, number>;
};

export type TariffResult = {
  usage: number;
  billableVolume: number;
  waterCharge: number;
  adminFee: number;
  maintenanceFee: number;
  penalty: number;
  tax: number;
  subtotal: number;
  total: number;
  lines: TariffLine[];
  snapshot: Record<string, unknown>;
};

/**
 * Hitung komponen air dari tier progresif (blok) atau tarif flat.
 * Semua nominal integer Rupiah. Tidak ada float.
 */
function computeWaterCharge(plan: TariffPlanInput, volume: number): { charge: number; lines: TariffLine[] } {
  if (volume <= 0) return { charge: 0, lines: [] };

  if (plan.type === "FLAT") {
    const charge = volume * plan.pricePerM3;
    return {
      charge,
      lines: [
        {
          label: `Pemakaian air ${volume} m3 x Rp${plan.pricePerM3}`,
          kind: "WATER",
          amount: charge,
          meta: { volume, pricePerM3: plan.pricePerM3 },
        },
      ],
    };
  }

  // PROGRESSIVE: blok berurutan berdasarkan sortOrder.
  const tiers = [...plan.tiers].sort((a, b) => a.sortOrder - b.sortOrder || a.fromM3 - b.fromM3);
  if (tiers.length === 0) {
    const charge = volume * plan.pricePerM3;
    return {
      charge,
      lines: [
        {
          label: `Pemakaian air ${volume} m3 x Rp${plan.pricePerM3}`,
          kind: "WATER",
          amount: charge,
          meta: { volume, pricePerM3: plan.pricePerM3 },
        },
      ],
    };
  }

  let remaining = volume;
  let charge = 0;
  const lines: TariffLine[] = [];

  for (const tier of tiers) {
    if (remaining <= 0) break;
    const blockStart = tier.fromM3;
    const blockEnd = tier.toM3 ?? Number.MAX_SAFE_INTEGER;
    const blockSize = blockEnd - blockStart + 1;
    if (blockSize <= 0) continue;
    const used = Math.min(remaining, blockSize);
    const amount = used * tier.pricePerM3;
    charge += amount;
    const rangeLabel = tier.toM3 === null ? `${tier.fromM3}+` : `${tier.fromM3}-${tier.toM3}`;
    lines.push({
      label: `Blok ${rangeLabel} m3: ${used} m3 x Rp${tier.pricePerM3}`,
      kind: "WATER",
      amount,
      meta: { from: tier.fromM3, to: tier.toM3 ?? 0, used, pricePerM3: tier.pricePerM3 },
    });
    remaining -= used;
  }

  // Jika volume melebihi cakupan blok terakhir, sisanya memakai harga blok terakhir.
  if (remaining > 0) {
    const last = tiers[tiers.length - 1];
    const amount = remaining * last.pricePerM3;
    charge += amount;
    lines.push({
      label: `Sisa ${remaining} m3 x Rp${last.pricePerM3}`,
      kind: "WATER",
      amount,
      meta: { used: remaining, pricePerM3: last.pricePerM3 },
    });
  }

  return { charge, lines };
}

/**
 * Terapkan kebijakan minimum pemakaian.
 * - NONE: tidak ada minimum
 * - VOLUME: volume ditagih minimal `minimumVolume` m3
 * - AMOUNT: total air minimal `minimumAmount` rupiah
 */
function applyMinimum(
  plan: TariffPlanInput,
  usage: number,
  waterCharge: number
): { billableVolume: number; waterCharge: number; note?: TariffLine } {
  if (plan.minimumPolicy === "VOLUME" && plan.minimumVolume > usage) {
    const recalculated = computeWaterCharge(plan, plan.minimumVolume);
    return {
      billableVolume: plan.minimumVolume,
      waterCharge: recalculated.charge,
      note: {
        label: `Pemakaian minimum ${plan.minimumVolume} m3 diterapkan`,
        kind: "WATER",
        amount: 0,
        meta: { minimumVolume: plan.minimumVolume, actualUsage: usage },
      },
    };
  }

  if (plan.minimumPolicy === "AMOUNT" && plan.minimumAmount > waterCharge) {
    return {
      billableVolume: usage,
      waterCharge: plan.minimumAmount,
      note: {
        label: `Tagihan minimum Rp${plan.minimumAmount} diterapkan`,
        kind: "WATER",
        amount: 0,
        meta: { minimumAmount: plan.minimumAmount, actualCharge: waterCharge },
      },
    };
  }

  return { billableVolume: usage, waterCharge };
}

export function calculateInvoice(params: {
  plan: TariffPlanInput;
  usage: number;
  additionalFee?: number;
  discount?: number;
  applyPenalty?: boolean;
}): TariffResult {
  const { plan, usage } = params;
  const additionalFee = params.additionalFee ?? 0;
  const discount = params.discount ?? 0;

  const water = computeWaterCharge(plan, usage);
  const minimum = applyMinimum(plan, usage, water.charge);

  const lines: TariffLine[] = [...water.lines];
  if (minimum.note) lines.push(minimum.note);

  const adminFee = plan.adminFee;
  const maintenanceFee = plan.maintenanceFee;
  const additional = additionalFee;

  if (adminFee > 0) lines.push({ label: "Biaya administrasi", kind: "ADMIN", amount: adminFee });
  if (maintenanceFee > 0)
    lines.push({ label: "Biaya pemeliharaan", kind: "MAINTENANCE", amount: maintenanceFee });
  if (additional > 0)
    lines.push({ label: "Biaya tambahan", kind: "ADDITIONAL", amount: additional });

  const subtotal = minimum.waterCharge + adminFee + maintenanceFee + additional;

  let penalty = 0;
  if (params.applyPenalty && plan.penaltyEnabled) {
    penalty = percentOf(subtotal, plan.penaltyPercent) + plan.penaltyFlat;
    if (penalty > 0) lines.push({ label: "Denda keterlambatan", kind: "PENALTY", amount: penalty });
  }

  const afterPenalty = subtotal + penalty;
  const tax = percentOf(afterPenalty, plan.taxPercent);
  if (tax > 0) lines.push({ label: `Pajak ${plan.taxPercent}%`, kind: "TAX", amount: tax });

  const discountAmount = Math.min(discount, afterPenalty + tax);
  if (discountAmount > 0)
    lines.push({ label: "Potongan", kind: "DISCOUNT", amount: -discountAmount });

  const total = afterPenalty + tax - discountAmount;

  return {
    usage,
    billableVolume: minimum.billableVolume,
    waterCharge: minimum.waterCharge,
    adminFee,
    maintenanceFee,
    penalty,
    tax,
    subtotal,
    total,
    lines,
    snapshot: {
      tariffPlanId: plan.id,
      tariffPlanName: plan.name,
      tariffType: plan.type,
      pricePerM3: plan.pricePerM3,
      minimumPolicy: plan.minimumPolicy,
      minimumVolume: plan.minimumVolume,
      minimumAmount: plan.minimumAmount,
      adminFee,
      maintenanceFee,
      penaltyPercent: plan.penaltyPercent,
      penaltyFlat: plan.penaltyFlat,
      taxPercent: plan.taxPercent,
      usage,
      billableVolume: minimum.billableVolume,
      lines,
      total,
      calculatedAt: new Date().toISOString(),
    },
  };
}

/** Total yang sudah dibayar untuk satu tagihan. */
export function paidAmount(allocations: { amount: number }[]): number {
  return allocations.reduce((sum, a) => sum + a.amount, 0);
}

export function invoiceOutstanding(invoice: { total: number; allocations: { amount: number }[] }): number {
  return Math.max(0, invoice.total - paidAmount(invoice.allocations));
}
