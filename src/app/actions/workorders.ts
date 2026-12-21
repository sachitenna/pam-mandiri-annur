"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";
import { nextWorkOrderNo } from "@/lib/seq";

const WORK_TYPES = [
  "Perbaikan kebocoran",
  "Pemasangan sambungan baru",
  "Penggantian meter",
  "Pemutusan sambungan",
  "Penyambungan kembali",
  "Pemeliharaan jaringan",
  "Lainnya",
];

const createSchema = z.object({
  customerId: z.string().optional().nullable(),
  type: z.string().trim().min(2, "Jenis pekerjaan wajib dipilih."),
  description: z.string().trim().min(5, "Deskripsi minimal 5 karakter.").max(1000),
  location: z.string().trim().max(200).optional().nullable(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
  assigneeId: z.string().optional().nullable(),
  scheduledAt: z.string().optional().nullable(),
});

export async function createWorkOrderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("workorder.write");
    const parsed = createSchema.safeParse({
      customerId: formData.get("customerId"),
      type: formData.get("type"),
      description: formData.get("description"),
      location: formData.get("location"),
      priority: formData.get("priority") || "NORMAL",
      assigneeId: formData.get("assigneeId"),
      scheduledAt: formData.get("scheduledAt"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };
    if (!WORK_TYPES.includes(parsed.data.type)) return { error: "Jenis pekerjaan tidak dikenal." };

    const d = parsed.data;
    const scheduledAt = d.scheduledAt ? new Date(d.scheduledAt) : null;
    if (scheduledAt && Number.isNaN(scheduledAt.getTime())) return { error: "Jadwal tidak valid." };

    let location = d.location?.trim() || null;
    if (d.customerId) {
      const customer = await prisma.customer.findUnique({
        where: { id: d.customerId },
        select: { id: true, status: true, address: true },
      });
      if (!customer) return { error: "Pelanggan tidak ditemukan." };
      if (!location) location = customer.address;
    }

    if (d.assigneeId) {
      const assignee = await prisma.user.findUnique({ where: { id: d.assigneeId }, select: { status: true } });
      if (!assignee || assignee.status !== "ACTIVE") return { error: "Petugas tidak valid atau tidak aktif." };
    }

    const created = await prisma.$transaction(async (tx) => {
      const workNo = await nextWorkOrderNo(tx);
      const wo = await tx.workOrder.create({
        data: {
          workNo,
          customerId: d.customerId || null,
          type: d.type,
          description: d.description,
          location,
          priority: d.priority,
          assigneeId: d.assigneeId || null,
          scheduledAt,
          status: d.assigneeId ? "ASSIGNED" : "DRAFT",
        },
        select: { id: true, workNo: true, assigneeId: true },
      });
      if (wo.assigneeId) {
        await tx.notification.create({
          data: {
            userId: wo.assigneeId,
            type: "WORKORDER_ASSIGNED",
            title: `Pekerjaan ${wo.workNo} ditugaskan`,
            body: d.description.slice(0, 160),
            link: `/pekerjaan-teknis/${wo.id}`,
          },
        });
      }
      return wo;
    });

    await writeAudit({
      actorId: user.id,
      action: "workorder.create",
      entity: "WorkOrder",
      entityId: created.id,
      after: { workNo: created.workNo, type: d.type, priority: d.priority },
    });

    revalidatePath("/pekerjaan-teknis");
    return { success: `Pekerjaan ${created.workNo} dibuat.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const updateSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["DRAFT", "ASSIGNED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]),
  completionNote: z.string().trim().max(1000).optional().nullable(),
  cost: z.coerce.number().int().min(0).optional(),
});

export async function updateWorkOrderAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("workorder.write");
    const parsed = updateSchema.safeParse({
      id: formData.get("id"),
      status: formData.get("status"),
      completionNote: formData.get("completionNote"),
      cost: formData.get("cost") || 0,
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const wo = await prisma.workOrder.findUnique({
      where: { id: d.id },
      select: { id: true, workNo: true, status: true, customerId: true },
    });
    if (!wo) return { error: "Pekerjaan tidak ditemukan." };
    if (wo.status === "CANCELLED") return { error: "Pekerjaan yang dibatalkan tidak bisa diubah." };
    if (d.status === "COMPLETED" && !d.completionNote?.trim()) {
      return { error: "Catatan penyelesaian wajib diisi saat menandai selesai." };
    }

    await prisma.workOrder.update({
      where: { id: wo.id },
      data: {
        status: d.status,
        completionNote: d.completionNote?.trim() || null,
        cost: d.cost ?? 0,
      },
    });

    await writeAudit({
      actorId: user.id,
      action: "workorder.status",
      entity: "WorkOrder",
      entityId: wo.id,
      before: { status: wo.status },
      after: { status: d.status, cost: d.cost },
      reason: d.completionNote ?? undefined,
    });

    revalidatePath("/pekerjaan-teknis");
    revalidatePath(`/pekerjaan-teknis/${wo.id}`);
    return { success: `Pekerjaan ${wo.workNo} diperbarui.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const materialSchema = z.object({
  workOrderId: z.string().min(1),
  itemId: z.string().min(1, "Barang wajib dipilih."),
  quantity: z.coerce.number().int().positive("Jumlah harus lebih dari nol."),
});

export async function addWorkOrderMaterialAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("workorder.write");
    const parsed = materialSchema.safeParse({
      workOrderId: formData.get("workOrderId"),
      itemId: formData.get("itemId"),
      quantity: formData.get("quantity"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const wo = await prisma.workOrder.findUnique({
      where: { id: d.workOrderId },
      select: { id: true, workNo: true, status: true },
    });
    if (!wo) return { error: "Pekerjaan tidak ditemukan." };
    if (wo.status === "CANCELLED" || wo.status === "COMPLETED") {
      return { error: "Pekerjaan sudah ditutup, material tidak bisa ditambah." };
    }

    await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findUnique({
        where: { id: d.itemId },
        select: { id: true, name: true, stock: true, unitCost: true, unit: true },
      });
      if (!item) throw new Error("NOT_FOUND: Barang tidak ditemukan.");
      if (item.stock < d.quantity) {
        throw new Error(`CONFLICT: Stok ${item.name} hanya ${item.stock} ${item.unit}.`);
      }

      const stockAfter = item.stock - d.quantity;
      await tx.inventoryItem.update({ where: { id: item.id }, data: { stock: stockAfter } });
      await tx.inventoryTransaction.create({
        data: {
          itemId: item.id,
          type: "OUT",
          quantity: d.quantity,
          stockAfter,
          note: `Pemakaian untuk ${wo.workNo}`,
          workOrderId: wo.id,
          createdById: user.id,
        },
      });
      await tx.workOrderMaterial.create({
        data: { workOrderId: wo.id, itemId: item.id, quantity: d.quantity, unitCost: item.unitCost },
      });
    });

    await writeAudit({
      actorId: user.id,
      action: "workorder.material",
      entity: "WorkOrder",
      entityId: wo.id,
      after: { itemId: d.itemId, quantity: d.quantity },
    });

    revalidatePath(`/pekerjaan-teknis/${wo.id}`);
    revalidatePath("/inventaris");
    return { success: "Material dicatat dan stok diperbarui." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
