"use client";

import { useActionState, useState } from "react";
import { assignComplaintAction, createComplaintAction, updateComplaintStatusAction } from "@/app/actions/complaints";
import { emptyAction } from "@/lib/action-state";
import { FormMessage, Select, SubmitButton, Textarea } from "@/components/form";
import { btnGhost, inputClass } from "@/components/ui";

const CATEGORIES = ["Air tidak mengalir", "Kebocoran", "Meter rusak", "Tagihan tidak sesuai", "Kualitas air", "Lainnya"];
const PRIORITIES = [
  { value: "LOW", label: "Rendah" },
  { value: "NORMAL", label: "Normal" },
  { value: "HIGH", label: "Tinggi" },
  { value: "URGENT", label: "Mendesak" },
];

type Option = { value: string; label: string };

export function ComplaintForm({ customers }: { customers: Option[] }) {
  const [state, action] = useActionState(createComplaintAction, emptyAction);
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost}>
        + Catat pengaduan
      </button>
    );
  }

  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Pengaduan baru</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-700">Pelanggan</span>
        <select name="customerId" required className={inputClass}>
          <option value="">— pilih pelanggan —</option>
          {customers.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-700">Kategori</span>
          <select name="category" required className={inputClass}>
            <option value="">— pilih —</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <Select label="Prioritas" name="priority" options={PRIORITIES} defaultValue="NORMAL" />
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-700">Target selesai</span>
          <input type="date" name="dueAt" className={inputClass} />
        </label>
      </div>
      <Textarea label="Deskripsi" name="description" rows={3} required placeholder="Jelaskan masalahnya secara singkat." />
      <SubmitButton pendingText="Menyimpan…">Simpan pengaduan</SubmitButton>
    </form>
  );
}

export function StatusForm({ id, current }: { id: string; current: string }) {
  const [state, action] = useActionState(updateComplaintStatusAction, emptyAction);
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
        Ubah status
      </button>
    );
  }
  return (
    <form action={action} className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-left">
      <input type="hidden" name="id" value={id} />
      <select name="status" defaultValue={current} className={inputClass}>
        <option value="NEW">Baru</option>
        <option value="VERIFIED">Terverifikasi</option>
        <option value="IN_PROGRESS">Dikerjakan</option>
        <option value="WAITING">Menunggu</option>
        <option value="RESOLVED">Selesai</option>
        <option value="REJECTED">Ditolak</option>
      </select>
      <Textarea label="Catatan" name="note" rows={2} placeholder="opsional, wajib bila menutup/membuka" />
      <div className="flex gap-2">
        <SubmitButton pendingText="Menyimpan…">Simpan</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Batal
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
    </form>
  );
}

export function AssignForm({ id, officers }: { id: string; officers: Option[] }) {
  const [state, action] = useActionState(assignComplaintAction, emptyAction);
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
        Tugaskan
      </button>
    );
  }
  return (
    <form action={action} className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-left">
      <input type="hidden" name="id" value={id} />
      <select name="assigneeId" required className={inputClass}>
        <option value="">— pilih petugas —</option>
        {officers.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <div className="flex gap-2">
        <SubmitButton pendingText="…">Tugaskan</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Batal
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
    </form>
  );
}
