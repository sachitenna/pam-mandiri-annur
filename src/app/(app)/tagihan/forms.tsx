"use client";

import { useActionState, useState } from "react";
import { cancelInvoiceAction, generateInvoicesAction, markOverdueAction, type GenerateResult } from "@/app/actions/invoices";
import { emptyAction } from "@/lib/action-state";
import { FormMessage, SubmitButton, Textarea } from "@/components/form";
import { Notice, btnGhost, cx } from "@/components/ui";

export function GenerateInvoicesForm({ periods }: { periods: { value: string; label: string }[] }) {
  const [state, action] = useActionState<GenerateResult, FormData>(generateInvoicesAction, {});
  const [open, setOpen] = useState(false);

  if (periods.length === 0) return null;

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost}>
        Terbitkan tagihan
      </button>
    );
  }

  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Terbitkan tagihan dari pencatatan disetujui</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      <p className="text-xs text-[var(--muted)]">
        Hanya pencatatan berstatus disetujui yang belum punya tagihan yang akan diproses. Tagihan ganda dicegah
        di tingkat database.
      </p>
      <FormMessage error={state.error} success={state.success} />
      {state.problems && state.problems.length > 0 && (
        <div className="rounded-lg border border-warn-500/30 bg-warn-100/70 px-3 py-2 text-xs leading-relaxed text-warn-600">
          <p className="font-medium">Dilewati:</p>
          <ul className="mt-1 list-disc pl-4">
            {state.problems.slice(0, 10).map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-700">Periode</span>
          <select name="periodId" required className="inline-flex items-center justify-center gap-2 inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium whitespace-nowrap text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50 disabled:opacity-55">
            <option value="">— pilih periode —</option>
            {periods.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <SubmitButton pendingText="Menerbitkan…">Terbitkan sekarang</SubmitButton>
      </div>
    </form>
  );
}

export function CancelInvoiceForm({ id }: { id: string }) {
  const [state, action] = useActionState(cancelInvoiceAction, emptyAction);
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-bad-600 underline-offset-2 transition-colors hover:text-bad-600/80 hover:underline">
        Batalkan
      </button>
    );
  }
  return (
    <form action={action} className="space-y-1.5">
      <input type="hidden" name="id" value={id} />
      <Textarea label="Alasan pembatalan" name="reason" rows={2} required />
      <div className="flex gap-2">
        <SubmitButton variant="danger" confirm="Batalkan tagihan ini? Tagihan tidak dihapus, hanya dibatalkan.">
          Batalkan tagihan
        </SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Batal
        </button>
      </div>
      {(state.error || state.success) && (
        <p className={cx("text-[11px]", state.error ? "text-bad-600" : "text-ok-600")}>{state.error ?? state.success}</p>
      )}
    </form>
  );
}

export function MarkOverdueButton() {
  const [state, action] = useActionState(markOverdueAction, emptyAction);
  return (
    <form action={action} className="inline">
      <button type="submit" className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
        Perbarui status jatuh tempo
      </button>
      {(state.error || state.success) && (
        <span className={cx("ml-2 text-[11px]", state.error ? "text-bad-600" : "text-ok-600")}>
          {state.error ?? state.success}
        </span>
      )}
    </form>
  );
}

export function BillingNotice({ children }: { children: React.ReactNode }) {
  return <Notice tone="info">{children}</Notice>;
}
