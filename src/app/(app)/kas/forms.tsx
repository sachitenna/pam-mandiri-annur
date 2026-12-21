"use client";

import { useActionState, useState } from "react";
import { createCashAccountAction, createExpenseAction, createExpenseCategoryAction } from "@/app/actions/cash";
import { emptyAction } from "@/lib/action-state";
import { Field, FormMessage, Select, SubmitButton, Textarea } from "@/components/form";
import { btnGhost } from "@/components/ui";

type Option = { value: string; label: string };

export function ExpenseForm({ categories, cashAccounts }: { categories: Option[]; cashAccounts: Option[] }) {
  const [state, action] = useActionState(createExpenseAction, emptyAction);
  const [open, setOpen] = useState(false);

  if (categories.length === 0) {
    return (
      <p className="text-xs text-warn-600">
        Belum ada kategori pengeluaran. Tambahkan kategori dulu lewat tombol di bawah.
      </p>
    );
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost}>
        + Catat pengeluaran
      </button>
    );
  }

  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Catat pengeluaran</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Kategori" name="categoryId" options={categories} required placeholder="— pilih —" />
        <Select label="Akun kas" name="cashAccountId" options={cashAccounts} placeholder="— tidak ditentukan —" />
        <Field label="Tanggal" name="date" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} />
        <Field label="Nominal (Rp)" name="amount" type="number" min={1} required />
      </div>
      <Textarea label="Keterangan" name="description" rows={2} required />
      <SubmitButton pendingText="Menyimpan…">Simpan pengeluaran</SubmitButton>
    </form>
  );
}

export function CategoryForm() {
  const [state, action] = useActionState(createExpenseCategoryAction, emptyAction);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <Field label="Kategori baru" name="name" placeholder="mis. Pemeliharaan pompa" required />
      <SubmitButton pendingText="…">Tambah</SubmitButton>
      {(state.error || state.success) && (
        <span className={state.error ? "text-[11px] text-bad-600" : "text-[11px] text-ok-600"}>
          {state.error ?? state.success}
        </span>
      )}
    </form>
  );
}

export function CashAccountForm() {
  const [state, action] = useActionState(createCashAccountAction, emptyAction);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <Field label="Akun kas baru" name="name" placeholder="mis. Kas Tunai" required />
      <SubmitButton pendingText="…">Tambah</SubmitButton>
      {(state.error || state.success) && (
        <span className={state.error ? "text-[11px] text-bad-600" : "text-[11px] text-ok-600"}>
          {state.error ?? state.success}
        </span>
      )}
    </form>
  );
}
