"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";

/** Kolom rupiah & angka meter di database bertipe INT4 (maks 2.147.483.647). */
const INT4_MAX = 2_147_483_647;
const TOO_BIG = `Angka terlalu besar. Maksimal ${INT4_MAX.toLocaleString("id-ID")}.`;

const rupiah = z.coerce
  .number({ error: "Masukkan angka yang valid." })
  .int("Gunakan angka bulat.")
  .min(0, "Nilai tidak boleh negatif.")
  .max(INT4_MAX, TOO_BIG);
const meter = z.coerce
  .number({ error: "Masukkan angka yang valid." })
  .int("Gunakan angka bulat.")
  .min(0, "Nilai tidak boleh negatif.")
  .max(INT4_MAX, TOO_BIG);

const tierSchema = z.object({
  fromM3: meter.min(0, "Batas awal blok tidak boleh negatif."),
  toM3: z.union([meter.min(1, "Batas akhir blok minimal 1."), z.literal("")]).optional(),
  pricePerM3: rupiah,
});

const planSchema = z.object({
  name: z.string().trim().min(3, "Nama paket minimal 3 karakter."),
  categoryId: z.string().trim().optional().nullable(),
  type: z.enum(["FLAT", "PROGRESSIVE"]),
  pricePerM3: rupiah.default(0),
  minimumPolicy: z.enum(["NONE", "VOLUME", "AMOUNT"]).default("NONE"),
  minimumVolume: meter.default(0),
  minimumAmount: rupiah.default(0),
  adminFee: rupiah.default(0),
  maintenanceFee: rupiah.default(0),
  penaltyEnabled: z.coerce.boolean().default(false),
  penaltyPercent: z.coerce.number().int().min(0).max(100).default(0),
  penaltyFlat: rupiah.default(0),
  taxPercent: z.coerce.number().int().min(0).max(100).default(0),
});

function flag(v: FormDataEntryValue | null): boolean {
  return v === "on" || v === "true" || v === "1";
}

/** Ambil tier dari field form bertingkat: tier_from_0, tier_to_0, tier_price_0, dst. */
function parseTiers(formData: FormData): { fromM3: number; toM3: number | null; pricePerM3: number }[] {
  const tiers: { fromM3: number; toM3: number | null; pricePerM3: number }[] = [];
  for (let i = 0; i < 12; i++) {
    const from = formData.get(`tier_from_${i}`);
    const price = formData.get(`tier_price_${i}`);
    if (from === null || price === null) continue;
    if (String(from).trim() === "" || String(price).trim() === "") continue;
    const to = formData.get(`tier_to_${i}`);
    const parsed = tierSchema.safeParse({ fromM3: from, toM3: to === null ? "" : to, pricePerM3: price });
    if (!parsed.success) {
      throw new Error(`VALIDATION: Blok tarif ke-${i + 1}: ${parsed.error.issues[0]?.message ?? "tidak valid"}`);
    }
    const toM3 = parsed.data.toM3 === "" || parsed.data.toM3 === undefined ? null : Number(parsed.data.toM3);
    if (toM3 !== null && toM3 < parsed.data.fromM3) {
      throw new Error(`VALIDATION: Blok tarif ke-${i + 1}: batas akhir lebih kecil dari batas awal.`);
    }
    tiers.push({ fromM3: parsed.data.fromM3, toM3, pricePerM3: parsed.data.pricePerM3 });
  }
  return tiers;
}

function validateTiers(type: "FLAT" | "PROGRESSIVE", tiers: { fromM3: number; toM3: number | null }[], pricePerM3: number) {
  if (type === "FLAT") {
    if (pricePerM3 <= 0) throw new Error("VALIDATION: Tarif flat memerlukan harga per m3 lebih dari nol.");
    return;
  }
  if (tiers.length === 0) throw new Error("VALIDATION: Tarif progresif memerlukan minimal satu blok.");
  const sorted = [...tiers].sort((a, b) => a.fromM3 - b.fromM3);
  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];
    if (i > 0) {
      const prev = sorted[i - 1];
      if (prev.toM3 === null) throw new Error("VALIDATION: Blok terbuka hanya boleh berada di urutan terakhir.");
      if (t.fromM3 !== prev.toM3 + 1) {
        throw new Error(`VALIDATION: Blok tarif tidak bersambung pada ${t.fromM3} m3 (blok sebelumnya berakhir di ${prev.toM3}).`);
      }
    }
  }
  if (sorted[sorted.length - 1].toM3 !== null) {
    throw new Error("VALIDATION: Blok terakhir harus tanpa batas akhir (kosongkan kolom 'sampai').");
  }
}

export async function createTariffPlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("tariff.write");
    const parsed = planSchema.safeParse({
      name: formData.get("name"),
      categoryId: formData.get("categoryId"),
      type: formData.get("type") ?? "FLAT",
      pricePerM3: formData.get("pricePerM3") ?? 0,
      minimumPolicy: formData.get("minimumPolicy") ?? "NONE",
      minimumVolume: formData.get("minimumVolume") ?? 0,
      minimumAmount: formData.get("minimumAmount") ?? 0,
      adminFee: formData.get("adminFee") ?? 0,
      maintenanceFee: formData.get("maintenanceFee") ?? 0,
      penaltyEnabled: flag(formData.get("penaltyEnabled")),
      penaltyPercent: formData.get("penaltyPercent") ?? 0,
      penaltyFlat: formData.get("penaltyFlat") ?? 0,
      taxPercent: formData.get("taxPercent") ?? 0,
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const tiers = parseTiers(formData);
    validateTiers(d.type, tiers, d.pricePerM3);

    if (d.minimumPolicy === "VOLUME" && d.minimumVolume <= 0) {
      return { error: "Kebijakan minimum volume memerlukan isi minimal volume lebih dari nol." };
    }
    if (d.minimumPolicy === "AMOUNT" && d.minimumAmount <= 0) {
      return { error: "Kebijakan minimum nominal memerlukan isi minimal nominal lebih dari nol." };
    }

    const created = await prisma.tariffPlan.create({
      data: {
        name: d.name,
        categoryId: d.categoryId && d.categoryId !== "" ? d.categoryId : null,
        type: d.type,
        pricePerM3: d.pricePerM3,
        minimumPolicy: d.minimumPolicy,
        minimumVolume: d.minimumVolume,
        minimumAmount: d.minimumAmount,
        adminFee: d.adminFee,
        maintenanceFee: d.maintenanceFee,
        penaltyEnabled: d.penaltyEnabled,
        penaltyPercent: d.penaltyPercent,
        penaltyFlat: d.penaltyFlat,
        taxPercent: d.taxPercent,
        tiers: {
          create: tiers.map((t, idx) => ({ ...t, sortOrder: idx })),
        },
      },
      select: { id: true, name: true },
    });

    await writeAudit({
      actorId: user.id,
      action: "tariff.create",
      entity: "TariffPlan",
      entityId: created.id,
      after: { name: created.name, type: d.type, tiers: tiers.length },
    });

    revalidatePath("/tarif");
    return { success: `Paket tarif "${created.name}" dibuat.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function toggleTariffPlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("tariff.write");
    const id = String(formData.get("id") ?? "");
    const plan = await prisma.tariffPlan.findUnique({ where: { id }, select: { active: true, name: true } });
    if (!plan) return { error: "Paket tarif tidak ditemukan." };

    await prisma.tariffPlan.update({ where: { id }, data: { active: !plan.active } });
    await writeAudit({
      actorId: user.id,
      action: plan.active ? "tariff.deactivate" : "tariff.activate",
      entity: "TariffPlan",
      entityId: id,
      before: { active: plan.active },
      after: { active: !plan.active },
    });

    revalidatePath("/tarif");
    return { success: `Paket "${plan.name}" ${plan.active ? "dinonaktifkan" : "diaktifkan"}.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

/** Tutup masa berlaku paket tarif agar tidak dipakai untuk tagihan baru. */
export async function retireTariffPlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("tariff.write");
    const id = String(formData.get("id") ?? "");
    const plan = await prisma.tariffPlan.findUnique({ where: { id }, select: { name: true, active: true } });
    if (!plan) return { error: "Paket tarif tidak ditemukan." };

    const inUse = await prisma.customer.count({ where: { tariffPlanId: id, status: "ACTIVE" } });
    if (inUse > 0) {
      return { error: `Tidak bisa diberlakukan: ${inUse} pelanggan aktif masih memakai paket ini. Pindahkan dulu ke paket lain.` };
    }

    await prisma.tariffPlan.update({
      where: { id },
      data: { active: false, effectiveTo: new Date() },
    });
    await writeAudit({
      actorId: user.id,
      action: "tariff.retire",
      entity: "TariffPlan",
      entityId: id,
      before: { active: plan.active },
      after: { active: false, effectiveTo: new Date().toISOString() },
    });

    revalidatePath("/tarif");
    return { success: `Paket "${plan.name}" dihentikan.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
