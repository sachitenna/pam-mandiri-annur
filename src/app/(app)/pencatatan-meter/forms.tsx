"use client";

import { useActionState, useState } from "react";
import { closePeriodAction, createPeriodAction, reopenPeriodAction } from "@/app/actions/periods";
import { recordReadingAction, reviewReadingAction } from "@/app/actions/readings";
import { emptyAction } from "@/lib/action-state";
import { Field, FormMessage, Select, SubmitButton } from "@/components/form";
import { btnGhost, inputClass } from "@/components/ui";

type Option = { value: string; label: string };

export function CreatePeriodForm() {
  const [state, action] = useActionState(createPeriodAction, emptyAction);
  const [open, setOpen] = useState(false);
  const now = new Date();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost}>
        + Buka periode
      </button>
    );
  }
  return (
    <form action={action} className="flex w-full flex-wrap items-end gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <input type="hidden" name="year" value={now.getFullYear()} />
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-700">Bulan</span>
        <select name="month" defaultValue={now.getMonth() + 1} className={`${inputClass} w-44`}>
          {Array.from({ length: 12 }).map((_, i) => (
            <option key={i} value={i + 1}>
              {new Date(2000, i, 1).toLocaleString("id-ID", { month: "long" })} {now.getFullYear()}
            </option>
          ))}
        </select>
      </label>
      <SubmitButton>Buka periode</SubmitButton>
      <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
        Tutup
      </button>
      <div className="w-full">
        <FormMessage error={state.error} success={state.success} />
      </div>
    </form>
  );
}

export function PeriodStatusForm({ id, status }: { id: string; status: "OPEN" | "CLOSED" }) {
  const [state, action] = useActionState(status === "OPEN" ? closePeriodAction : reopenPeriodAction, emptyAction);
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
        {status === "OPEN" ? "Tutup periode" : "Buka kembali"}
      </button>
      {(state.error || state.success) && (
        <span className={state.error ? "text-[11px] text-bad-600" : "text-[11px] text-ok-600"}>
          {state.error ?? state.success}
        </span>
      )}
    </form>
  );
}

export function RecordReadingForm({
  periods,
  meters,
}: {
  periods: Option[];
  meters: { id: string; customerId: string; label: string }[];
}) {
  const [state, action] = useActionState(recordReadingAction, emptyAction);
  const [open, setOpen] = useState(false);
  const [meterId, setMeterId] = useState("");
  const selectedCustomer = meters.find((m) => m.id === meterId)?.customerId ?? "";

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost} disabled={periods.length === 0}>
        + Catat meter
      </button>
    );
  }

  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Catat angka meter</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
      <Select label="Periode" name="periodId" options={periods} required placeholder="— pilih periode —" />
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-700">Meter / pelanggan</span>
        <select
          name="meterId"
          required
          value={meterId}
          onChange={(e) => setMeterId(e.target.value)}
          className={inputClass}
        >
          <option value="">— pilih meter —</option>
          {meters.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
        <input type="hidden" name="customerId" value={selectedCustomer} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Angka meter saat ini" name="reading" type="number" min={0} required />
        <Field label="Catatan" name="notes" placeholder="opsional" />
      </div>
      <SubmitButton>Simpan pencatatan</SubmitButton>
    </form>
  );
}

export function ReviewForm({ id }: { id: string }) {
  const [state, action] = useActionState(reviewReadingAction, emptyAction);
  const [note, setNote] = useState("");
  return (
    <form action={action} className="mt-2 space-y-1.5">
      <input type="hidden" name="id" value={id} />
      <input
        name="note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Catatan tinjauan (wajib bila menolak)"
        aria-label="Catatan tinjauan"
        className="min-h-10 w-full rounded-lg border px-2.5 py-1.5 text-xs"
      />
      <div className="flex gap-2">
        <button type="submit" name="decision" value="APPROVE" className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full bg-ok-100 px-3 text-xs font-semibold text-ok-600 transition hover:bg-ok-100/70 sm:flex-none">
          Setujui
        </button>
        <button type="submit" name="decision" value="REJECT" className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full bg-bad-100 px-3 text-xs font-semibold text-bad-600 transition hover:bg-bad-100/70 sm:flex-none">
          Tolak
        </button>
      </div>
      {(state.error || state.success) && (
        <p className={state.error ? "text-[11px] text-bad-600" : "text-[11px] text-ok-600"}>{state.error ?? state.success}</p>
      )}
    </form>
  );
}
