"use client";

import { useActionState, useState } from "react";
import { createTariffPlanAction, retireTariffPlanAction, toggleTariffPlanAction } from "@/app/actions/tariffs";
import { emptyAction } from "@/lib/action-state";
import { Field, FormMessage, Select, SubmitButton } from "@/components/form";
import { btnGhost, cx } from "@/components/ui";

type Option = { value: string; label: string };

/** Batas kolom angka di database (INT4). */
const INT4_MAX = 2147483647;

export function CreateTariffForm({ categories }: { categories: Option[] }) {
  const [state, action] = useActionState(createTariffPlanAction, emptyAction);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<"FLAT" | "PROGRESSIVE">("FLAT");
  const [minimumPolicy, setMinimumPolicy] = useState<"NONE" | "VOLUME" | "AMOUNT">("NONE");
  const [tierCount, setTierCount] = useState(2);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost}>
        + Buat paket tarif
      </button>
    );
  }

  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Paket tarif baru</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Nama paket" name="name" required placeholder="mis. Rumah Tangga A" />
        <Select label="Kategori pelanggan" name="categoryId" options={categories} placeholder="â€” semua â€”" />
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-700">Jenis tarif</span>
          <select
            name="type"
            value={type}
            onChange={(e) => setType(e.target.value as "FLAT" | "PROGRESSIVE")}
            className="w-full inline-flex items-center justify-center gap-2 inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium whitespace-nowrap text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50 disabled:opacity-55"
          >
            <option value="FLAT">Flat (satu harga per m3)</option>
            <option value="PROGRESSIVE">Progresif (blok bertingkat)</option>
          </select>
        </label>
      </div>

      {type === "FLAT" ? (
        <Field label="Harga per m3 (Rupiah)" name="pricePerM3" type="number" min={0} max={INT4_MAX} step="1" required hint={`Maksimal ${INT4_MAX.toLocaleString("id-ID")}`} />
      ) : (
        <div className="space-y-2 rounded-lg border bg-ink-50/50 p-3">
          <p className="text-xs text-[var(--muted)]">
            Blok harus bersambung dan berurutan. Blok terakhir wajib tanpa batas akhir.
          </p>
          <p className="text-xs text-[var(--muted)]">
            Batas bawah dan batas atas inklusif: blok 0&ndash;10 berarti 11 m3, blok 11&ndash;20 berarti 10 m3.
            Blok terakhir boleh dikosongkan (tanpa batas atas).
          </p>
          {Array.from({ length: tierCount }).map((_, i) => (
            <div key={i} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <Field label={`Dari m3`} name={`tier_from_${i}`} type="number" min={0} max={INT4_MAX} step="1" />
              <Field label="Sampai m3" name={`tier_to_${i}`} type="number" min={1} max={INT4_MAX} step="1" hint={i === tierCount - 1 ? "kosongkan jika tanpa batas" : undefined} />
              <Field label="Harga/m3" name={`tier_price_${i}`} type="number" min={0} max={INT4_MAX} step="1" />
              <span className="pb-2 text-xs text-[var(--muted)]">blok {i + 1}</span>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setTierCount((c) => Math.min(12, c + 1))}
            className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline"
          >
            + Tambah blok
          </button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-ink-700">Kebijakan minimum</span>
          <select
            name="minimumPolicy"
            value={minimumPolicy}
            onChange={(e) => setMinimumPolicy(e.target.value as "NONE" | "VOLUME" | "AMOUNT")}
            className="w-full inline-flex items-center justify-center gap-2 inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium whitespace-nowrap text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50 disabled:opacity-55"
          >
            <option value="NONE">Tanpa minimum</option>
            <option value="VOLUME">Minimum volume (m3)</option>
            <option value="AMOUNT">Minimum nominal (Rp)</option>
          </select>
        </label>
        {minimumPolicy === "VOLUME" && <Field label="Minimal volume (m3)" name="minimumVolume" type="number" min={0} max={INT4_MAX} step="1" />}
        {minimumPolicy === "AMOUNT" && <Field label="Minimal tagihan (Rp)" name="minimumAmount" type="number" min={0} max={INT4_MAX} step="1" />}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Biaya administrasi (Rp)" name="adminFee" type="number" min={0} max={INT4_MAX} step="1" defaultValue={0} />
        <Field label="Biaya pemeliharaan (Rp)" name="maintenanceFee" type="number" min={0} max={INT4_MAX} step="1" defaultValue={0} />
        <Field label="Pajak (%)" name="taxPercent" type="number" min={0} max={100} defaultValue={0} />
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="penaltyEnabled" className="size-4" />
          Aktifkan denda keterlambatan
        </label>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <Field label="Denda persen (%)" name="penaltyPercent" type="number" min={0} max={100} defaultValue={0} />
          <Field label="Denda tetap (Rp)" name="penaltyFlat" type="number" min={0} max={INT4_MAX} step="1" defaultValue={0} />
        </div>
      </div>

      <SubmitButton>Simpan paket tarif</SubmitButton>
    </form>
  );
}

export function TogglePlanForm({ id, active }: { id: string; active: boolean }) {
  const [state, action] = useActionState(toggleTariffPlanAction, emptyAction);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        className={cx("text-xs underline-offset-2 transition-colors hover:underline", active ? "text-warn-600" : "text-ok-600")}
        title={state.error ?? state.success}
      >
        {active ? "Nonaktifkan" : "Aktifkan"}
      </button>
    </form>
  );
}

export function RetirePlanForm({ id }: { id: string }) {
  const [state, action] = useActionState(retireTariffPlanAction, emptyAction);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="text-xs font-medium text-bad-600 underline-offset-2 transition-colors hover:text-bad-600/80 hover:underline" title={state.error ?? state.success}>
        Hentikan
      </button>
    </form>
  );
}
