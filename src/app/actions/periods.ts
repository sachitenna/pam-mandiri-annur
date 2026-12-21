"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";
import { NAMA_BULAN } from "@/lib/money";

const periodSchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  month: z.coerce.number().int().min(1).max(12),
});

export async function createPeriodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("invoice.generate");
    const parsed = periodSchema.safeParse({
      year: formData.get("year"),
      month: formData.get("month"),
    });
    if (!parsed.success) return { error: "Periode tidak valid." };

    const { year, month } = parsed.data;
    const existing = await prisma.billingPeriod.findUnique({ where: { year_month: { year, month } } });
    if (existing) return { error: `Periode ${NAMA_BULAN[month - 1]} ${year} sudah ada.` };

    const name = `${NAMA_BULAN[month - 1]} ${year}`;
    const created = await prisma.billingPeriod.create({
      data: { year, month, name, status: "OPEN" },
      select: { id: true, name: true },
    });

    await writeAudit({
      actorId: user.id,
      action: "period.create",
      entity: "BillingPeriod",
      entityId: created.id,
      after: { name: created.name },
    });

    revalidatePath("/pencatatan-meter");
    return { success: `Periode ${created.name} dibuka.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function closePeriodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("invoice.approve");
    const id = String(formData.get("id") ?? "");
    const period = await prisma.billingPeriod.findUnique({
      where: { id },
      select: { name: true, status: true, _count: { select: { readings: true } } },
    });
    if (!period) return { error: "Periode tidak ditemukan." };
    if (period.status === "CLOSED") return { error: "Periode sudah ditutup." };

    const pending = await prisma.meterReading.count({
      where: { periodId: id, status: { in: ["RECORDED", "NEEDS_REVIEW"] } },
    });

    await prisma.billingPeriod.update({ where: { id }, data: { status: "CLOSED" } });
    await writeAudit({
      actorId: user.id,
      action: "period.close",
      entity: "BillingPeriod",
      entityId: id,
      before: { status: period.status },
      after: { status: "CLOSED" },
      reason: pending > 0 ? `${pending} pencatatan belum disetujui saat penutupan` : null,
    });

    revalidatePath("/pencatatan-meter");
    return {
      success:
        pending > 0
          ? `Periode ${period.name} ditutup dengan catatan: ${pending} pencatatan belum disetujui.`
          : `Periode ${period.name} ditutup.`,
    };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function reopenPeriodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("invoice.approve");
    const id = String(formData.get("id") ?? "");
    const period = await prisma.billingPeriod.findUnique({
      where: { id },
      select: { name: true, status: true, _count: { select: { invoices: true } } },
    });
    if (!period) return { error: "Periode tidak ditemukan." };
    if (period._count.invoices > 0) {
      return { error: `Periode tidak dapat dibuka ulang: sudah ada ${period._count.invoices} tagihan terbit.` };
    }

    await prisma.billingPeriod.update({ where: { id }, data: { status: "OPEN" } });
    await writeAudit({
      actorId: user.id,
      action: "period.reopen",
      entity: "BillingPeriod",
      entityId: id,
      before: { status: period.status },
      after: { status: "OPEN" },
    });

    revalidatePath("/pencatatan-meter");
    return { success: `Periode ${period.name} dibuka kembali.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
