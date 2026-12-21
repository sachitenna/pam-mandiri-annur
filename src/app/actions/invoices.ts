"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";
import { calculateInvoice, type TariffPlanInput } from "@/lib/tariff";
import { nextInvoiceNo } from "@/lib/seq";
import { getSettings } from "@/lib/settings";

export type GenerateResult = {
  error?: string;
  success?: string;
  created?: number;
  skipped?: number;
  problems?: string[];
};

/** Ambil paket tarif efektif untuk seorang pelanggan. */
function effectivePlanId(customer: { tariffPlanId: string | null; categoryId: string | null }, plans: { id: string; categoryId: string | null }[]): string | null {
  if (customer.tariffPlanId) return customer.tariffPlanId;
  if (customer.categoryId) {
    const byCategory = plans.find((p) => p.categoryId === customer.categoryId);
    if (byCategory) return byCategory.id;
  }
  const generic = plans.find((p) => p.categoryId === null);
  return generic?.id ?? null;
}

export async function generateInvoicesAction(_prev: GenerateResult, formData: FormData): Promise<GenerateResult> {
  try {
    const user = await requirePermission("invoice.generate");
    const periodId = String(formData.get("periodId") ?? "");
    if (!periodId) return { error: "Periode wajib dipilih." };

    const settings = await getSettings();
    if (settings.dueDay === null) {
      return {
        error: "Tanggal jatuh tempo belum diatur. Isi dulu di halaman Pengaturan sebelum menerbitkan tagihan.",
      };
    }

    const period = await prisma.billingPeriod.findUnique({ where: { id: periodId } });
    if (!period) return { error: "Periode tidak ditemukan." };
    if (period.status === "CLOSED") return { error: `Periode ${period.name} sudah ditutup.` };

    const readings = await prisma.meterReading.findMany({
      where: { periodId, status: "APPROVED", invoice: null },
      include: {
        customer: { select: { id: true, name: true, customerNo: true, tariffPlanId: true, categoryId: true } },
        meter: { select: { serialNumber: true } },
      },
      orderBy: { customer: { customerNo: "asc" } },
    });

    if (readings.length === 0) {
      return { success: "Tidak ada pencatatan disetujui yang belum ditagih pada periode ini.", created: 0, skipped: 0 };
    }

    const plans = await prisma.tariffPlan.findMany({
      where: { active: true },
      include: { tiers: { orderBy: { sortOrder: "asc" } } },
    });

    // period.month tersimpan 1-12, sedangkan konstruktor Date memakai 0-11.
    const dueDate = new Date(period.year, period.month - 1, settings.dueDay);
    // Jatuh tempo mengikuti bulan periode; jika sudah lewat, tetap memakai tanggal yang dikonfigurasi.
    const planMap = new Map(plans.map((p) => [p.id, p]));

    const problems: string[] = [];
    let created = 0;

    for (const reading of readings) {
      const planId = effectivePlanId(reading.customer, plans);
      if (!planId) {
        problems.push(`${reading.customer.customerNo} ${reading.customer.name}: belum punya paket tarif.`);
        continue;
      }
      const plan = planMap.get(planId);
      if (!plan) {
        problems.push(`${reading.customer.customerNo} ${reading.customer.name}: paket tarif tidak aktif.`);
        continue;
      }

      const planInput: TariffPlanInput = {
        id: plan.id,
        name: plan.name,
        type: plan.type,
        pricePerM3: plan.pricePerM3,
        minimumPolicy: plan.minimumPolicy,
        minimumVolume: plan.minimumVolume,
        minimumAmount: plan.minimumAmount,
        adminFee: plan.adminFee,
        maintenanceFee: plan.maintenanceFee,
        penaltyEnabled: plan.penaltyEnabled,
        penaltyPercent: plan.penaltyPercent,
        penaltyFlat: plan.penaltyFlat,
        taxPercent: plan.taxPercent,
        tiers: plan.tiers.map((t) => ({
          id: t.id,
          fromM3: t.fromM3,
          toM3: t.toM3,
          pricePerM3: t.pricePerM3,
          sortOrder: t.sortOrder,
        })),
      };

      const result = calculateInvoice({ plan: planInput, usage: reading.usage });

      try {
        await prisma.$transaction(async (tx) => {
          // Cek ulang di dalam transaksi: cegah tagihan ganda bila dua permintaan berjalan bersamaan.
          const already = await tx.invoice.findUnique({ where: { readingId: reading.id }, select: { id: true } });
          if (already) throw new Error("SKIP");

          const invoiceNo = await nextInvoiceNo(tx, period);

          const invoice = await tx.invoice.create({
            data: {
              invoiceNo,
              customerId: reading.customerId,
              periodId,
              readingId: reading.id,
              tariffPlanId: plan.id,
              usage: result.usage,
              waterCharge: result.waterCharge,
              adminFee: result.adminFee,
              maintenanceFee: result.maintenanceFee,
              penalty: result.penalty,
              tax: result.tax,
              total: result.total,
              snapshot: result.snapshot as object,
              dueDate,
              status: "UNPAID",
              items: {
                create: result.lines.map((l) => ({ label: l.label, kind: l.kind, amount: l.amount })),
              },
            },
            select: { id: true, invoiceNo: true },
          });

          await tx.notification.create({
            data: {
              customerId: reading.customerId,
              type: "INVOICE_ISSUED",
              title: `Tagihan ${period.name} terbit`,
              body: `Nomor ${invoice.invoiceNo} sebesar Rp${result.total.toLocaleString("id-ID")}.`,
              link: `/tagihan`,
            },
          });
        });
        created += 1;
      } catch (e) {
        if (e instanceof Error && e.message === "SKIP") {
          continue;
        }
        problems.push(`${reading.customer.customerNo} ${reading.customer.name}: gagal dibuat (${e instanceof Error ? e.message : "kesalahan"})`);
      }
    }

    await writeAudit({
      actorId: user.id,
      action: "invoice.generate",
      entity: "BillingPeriod",
      entityId: periodId,
      after: { created, period: period.name, problems: problems.length },
    });

    revalidatePath("/tagihan");
    revalidatePath("/dashboard");

    if (created === 0) {
      return { error: `Tidak ada tagihan yang bisa diterbitkan. ${problems.length} masalah ditemukan.`, problems, created: 0, skipped: readings.length };
    }

    return {
      success: `${created} tagihan diterbitkan untuk periode ${period.name}.`,
      created,
      skipped: readings.length - created,
      problems,
    };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const cancelSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().min(5, "Alasan pembatalan wajib diisi minimal 5 karakter."),
});

export async function cancelInvoiceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("invoice.cancel");
    const parsed = cancelSchema.safeParse({ id: formData.get("id"), reason: formData.get("reason") });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const invoice = await prisma.invoice.findUnique({
      where: { id: parsed.data.id },
      select: { status: true, invoiceNo: true, total: true, _count: { select: { allocations: true } } },
    });
    if (!invoice) return { error: "Tagihan tidak ditemukan." };
    if (invoice.status === "CANCELLED") return { error: "Tagihan sudah dibatalkan." };
    if (invoice._count.allocations > 0) {
      return { error: "Tagihan sudah memiliki pembayaran. Batalkan pembayarannya terlebih dahulu, jangan hapus tagihan." };
    }

    await prisma.$transaction([
      prisma.invoice.update({
        where: { id: parsed.data.id },
        data: { status: "CANCELLED", cancelReason: parsed.data.reason },
      }),
    ]);

    await writeAudit({
      actorId: user.id,
      action: "invoice.cancel",
      entity: "Invoice",
      entityId: parsed.data.id,
      before: { status: invoice.status },
      after: { status: "CANCELLED" },
      reason: parsed.data.reason,
    });

    revalidatePath("/tagihan");
    return { success: `Tagihan ${invoice.invoiceNo} dibatalkan.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

/** Tandai tagihan lewat jatuh tempo. Dijalankan manual dari halaman tagihan. */
export async function markOverdueAction(_prev: ActionState): Promise<ActionState> {
  try {
    const user = await requirePermission("invoice.read");
    const now = new Date();
    const due = await prisma.invoice.updateMany({
      where: { status: { in: ["UNPAID", "PARTIAL"] }, dueDate: { lt: now } },
      data: { status: "OVERDUE" },
    });
    await writeAudit({
      actorId: user.id,
      action: "invoice.mark_overdue",
      entity: "Invoice",
      after: { count: due.count, at: now.toISOString() },
    });
    revalidatePath("/tagihan");
    return { success: `${due.count} tagihan ditandai lewat jatuh tempo.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

