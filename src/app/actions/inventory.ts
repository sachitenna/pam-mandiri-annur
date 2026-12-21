"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";

const itemSchema = z.object({
  code: z.string().trim().min(1, "Kode barang wajib diisi.").max(30),
  name: z.string().trim().min(2, "Nama barang minimal 2 karakter.").max(120),
  category: z.string().trim().min(2, "Kategori wajib diisi.").max(60),
  unit: z.string().trim().min(1, "Satuan wajib diisi.").max(20),
  minStock: z.coerce.number().int().min(0).default(0),
  location: z.string().trim().max(120).optional().nullable(),
  unitCost: z.coerce.number().int().min(0).default(0),
});

export async function createInventoryItemAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("inventory.write");
    const parsed = itemSchema.safeParse({
      code: formData.get("code"),
      name: formData.get("name"),
      category: formData.get("category"),
      unit: formData.get("unit"),
      minStock: formData.get("minStock") || 0,
      location: formData.get("location"),
      unitCost: formData.get("unitCost") || 0,
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const existing = await prisma.inventoryItem.findUnique({ where: { code: d.code } });
    if (existing) return { error: `Kode ${d.code} sudah dipakai barang lain.` };

    const created = await prisma.inventoryItem.create({
      data: {
        code: d.code,
        name: d.name,
        category: d.category,
        unit: d.unit,
        minStock: d.minStock,
        location: d.location?.trim() || null,
        unitCost: d.unitCost,
        stock: 0,
      },
      select: { id: true, code: true, name: true },
    });

    await writeAudit({
      actorId: user.id,
      action: "inventory_item.create",
      entity: "InventoryItem",
      entityId: created.id,
      after: { code: created.code, name: created.name },
    });

    revalidatePath("/inventaris");
    return { success: `Barang ${created.name} (${created.code}) ditambahkan dengan stok 0.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const stockSchema = z.object({
  itemId: z.string().min(1, "Barang wajib dipilih."),
  type: z.enum(["IN", "OUT", "ADJUST"]),
  quantity: z.coerce.number().int().min(0, "Jumlah tidak boleh negatif."),
  note: z.string().trim().max(300).optional().nullable(),
  unitCost: z.coerce.number().int().min(0).optional(),
});

export async function stockMovementAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("inventory.write");
    const parsed = stockSchema.safeParse({
      itemId: formData.get("itemId"),
      type: formData.get("type"),
      quantity: formData.get("quantity"),
      note: formData.get("note"),
      unitCost: formData.get("unitCost") || undefined,
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    if (d.type !== "ADJUST" && d.quantity <= 0) return { error: "Jumlah harus lebih dari nol." };

    const result = await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findUnique({
        where: { id: d.itemId },
        select: { id: true, name: true, stock: true, unit: true },
      });
      if (!item) throw new Error("NOT_FOUND: Barang tidak ditemukan.");

      let stockAfter: number;
      if (d.type === "IN") stockAfter = item.stock + d.quantity;
      else if (d.type === "OUT") {
        if (item.stock < d.quantity)
          throw new Error(`CONFLICT: Stok ${item.name} hanya ${item.stock} ${item.unit}.`);
        stockAfter = item.stock - d.quantity;
      } else stockAfter = d.quantity;

      await tx.inventoryItem.update({
        where: { id: item.id },
        data: { stock: stockAfter, ...(d.unitCost && d.type === "IN" ? { unitCost: d.unitCost } : {}) },
      });
      await tx.inventoryTransaction.create({
        data: {
          itemId: item.id,
          type: d.type,
          quantity: d.type === "ADJUST" ? Math.abs(stockAfter - item.stock) : d.quantity,
          stockAfter,
          note: d.note?.trim() || null,
          createdById: user.id,
        },
      });

      if (stockAfter <= 0 || (await tx.inventoryItem.findUnique({ where: { id: item.id }, select: { minStock: true } }))!.minStock >= stockAfter) {
        await tx.notification.create({
          data: {
            type: "LOW_STOCK",
            title: `Stok ${item.name} menipis`,
            body: `Sisa ${stockAfter} ${item.unit}.`,
            link: "/inventaris",
          },
        });
      }

      return { name: item.name, stockAfter, unit: item.unit };
    });

    await writeAudit({
      actorId: user.id,
      action: `inventory.${d.type.toLowerCase()}`,
      entity: "InventoryItem",
      entityId: d.itemId,
      after: { quantity: d.quantity, stockAfter: result.stockAfter },
      reason: d.note ?? undefined,
    });

    revalidatePath("/inventaris");
    return { success: `Stok ${result.name} kini ${result.stockAfter} ${result.unit}.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
