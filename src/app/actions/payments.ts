"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";
import { nextPaymentNo } from "@/lib/seq";

const paymentSchema = z.object({
  customerId: z.string().min(1, "Pelanggan wajib dipilih."),
  amount: z.coerce.number().int().positive("Nominal pembayaran harus lebih dari nol."),
  methodId: z.string().min(1, "Metode pembayaran wajib dipilih."),
  cashAccountId: z.string().optional().nullable(),
  paidAt: z.string().optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  idempotencyKey: z.string().min(8, "Kunci idempotensi tidak valid."),
});

export async function recordPaymentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("payment.write");
    const parsed = paymentSchema.safeParse({
      customerId: formData.get("customerId"),
      amount: formData.get("amount"),
      methodId: formData.get("methodId"),
      cashAccountId: formData.get("cashAccountId"),
      paidAt: formData.get("paidAt"),
      notes: formData.get("notes"),
      idempotencyKey: formData.get("idempotencyKey"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;

    const duplicate = await prisma.payment.findUnique({
      where: { idempotencyKey: d.idempotencyKey },
      select: { paymentNo: true },
    });
    if (duplicate) {
      return { error: `Pembayaran ini sudah tercatat sebagai ${duplicate.paymentNo}. Tidak dicatat dua kali.` };
    }

    const customer = await prisma.customer.findUnique({
      where: { id: d.customerId },
      select: { id: true, name: true, customerNo: true, status: true },
    });
    if (!customer) return { error: "Pelanggan tidak ditemukan." };
    if (customer.status === "ARCHIVED") return { error: "Pelanggan sudah diarsipkan." };

    const paidAt = d.paidAt ? new Date(d.paidAt) : new Date();
    if (Number.isNaN(paidAt.getTime())) return { error: "Tanggal pembayaran tidak valid." };
    if (paidAt.getTime() > Date.now() + 60_000) return { error: "Tanggal pembayaran tidak boleh di masa depan." };

    const result = await prisma.$transaction(async (tx) => {
      const paymentNo = await nextPaymentNo(tx);

      const payment = await tx.payment.create({
        data: {
          paymentNo,
          customerId: d.customerId,
          amount: d.amount,
          methodId: d.methodId,
          cashAccountId: d.cashAccountId && d.cashAccountId !== "" ? d.cashAccountId : null,
          paidAt,
          receivedById: user.id,
          notes: d.notes?.trim() || null,
          idempotencyKey: d.idempotencyKey,
        },
        select: { id: true, paymentNo: true },
      });

      // Alokasikan ke tagihan tertua yang masih punya sisa.
      const openInvoices = await tx.invoice.findMany({
        where: { customerId: d.customerId, status: { in: ["UNPAID", "PARTIAL", "OVERDUE"] } },
        orderBy: [{ dueDate: "asc" }, { issuedAt: "asc" }],
        select: { id: true, total: true, invoiceNo: true, allocations: { select: { amount: true } } },
      });

      let remaining = d.amount;
      const applied: { invoiceNo: string; amount: number }[] = [];

      for (const inv of openInvoices) {
        if (remaining <= 0) break;
        const alreadyPaid = inv.allocations.reduce((s, a) => s + a.amount, 0);
        const outstanding = inv.total - alreadyPaid;
        if (outstanding <= 0) continue;

        const take = Math.min(remaining, outstanding);
        await tx.paymentAllocation.create({
          data: { paymentId: payment.id, invoiceId: inv.id, amount: take },
        });

        const newPaid = alreadyPaid + take;
        await tx.invoice.update({
          where: { id: inv.id },
          data: { status: newPaid >= inv.total ? "PAID" : "PARTIAL" },
        });

        applied.push({ invoiceNo: inv.invoiceNo, amount: take });
        remaining -= take;
      }

      await tx.notification.create({
        data: {
          customerId: d.customerId,
          type: "PAYMENT_RECEIVED",
          title: "Pembayaran diterima",
          body: `Nomor ${payment.paymentNo} sebesar Rp${d.amount.toLocaleString("id-ID")}.`,
          link: "/pembayaran",
        },
      });

      return { payment, applied, unallocated: remaining };
    });

    await writeAudit({
      actorId: user.id,
      action: "payment.create",
      entity: "Payment",
      entityId: result.payment.id,
      after: {
        paymentNo: result.payment.paymentNo,
        amount: d.amount,
        customer: customer.customerNo,
        allocations: result.applied,
        unallocated: result.unallocated,
      },
    });

    revalidatePath("/pembayaran");
    revalidatePath("/tagihan");
    revalidatePath("/dashboard");

    const parts = [`Pembayaran ${result.payment.paymentNo} tercatat.`];
    if (result.applied.length > 0) {
      parts.push(`Teralokasi ke ${result.applied.length} tagihan.`);
    }
    if (result.unallocated > 0) {
      parts.push(`Rp${result.unallocated.toLocaleString("id-ID")} belum teralokasi (kelebihan bayar).`);
    }
    return { success: parts.join(" ") };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const voidSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().min(5, "Alasan pembatalan wajib diisi minimal 5 karakter."),
});

/**
 * Pembatalan pembayaran: data tidak dihapus. Status menjadi VOID dan
 * alokasi dilepas, tagihan kembali ke status belum lunas.
 */
export async function voidPaymentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("payment.void");
    const parsed = voidSchema.safeParse({ id: formData.get("id"), reason: formData.get("reason") });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const payment = await prisma.payment.findUnique({
      where: { id: parsed.data.id },
      select: {
        id: true,
        paymentNo: true,
        status: true,
        amount: true,
        allocations: { select: { id: true, invoiceId: true, amount: true } },
      },
    });
    if (!payment) return { error: "Pembayaran tidak ditemukan." };
    if (payment.status === "VOID") return { error: "Pembayaran ini sudah dibatalkan." };

    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: "VOID", voidReason: parsed.data.reason, voidedById: user.id, voidedAt: new Date() },
      });

      for (const alloc of payment.allocations) {
        const invoice = await tx.invoice.findUnique({
          where: { id: alloc.invoiceId },
          select: { id: true, total: true, allocations: { select: { amount: true, payment: { select: { status: true } } } } },
        });
        if (!invoice) continue;
        const stillPaid = invoice.allocations
          .filter((a) => a.payment.status === "POSTED")
          .reduce((s, a) => s + a.amount, 0);
        await tx.invoice.update({
          where: { id: invoice.id },
          data: { status: stillPaid <= 0 ? "UNPAID" : stillPaid >= invoice.total ? "PAID" : "PARTIAL" },
        });
      }

      await tx.paymentAllocation.deleteMany({ where: { paymentId: payment.id } });
    });

    await writeAudit({
      actorId: user.id,
      action: "payment.void",
      entity: "Payment",
      entityId: payment.id,
      before: { status: payment.status, amount: payment.amount },
      after: { status: "VOID" },
      reason: parsed.data.reason,
    });

    revalidatePath("/pembayaran");
    revalidatePath("/tagihan");
    revalidatePath("/dashboard");
    return { success: `Pembayaran ${payment.paymentNo} dibatalkan. Alokasi dilepas dan tagihan diperbarui.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

