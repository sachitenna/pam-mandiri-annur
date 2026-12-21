"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";
import { nextEmployeeNo } from "@/lib/seq";

const employeeSchema = z.object({
  name: z.string().trim().min(3, "Nama minimal 3 karakter.").max(120),
  position: z.string().trim().min(2, "Jabatan wajib diisi.").max(80),
  phone: z.string().trim().max(30).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  joinedAt: z.string().min(1, "Tanggal masuk wajib diisi."),
});

export async function createEmployeeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("employee.write");
    const parsed = employeeSchema.safeParse({
      name: formData.get("name"),
      position: formData.get("position"),
      phone: formData.get("phone"),
      address: formData.get("address"),
      joinedAt: formData.get("joinedAt"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const joinedAt = new Date(d.joinedAt);
    if (Number.isNaN(joinedAt.getTime())) return { error: "Tanggal masuk tidak valid." };

    const created = await prisma.$transaction(async (tx) => {
      const employeeNo = await nextEmployeeNo(tx);
      return tx.employee.create({
        data: {
          employeeNo,
          name: d.name,
          position: d.position,
          phone: d.phone?.trim() || null,
          address: d.address?.trim() || null,
          joinedAt,
        },
        select: { id: true, employeeNo: true, name: true },
      });
    });

    await writeAudit({
      actorId: user.id,
      action: "employee.create",
      entity: "Employee",
      entityId: created.id,
      after: { employeeNo: created.employeeNo, name: created.name, position: d.position },
    });

    revalidatePath("/pekerja");
    return { success: `Pekerja ${created.name} (${created.employeeNo}) ditambahkan.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const updateSchema = employeeSchema.extend({ id: z.string().min(1) });

export async function updateEmployeeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("employee.write");
    const parsed = updateSchema.safeParse({
      id: formData.get("id"),
      name: formData.get("name"),
      position: formData.get("position"),
      phone: formData.get("phone"),
      address: formData.get("address"),
      joinedAt: formData.get("joinedAt"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const joinedAt = new Date(d.joinedAt);
    if (Number.isNaN(joinedAt.getTime())) return { error: "Tanggal masuk tidak valid." };

    const before = await prisma.employee.findUnique({
      where: { id: d.id },
      select: { name: true, position: true, phone: true, address: true },
    });
    if (!before) return { error: "Pekerja tidak ditemukan." };

    await prisma.employee.update({
      where: { id: d.id },
      data: {
        name: d.name,
        position: d.position,
        phone: d.phone?.trim() || null,
        address: d.address?.trim() || null,
        joinedAt,
      },
    });

    await writeAudit({
      actorId: user.id,
      action: "employee.update",
      entity: "Employee",
      entityId: d.id,
      before,
      after: { name: d.name, position: d.position },
    });

    revalidatePath("/pekerja");
    return { success: "Data pekerja diperbarui." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const toggleSchema = z.object({ id: z.string().min(1) });

export async function toggleEmployeeAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("employee.write");
    const parsed = toggleSchema.safeParse({ id: formData.get("id") });
    if (!parsed.success) return { error: "Data tidak valid." };

    const employee = await prisma.employee.findUnique({
      where: { id: parsed.data.id },
      select: { id: true, name: true, active: true },
    });
    if (!employee) return { error: "Pekerja tidak ditemukan." };

    await prisma.employee.update({ where: { id: employee.id }, data: { active: !employee.active } });
    await writeAudit({
      actorId: user.id,
      action: "employee.toggle",
      entity: "Employee",
      entityId: employee.id,
      before: { active: employee.active },
      after: { active: !employee.active },
    });

    revalidatePath("/pekerja");
    return { success: `${employee.name} ditandai ${employee.active ? "nonaktif" : "aktif"}.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
