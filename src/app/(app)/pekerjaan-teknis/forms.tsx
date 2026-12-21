"use client";

import { useActionState, useState } from "react";
import { addWorkOrderMaterialAction, createWorkOrderAction, updateWorkOrderAction } from "@/app/actions/workorders";
import { emptyAction } from "@/lib/action-state";
import { Field, FormMessage, Select, SubmitButton, Textarea } from "@/components/form";
import { btnGhost, inputClass } from "@/components/ui";

const WORK_TYPES = [
  "Perbaikan kebocoran",
  "Pemasangan sambungan baru",
  "Penggantian meter",
  "Pemutusan sambungan",
  "Penyambungan kembali",
  "Pemeliharaan jaringan",
  "Lainnya",
];
const PRIORITIES = [
  { value: "LOW", label: "Rendah" },
  { value: "NORMAL", label: "Normal" },
  { value: "HIGH", label: "Tinggi" },
  { value: "URGENT", label: "Mendesak" },
];

type Option = { value: string; label: string };

export function WorkOrderForm({ customers, officers }: { customers: Option[]; officers: Option[] }) {
  const [state, action] = useActionState(createWorkOrderAction, emptyAction);
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost}>
        + Pekerjaan baru
      </button>
    );
  }

  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Pekerjaan teknis baru</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-700">Jenis pekerjaan</span>
          <select name="type" required className={inputClass}>
            <option value="">— pilih —</option>
            {WORK_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <Select label="Prioritas" name="priority" options={PRIORITIES} defaultValue="NORMAL" />
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-700">Pelanggan</span>
          <select name="customerId" className={inputClass}>
            <option value="">— tanpa pelanggan —</option>
            {customers.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <Select label="Petugas" name="assigneeId" options={officers} placeholder="— belum ditugaskan —" />
        <Field label="Lokasi" name="location" placeholder="otomatis dari alamat pelanggan bila kosong" />
        <Field label="Jadwal" name="scheduledAt" type="date" />
      </div>
      <Textarea label="Deskripsi pekerjaan" name="description" rows={3} required />
      <SubmitButton pendingText="Menyimpan…">Buat pekerjaan</SubmitButton>
    </form>
  );
}

export function WorkOrderUpdateForm({ id, current, cost }: { id: string; current: string; cost: number }) {
  const [state, action] = useActionState(updateWorkOrderAction, emptyAction);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <FormMessage error={state.error} success={state.success} />
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-700">Status</span>
        <select name="status" defaultValue={current} className={inputClass}>
          <option value="DRAFT">Draf</option>
          <option value="ASSIGNED">Ditugaskan</option>
          <option value="IN_PROGRESS">Dikerjakan</option>
          <option value="COMPLETED">Selesai</option>
          <option value="CANCELLED">Dibatalkan</option>
        </select>
      </label>
      <Field label="Biaya (Rp)" name="cost" type="number" min={0} defaultValue={cost} />
      <Textarea label="Catatan penyelesaian" name="completionNote" rows={2} placeholder="wajib saat menandai selesai" />
      <SubmitButton pendingText="Menyimpan…">Simpan</SubmitButton>
    </form>
  );
}

export function MaterialForm({ workOrderId, items }: { workOrderId: string; items: Option[] }) {
  const [state, action] = useActionState(addWorkOrderMaterialAction, emptyAction);
  const [open, setOpen] = useState(false);
  if (items.length === 0) {
    return <p className="text-xs text-[var(--muted)]">Belum ada barang di inventaris.</p>;
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
        + Pakai material
      </button>
    );
  }
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="workOrderId" value={workOrderId} />
      <select name="itemId" required className={inputClass}>
        <option value="">— pilih barang —</option>
        {items.map((i) => (
          <option key={i.value} value={i.value}>
            {i.label}
          </option>
        ))}
      </select>
      <Field label="Jumlah" name="quantity" type="number" min={1} required />
      <div className="flex gap-2">
        <SubmitButton pendingText="…">Catat pemakaian</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Batal
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
    </form>
  );
}
