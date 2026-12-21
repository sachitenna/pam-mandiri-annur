"use client";

import { useActionState, useEffect, useState } from "react";
import { recordPaymentAction, voidPaymentAction } from "@/app/actions/payments";
import { emptyAction } from "@/lib/action-state";
import { Field, FormMessage, Select, SubmitButton, Textarea } from "@/components/form";
import { btnGhost, inputClass } from "@/components/ui";

type Option = { value: string; label: string };

export function RecordPaymentForm({
  customers,
  methods,
  cashAccounts,
  defaultCustomerId,
}: {
  customers: Option[];
  methods: Option[];
  cashAccounts: Option[];
  defaultCustomerId?: string;
}) {
  const [state, action] = useActionState(recordPaymentAction, emptyAction);
  const [open, setOpen] = useState(Boolean(defaultCustomerId));
  const [key, setKey] = useState("");
  const [customerId, setCustomerId] = useState(defaultCustomerId ?? "");

  useEffect(() => {
    // Kunci idempotensi harus dibuat di klien setelah hidrasi supaya nilai hidden input
    // tidak berbeda antara HTML server dan klien.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKey(crypto.randomUUID());
  }, []);

  // Setelah berhasil, buat kunci baru supaya transaksi berikutnya tidak dianggap duplikat.
  useEffect(() => {
    if (state.success) {
      // Kunci baru wajib dibuat supaya pembayaran berikutnya tidak dianggap duplikat.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setKey(crypto.randomUUID());
      setCustomerId("");
    }
  }, [state.success]);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost} disabled={methods.length === 0}>
        + Catat pembayaran
      </button>
    );
  }

  if (methods.length === 0) {
    return (
      <p className="text-xs text-warn-600">
        Belum ada metode pembayaran. Tambahkan di halaman Pengaturan terlebih dahulu.
      </p>
    );
  }

  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Catat pembayaran</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
      <input type="hidden" name="idempotencyKey" value={key} />

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-700">Pelanggan</span>
        <select
          name="customerId"
          required
          value={customerId}
          onChange={(e) => setCustomerId(e.target.value)}
          className={inputClass}
        >
          <option value="">— pilih pelanggan —</option>
          {customers.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Nominal (Rp)" name="amount" type="number" min={1} required />
        <Select label="Metode" name="methodId" options={methods} required placeholder="— pilih —" />
        <Select label="Akun kas" name="cashAccountId" options={cashAccounts} placeholder="— tidak ada —" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tanggal bayar" name="paidAt" type="date" hint="Kosongkan untuk memakai waktu sekarang." />
        <Field label="Catatan" name="notes" placeholder="opsional" />
      </div>
      <p className="text-[11px] text-[var(--muted)]">
        Pembayaran dialokasikan otomatis ke tagihan tertua yang belum lunas. Kelebihan bayar tetap tercatat sebagai
        saldo belum teralokasi.
      </p>
      <SubmitButton pendingText="Menyimpan…">Simpan pembayaran</SubmitButton>
    </form>
  );
}

export function VoidPaymentForm({ id }: { id: string }) {
  const [state, action] = useActionState(voidPaymentAction, emptyAction);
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
        <SubmitButton
          variant="danger"
          confirm="Batalkan pembayaran ini? Alokasi akan dilepas dan tagihan kembali belum lunas."
        >
          Batalkan pembayaran
        </SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      {(state.error || state.success) && (
        <p className={state.error ? "text-[11px] text-bad-600" : "text-[11px] text-ok-600"}>{state.error ?? state.success}</p>
      )}
    </form>
  );
}
