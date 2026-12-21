"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { nextCustomerNo } from "@/lib/seq";
import { humanizeError, type ActionState } from "@/lib/action-state";

const customerSchema = z.object({
  name: z.string().trim().min(2, "Nama pelanggan minimal 2 karakter."),
  phone: z.string().trim().max(30).optional().nullable(),
  address: z.string().trim().min(5, "Alamat minimal 5 karakter."),
  areaId: z.string().trim().optional().nullable(),
  categoryId: z.string().trim().optional().nullable(),
  tariffPlanId: z.string().trim().optional().nullable(),
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED", "ARCHIVED"]).default("ACTIVE"),
  notes: z.string().trim().max(1000).optional().nullable(),
  meterSerial: z.string().trim().max(60).optional().nullable(),
  meterSize: z.string().trim().max(30).optional().nullable(),
  initialReading: z.coerce.number().int().min(0, "Angka meter awal tidak boleh negatif.").default(0),
});

function nullable(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
}

export async function createCustomerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("customer.write");
    const parsed = customerSchema.safeParse({
      name: formData.get("name"),
      phone: formData.get("phone"),
      address: formData.get("address"),
      areaId: formData.get("areaId"),
      categoryId: formData.get("categoryId"),
      tariffPlanId: formData.get("tariffPlanId"),
      status: formData.get("status") ?? "ACTIVE",
      notes: formData.get("notes"),
      meterSerial: formData.get("meterSerial"),
      meterSize: formData.get("meterSize"),
      initialReading: formData.get("initialReading") ?? 0,
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const meterSerial = nullable(d.meterSerial);
    if (meterSerial) {
      const exists = await prisma.meter.findUnique({ where: { serialNumber: meterSerial } });
      if (exists) return { error: `Nomor meter "${meterSerial}" sudah dipakai pelanggan lain.` };
    }

    const created = await prisma.$transaction(async (tx) => {
      const customerNo = await nextCustomerNo(tx);

      const customer = await tx.customer.create({
        data: {
          customerNo,
          name: d.name,
          phone: nullable(d.phone),
          address: d.address,
          areaId: nullable(d.areaId),
          categoryId: nullable(d.categoryId),
          tariffPlanId: nullable(d.tariffPlanId),
          status: d.status,
          notes: nullable(d.notes),
        },
        select: { id: true, customerNo: true, name: true },
      });

      if (meterSerial) {
        await tx.meter.create({
          data: {
            customerId: customer.id,
            serialNumber: meterSerial,
            size: nullable(d.meterSize),
            initialReading: d.initialReading,
          },
        });
      }

      return customer;
    });

    await writeAudit({
      actorId: user.id,
      action: "customer.create",
      entity: "Customer",
      entityId: created.id,
      after: { customerNo: created.customerNo, name: created.name },
    });

    revalidatePath("/pelanggan");
    revalidatePath("/dashboard");
    return { success: `Pelanggan ${created.customerNo} — ${created.name} berhasil ditambahkan.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const updateSchema = customerSchema.partial().extend({
  id: z.string().min(1, "Pelanggan tidak dikenali."),
});

export async function updateCustomerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("customer.write");
    const parsed = updateSchema.safeParse({
      id: formData.get("id"),
      name: formData.get("name"),
      phone: formData.get("phone"),
      address: formData.get("address"),
      areaId: formData.get("areaId"),
      categoryId: formData.get("categoryId"),
      tariffPlanId: formData.get("tariffPlanId"),
      status: formData.get("status"),
      notes: formData.get("notes"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const before = await prisma.customer.findUnique({
      where: { id: d.id },
      select: { name: true, address: true, status: true, areaId: true, categoryId: true, tariffPlanId: true, phone: true, notes: true },
    });
    if (!before) return { error: "Pelanggan tidak ditemukan." };

    const after = {
      name: d.name ?? before.name,
      address: d.address ?? before.address,
      status: d.status ?? before.status,
      areaId: d.areaId === undefined ? before.areaId : nullable(d.areaId),
      categoryId: d.categoryId === undefined ? before.categoryId : nullable(d.categoryId),
      tariffPlanId: d.tariffPlanId === undefined ? before.tariffPlanId : nullable(d.tariffPlanId),
      phone: d.phone === undefined ? before.phone : nullable(d.phone),
      notes: d.notes === undefined ? before.notes : nullable(d.notes),
    };

    await prisma.customer.update({ where: { id: d.id }, data: after });

    await writeAudit({
      actorId: user.id,
      action: "customer.update",
      entity: "Customer",
      entityId: d.id,
      before,
      after,
    });

    revalidatePath("/pelanggan");
    revalidatePath(`/pelanggan/${d.id}`);
    return { success: "Perubahan pelanggan disimpan." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

/**
 * Arsip pelanggan: data tidak dihapus karena terhubung ke tagihan dan pembayaran.
 */
export async function archiveCustomerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("customer.delete");
    const id = String(formData.get("id") ?? "");
    const reason = String(formData.get("reason") ?? "").trim();
    if (!id) return { error: "Pelanggan tidak dikenali." };
    if (reason.length < 5) return { error: "Alasan pengarsipan wajib diisi minimal 5 karakter." };

    const customer = await prisma.customer.findUnique({ where: { id }, select: { status: true, customerNo: true, name: true } });
    if (!customer) return { error: "Pelanggan tidak ditemukan." };

    const openInvoices = await prisma.invoice.count({
      where: { customerId: id, status: { in: ["UNPAID", "PARTIAL", "OVERDUE", "PENDING_APPROVAL"] } },
    });
    if (openInvoices > 0) {
      return { error: `Tidak bisa diarsipkan: masih ada ${openInvoices} tagihan belum lunas.` };
    }

    await prisma.customer.update({ where: { id }, data: { status: "ARCHIVED" } });
    await writeAudit({
      actorId: user.id,
      action: "customer.archive",
      entity: "Customer",
      entityId: id,
      before: { status: customer.status },
      after: { status: "ARCHIVED" },
      reason,
    });

    revalidatePath("/pelanggan");
    return { success: `Pelanggan ${customer.customerNo} diarsipkan.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
