"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { humanizeError, type ActionState } from "@/lib/action-state";

const expenseSchema = z.object({
  categoryId: z.string().min(1, "Kategori pengeluaran wajib dipilih."),
  cashAccountId: z.string().optional().nullable(),
  date: z.string().min(1, "Tanggal wajib diisi."),
  amount: z.coerce.number().int().positive("Nominal harus lebih dari nol."),
  description: z.string().trim().min(3, "Keterangan minimal 3 karakter.").max(500),
});

export async function createExpenseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("cash.write");
    const parsed = expenseSchema.safeParse({
      categoryId: formData.get("categoryId"),
      cashAccountId: formData.get("cashAccountId"),
      date: formData.get("date"),
      amount: formData.get("amount"),
      description: formData.get("description"),
    });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const d = parsed.data;
    const date = new Date(d.date);
    if (Number.isNaN(date.getTime())) return { error: "Tanggal tidak valid." };
    if (date.getTime() > Date.now() + 86_400_000) return { error: "Tanggal pengeluaran tidak boleh di masa depan." };

    const expense = await prisma.expense.create({
      data: {
        categoryId: d.categoryId,
        cashAccountId: d.cashAccountId && d.cashAccountId !== "" ? d.cashAccountId : null,
        date,
        amount: d.amount,
        description: d.description,
        createdById: user.id,
      },
      select: { id: true, amount: true, description: true },
    });

    await writeAudit({
      actorId: user.id,
      action: "expense.create",
      entity: "Expense",
      entityId: expense.id,
      after: { amount: expense.amount, description: expense.description },
    });

    revalidatePath("/kas");
    revalidatePath("/laporan");
    return { success: "Pengeluaran tercatat." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const categorySchema = z.object({
  name: z.string().trim().min(2, "Nama kategori minimal 2 karakter.").max(60),
});

export async function createExpenseCategoryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("cash.write");
    const parsed = categorySchema.safeParse({ name: formData.get("name") });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const existing = await prisma.expenseCategory.findUnique({ where: { name: parsed.data.name } });
    if (existing) return { error: "Kategori dengan nama itu sudah ada." };

    await prisma.expenseCategory.create({ data: { name: parsed.data.name } });
    await writeAudit({
      actorId: user.id,
      action: "expense_category.create",
      entity: "ExpenseCategory",
      after: { name: parsed.data.name },
    });
    revalidatePath("/kas");
    return { success: "Kategori pengeluaran ditambahkan." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}

const cashAccountSchema = z.object({
  name: z.string().trim().min(2, "Nama akun minimal 2 karakter.").max(60),
});

export async function createCashAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    const user = await requirePermission("cash.write");
    const parsed = cashAccountSchema.safeParse({ name: formData.get("name") });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Data tidak valid." };

    const existing = await prisma.cashAccount.findUnique({ where: { name: parsed.data.name } });
    if (existing) return { error: "Akun kas dengan nama itu sudah ada." };

    await prisma.cashAccount.create({ data: { name: parsed.data.name } });
    await writeAudit({
      actorId: user.id,
      action: "cash_account.create",
      entity: "CashAccount",
      after: { name: parsed.data.name },
    });
    revalidatePath("/kas");
    revalidatePath("/pembayaran");
    return { success: "Akun kas ditambahkan." };
  } catch (e) {
    return { error: humanizeError(e) };
  }
}
