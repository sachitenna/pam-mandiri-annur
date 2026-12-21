"use client";

import { useActionState, useState } from "react";
import { createEmployeeAction, toggleEmployeeAction, updateEmployeeAction } from "@/app/actions/employees";
import { emptyAction } from "@/lib/action-state";
import { Field, FormMessage, SubmitButton, Textarea } from "@/components/form";
import { btnGhost } from "@/components/ui";

export function EmployeeForm({ employee }: { employee?: { id: string; name: string; position: string; phone: string | null; address: string | null; joinedAt: string } }) {
  const [state, action] = useActionState(employee ? updateEmployeeAction : createEmployeeAction, emptyAction);
  const [open, setOpen] = useState(false);

  if (!open) {
    return employee ? (
      <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
        Ubah
      </button>
    ) : (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost}>
        + Tambah pekerja
      </button>
    );
  }

  return (
    <form action={action} className="space-y-3">
      {employee && <input type="hidden" name="id" value={employee.id} />}
      <FormMessage error={state.error} success={state.success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nama" name="name" defaultValue={employee?.name} required />
        <Field label="Jabatan" name="position" defaultValue={employee?.position} required placeholder="mis. Petugas Meter" />
        <Field label="Telepon" name="phone" defaultValue={employee?.phone ?? ""} />
        <Field label="Tanggal masuk" name="joinedAt" type="date" defaultValue={employee?.joinedAt ?? new Date().toISOString().slice(0, 10)} required />
      </div>
      <Textarea label="Alamat" name="address" rows={2} defaultValue={employee?.address ?? ""} />
      <div className="flex gap-2">
        <SubmitButton pendingText="Menyimpan…">{employee ? "Simpan perubahan" : "Tambah pekerja"}</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
    </form>
  );
}

export function ToggleEmployeeForm({ id, active, name }: { id: string; active: boolean; name: string }) {
  const [state, action] = useActionState(toggleEmployeeAction, emptyAction);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
        {active ? "Nonaktifkan" : "Aktifkan"}
      </button>
      {state.error && <span className="ml-1 text-[11px] text-bad-600">{state.error}</span>}
      {state.success && <span className="ml-1 text-[11px] text-ok-600">{state.success}</span>}
      <span className="sr-only">{name}</span>
    </form>
  );
}
