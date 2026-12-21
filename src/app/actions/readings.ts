"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";

const recordSchema = z.object({
  periodId: z.string().min(1, "Periode wajib dipilih."),
  customerId: z.string().min(1, "Pelanggan wajib dipilih."),
  meterId: z.string().min(1, "Meter wajib dipilih."),
  reading: z.coerce.number().int().min(0, "Angka meter tidak boleh negatif."),
  notes: z.string().trim().max(500).optional().nullable(),
});

/** Ambil angka meter terakhir yang sah untuk satu meter. */
/**
 * Angka meter terakhir sebelum periode yang sedang dicatat.
 *
 * `excludeId` membuang baris yang sedang dikoreksi: tanpa itu, koreksi pada
 * periode yang sama akan memakai angka koreksi sebelumnya sebagai "awal",
 * sehingga pemakaiannya salah (mis. 12 → 13 tercatat 1 m3, bukan 13 m3).
 * `before` membatasi pembanding ke periode sebelumnya saja, agar pencatatan
 * periode lama yang menyusul tidak memakai periode berikutnya sebagai awal.
 */
async function lastReading(
  meterId: string,
  fallback: number,
  opts?: { excludeId?: string; before?: { year: number; month: number } }
): Promise<number> {
  const last = await prisma.meterReading.findFirst({
    where: {
      meterId,
      status: { in: ["RECORDED", "NEEDS_REVIEW", "APPROVED"] },
      ...(opts?.excludeId ? { id: { not: opts.excludeId } } : {}),
      ...(opts?.before
        ? {
            period: {
              OR: [
                { year: { lt: opts.before.year } },
                { year: opts.before.year, month: { lt: opts.before.month } },
              ],
            },
          }
        : {}),
    },
    orderBy: [{ period: { year: "desc" } }, { period: { month: "desc" } }, { recordedAt: "desc" }],
    select: { reading: true },
  });
  return last?.reading ?? fallback;
}

/** Rata-rata pemakaian historis untuk mendeteksi lonjakan. */
async function averageUsage(customerId: string): Promise<number | null> {
  const rows = await prisma.meterReading.findMany({
    where: { customerId, status: "APPROVED" },
    orderBy: { recordedAt: "desc" },
    take: 6,
    select: { usage: true },
  });
  if (rows.length < 3) return null;
  const total = rows.reduce((s, r) => s + r.usage, 0);
  return Math.round(total / rows.length);
}

export async function recordReadingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("reading.write");
    const parsed = recordSchema.safeParse({
      periodId: formData.get("periodId"),
      customerId: formData.get("customerId"),
      meterId: formData.get("meterId"),
      reading: formData.get("reading"),
      notes: formData.get("notes"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;

    const [period, meter, existing] = await Promise.all([
      prisma.billingPeriod.findUnique({
        where: { id: d.periodId },
        select: { status: true, name: true, year: true, month: true },
      }),
      prisma.meter.findUnique({
        where: { id: d.meterId },
        select: { id: true, customerId: true, initialReading: true, status: true },
      }),
      prisma.meterReading.findUnique({
        where: { periodId_customerId: { periodId: d.periodId, customerId: d.customerId } },
        select: { id: true, status: true },
      }),
    ]);

    if (!period) return { error: "Periode tidak ditemukan." };
    if (period.status === "CLOSED") return { error: `Periode ${period.name} sudah ditutup.` };
    if (!meter || meter.customerId !== d.customerId) return { error: "Meter tidak terdaftar pada pelanggan ini." };
    if (meter.status !== "ACTIVE") return { error: "Meter tidak berstatus aktif." };
    if (existing && existing.status === "APPROVED") {
      return { error: "Pencatatan periode ini sudah disetujui dan tidak dapat diubah." };
    }

    const prev = await lastReading(d.meterId, meter.initialReading, {
      excludeId: existing?.id,
      before: { year: period.year, month: period.month },
    });
    const usage = d.reading - prev;

    if (usage < 0) {
      return {
        error: `Angka meter (${d.reading}) lebih kecil dari pembacaan sebelumnya (${prev}). Periksa kemungkinan meter rusak atau diganti sebelum menyimpan.`,
      };
    }

    const avg = await averageUsage(d.customerId);
    let anomaly: string | null = null;
    if (usage === 0) anomaly = "ZERO_USAGE";
    else if (avg !== null && usage > avg * 2) anomaly = "HIGH_USAGE";

    const status = anomaly ? "NEEDS_REVIEW" : "RECORDED";

    const saved = await prisma.meterReading.upsert({
      where: { periodId_customerId: { periodId: d.periodId, customerId: d.customerId } },
      create: {
        periodId: d.periodId,
        customerId: d.customerId,
        meterId: d.meterId,
        prevReading: prev,
        reading: d.reading,
        usage,
        notes: d.notes?.trim() || null,
        status,
        anomalyFlag: anomaly,
        recordedById: user.id,
      },
      update: {
        prevReading: prev,
        reading: d.reading,
        usage,
        notes: d.notes?.trim() || null,
        status,
        anomalyFlag: anomaly,
        recordedById: user.id,
        recordedAt: new Date(),
        verifiedById: null,
        verifiedAt: null,
        reviewNote: null,
      },
      select: { id: true, usage: true },
    });

    await writeAudit({
      actorId: user.id,
      action: existing ? "reading.update" : "reading.record",
      entity: "MeterReading",
      entityId: saved.id,
      after: { period: period.name, prev, reading: d.reading, usage, anomaly },
    });

    revalidatePath("/pencatatan-meter");
    if (anomaly === "HIGH_USAGE") {
      return { success: `Tersimpan. Pemakaian ${usage} m3 jauh di atas rata-rata (${avg} m3) — masuk daftar tinjauan.` };
    }
    if (anomaly === "ZERO_USAGE") {
      return { success: "Tersimpan. Pemakaian nol ditandai untuk ditinjau." };
    }
    return { success: `Pencatatan tersimpan. Pemakaian ${usage} m3.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function reviewReadingAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("reading.verify");
    const id = String(formData.get("id") ?? "");
    const decision = String(formData.get("decision") ?? "");
    const note = String(formData.get("note") ?? "").trim();

    if (decision !== "APPROVE" && decision !== "REJECT") return { error: "Keputusan tidak dikenali." };
    if (decision === "REJECT" && note.length < 5) {
      return { error: "Alasan penolakan wajib diisi minimal 5 karakter." };
    }

    const reading = await prisma.meterReading.findUnique({
      where: { id },
      select: { status: true, usage: true, periodId: true, customerId: true },
    });
    if (!reading) return { error: "Pencatatan tidak ditemukan." };
    if (reading.status === "APPROVED") return { error: "Pencatatan ini sudah disetujui." };

    if (decision === "APPROVE") {
      const period = await prisma.billingPeriod.findUnique({ where: { id: reading.periodId }, select: { status: true } });
      if (period?.status === "CLOSED") return { error: "Periode sudah ditutup; buka kembali sebelum menyetujui." };

      await prisma.meterReading.update({
        where: { id },
        data: { status: "APPROVED", verifiedById: user.id, verifiedAt: new Date(), reviewNote: note || null },
      });
      await prisma.readingAssignment.updateMany({
        where: { periodId: reading.periodId, customerId: reading.customerId },
        data: { status: "COMPLETED" },
      });
    } else {
      await prisma.meterReading.update({
        where: { id },
        data: { status: "REJECTED", verifiedById: user.id, verifiedAt: new Date(), reviewNote: note },
      });
      await prisma.notification.create({
        data: {
          type: "READING_REJECTED",
          title: "Pencatatan meter ditolak",
          body: note,
          link: "/pencatatan-meter",
        },
      });
    }

    await writeAudit({
      actorId: user.id,
      action: decision === "APPROVE" ? "reading.approve" : "reading.reject",
      entity: "MeterReading",
      entityId: id,
      before: { status: reading.status },
      after: { status: decision === "APPROVE" ? "APPROVED" : "REJECTED" },
      reason: note || null,
    });

    revalidatePath("/pencatatan-meter");
    return { success: decision === "APPROVE" ? "Pencatatan disetujui." : "Pencatatan ditolak dan dikembalikan." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
