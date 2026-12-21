"use client";

import { useActionState, useState } from "react";
import { createInventoryItemAction, stockMovementAction } from "@/app/actions/inventory";
import { emptyAction } from "@/lib/action-state";
import { Field, FormMessage, Select, SubmitButton, Textarea } from "@/components/form";
import { btnGhost } from "@/components/ui";

export function ItemForm() {
  const [state, action] = useActionState(createInventoryItemAction, emptyAction);
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost}>
        + Tambah barang
      </button>
    );
  }
  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Barang inventaris baru</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Kode" name="code" required placeholder="mis. MTR-01" />
        <Field label="Nama barang" name="name" required />
        <Field label="Kategori" name="category" required placeholder="mis. Meter" />
        <Field label="Satuan" name="unit" required placeholder="pcs / meter / roll" />
        <Field label="Stok minimum" name="minStock" type="number" min={0} defaultValue={0} />
        <Field label="Harga satuan (Rp)" name="unitCost" type="number" min={0} defaultValue={0} />
      </div>
      <Field label="Lokasi penyimpanan" name="location" placeholder="opsional" />
      <SubmitButton pendingText="Menyimpan…">Tambah barang</SubmitButton>
    </form>
  );
}

export function StockForm({ items }: { items: { value: string; label: string }[] }) {
  const [state, action] = useActionState(stockMovementAction, emptyAction);
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost} disabled={items.length === 0}>
        Catat pergerakan stok
      </button>
    );
  }
  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Pergerakan stok</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Barang" name="itemId" options={items} required placeholder="— pilih —" />
        <Select
          label="Jenis"
          name="type"
          options={[
            { value: "IN", label: "Masuk (pembelian/terima)" },
            { value: "OUT", label: "Keluar (pemakaian)" },
            { value: "ADJUST", label: "Penyesuaian (set stok fisik)" },
          ]}
          required
          defaultValue="IN"
        />
        <Field label="Jumlah" name="quantity" type="number" min={0} required hint="Untuk penyesuaian, isi stok fisik hasil hitung." />
        <Field label="Harga satuan (Rp)" name="unitCost" type="number" min={0} hint="opsional, hanya untuk barang masuk" />
      </div>
      <Textarea label="Catatan" name="note" rows={2} placeholder="opsional" />
      <SubmitButton pendingText="Menyimpan…">Simpan</SubmitButton>
    </form>
  );
}
