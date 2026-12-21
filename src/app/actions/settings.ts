"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission, hashPassword, passwordProblems } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";
import { setSetting, SETTING_KEYS } from "@/lib/settings";
import { isStaffRole } from "@/lib/rbac";

const orgSchema = z.object({
  orgName: z.string().trim().min(2, "Nama organisasi wajib diisi.").max(120),
  orgAddress: z.string().trim().max(300).optional().nullable(),
  orgPhone: z.string().trim().max(40).optional().nullable(),
  dueDay: z.coerce.number().int().min(1, "Tanggal jatuh tempo 1-28.").max(28, "Tanggal jatuh tempo 1-28."),
  invoiceFooter: z.string().trim().max(300).optional().nullable(),
});

export async function updateOrgSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("settings.write");
    const parsed = orgSchema.safeParse({
      orgName: formData.get("orgName"),
      orgAddress: formData.get("orgAddress"),
      orgPhone: formData.get("orgPhone"),
      dueDay: formData.get("dueDay"),
      invoiceFooter: formData.get("invoiceFooter"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    await setSetting(SETTING_KEYS.orgName, d.orgName);
    await setSetting(SETTING_KEYS.orgAddress, d.orgAddress?.trim() ?? "");
    await setSetting(SETTING_KEYS.orgPhone, d.orgPhone?.trim() ?? "");
    await setSetting(SETTING_KEYS.dueDay, d.dueDay);
    await setSetting(SETTING_KEYS.invoiceFooter, d.invoiceFooter?.trim() ?? "");
    await setSetting(SETTING_KEYS.onboardingDone, true);

    await writeAudit({
      actorId: user.id,
      action: "settings.update",
      entity: "SystemSetting",
      after: { orgName: d.orgName, dueDay: d.dueDay },
    });

    revalidatePath("/pengaturan");
    revalidatePath("/dashboard");
    return { success: "Pengaturan organisasi disimpan." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function createPaymentMethodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("settings.write");
    const name = z.string().trim().min(2).max(60).safeParse(formData.get("name"));
    if (!name.success) return { error: "Nama metode minimal 2 karakter." };
    const existing = await prisma.paymentMethod.findUnique({ where: { name: name.data } });
    if (existing) return { error: "Metode dengan nama itu sudah ada." };

    await prisma.paymentMethod.create({ data: { name: name.data } });
    await writeAudit({ actorId: user.id, action: "payment_method.create", entity: "PaymentMethod", after: { name: name.data } });
    revalidatePath("/pengaturan");
    revalidatePath("/pembayaran");
    return { success: `Metode ${name.data} ditambahkan.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function createAreaAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("area.write");
    const parsed = z
      .object({
        code: z.string().trim().min(1, "Kode wilayah wajib diisi.").max(20),
        name: z.string().trim().min(2, "Nama wilayah minimal 2 karakter.").max(80),
      })
      .safeParse({ code: formData.get("code"), name: formData.get("name") });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const dup = await prisma.serviceArea.findUnique({ where: { code: parsed.data.code } });
    if (dup) return { error: "Kode wilayah sudah dipakai." };

    await prisma.serviceArea.create({ data: { code: parsed.data.code, name: parsed.data.name } });
    await writeAudit({ actorId: user.id, action: "area.create", entity: "ServiceArea", after: parsed.data });
    revalidatePath("/pengaturan");
    return { success: `Wilayah ${parsed.data.name} ditambahkan.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function createCategoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("customer.write");
    const parsed = z
      .object({
        code: z.string().trim().min(1, "Kode kategori wajib diisi.").max(20),
        name: z.string().trim().min(2, "Nama kategori minimal 2 karakter.").max(80),
      })
      .safeParse({ code: formData.get("code"), name: formData.get("name") });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const dup = await prisma.customerCategory.findUnique({ where: { code: parsed.data.code } });
    if (dup) return { error: "Kode kategori sudah dipakai." };

    await prisma.customerCategory.create({ data: { code: parsed.data.code, name: parsed.data.name } });
    await writeAudit({ actorId: user.id, action: "category.create", entity: "CustomerCategory", after: parsed.data });
    revalidatePath("/pengaturan");
    return { success: `Kategori ${parsed.data.name} ditambahkan.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const ROLES = ["SUPER_ADMIN", "ADMIN", "METER_READER", "CASHIER", "TECHNICIAN", "SUPERVISOR"] as const;

const userSchema = z.object({
  email: z.string().trim().toLowerCase().email("Email tidak valid."),
  name: z.string().trim().min(2, "Nama minimal 2 karakter.").max(120),
  role: z.enum(ROLES),
  password: z.string().min(1),
});

export async function createUserAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await requirePermission("user.manage");
    const parsed = userSchema.safeParse({
      email: formData.get("email"),
      name: formData.get("name"),
      role: formData.get("role"),
      password: formData.get("password"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const problem = passwordProblems(d.password);
    if (problem) return { error: problem };

    const exists = await prisma.user.findUnique({ where: { email: d.email } });
    if (exists) return { error: "Email sudah terdaftar." };

    const created = await prisma.user.create({
      data: {
        email: d.email,
        name: d.name,
        role: d.role as Role,
        passwordHash: await hashPassword(d.password),
        status: "ACTIVE",
      },
      select: { id: true, email: true, role: true },
    });

    await writeAudit({
      actorId: actor.id,
      action: "user.create",
      entity: "User",
      entityId: created.id,
      after: { email: created.email, role: created.role },
    });

    revalidatePath("/pengaturan");
    return { success: `Pengguna ${created.email} dibuat dengan peran ${created.role}.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

export async function toggleUserStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const actor = await requirePermission("user.manage");
    const id = z.string().min(1).safeParse(formData.get("id"));
    if (!id.success) return { error: "Data tidak valid." };
    if (id.data === actor.id) return { error: "Tidak bisa menonaktifkan akun sendiri." };

    const target = await prisma.user.findUnique({
      where: { id: id.data },
      select: { id: true, status: true, email: true, role: true },
    });
    if (!target) return { error: "Pengguna tidak ditemukan." };
    if (!isStaffRole(target.role)) return { error: "Akun non-staf tidak dapat dikelola." };

    const next = target.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    await prisma.user.update({ where: { id: target.id }, data: { status: next } });
    await writeAudit({
      actorId: actor.id,
      action: "user.update",
      entity: "User",
      entityId: target.id,
      before: { status: target.status },
      after: { status: next },
    });

    revalidatePath("/pengaturan");
    return { success: `${target.email} kini ${next}.` };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
