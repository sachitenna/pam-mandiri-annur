"use client";

import { useActionState, useState } from "react";
import { createCustomerAction, updateCustomerAction } from "@/app/actions/customers";
import { emptyAction } from "@/lib/action-state";
import { Field, FormMessage, Select, SubmitButton, Textarea } from "@/components/form";
import { btnGhost } from "@/components/ui";

type Option = { value: string; label: string };

export function CreateCustomerForm({
  areas,
  categories,
  tariffs,
}: {
  areas: Option[];
  categories: Option[];
  tariffs: Option[];
}) {
  const [state, action] = useActionState(createCustomerAction, emptyAction);
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={btnGhost}>
        + Tambah pelanggan
      </button>
    );
  }

  return (
    <form action={action} className="w-full space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-ink-900">Pelanggan baru</h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
          Tutup
        </button>
      </div>
      <FormMessage error={state.error} success={state.success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nama pelanggan" name="name" required />
        <Field label="Nomor telepon" name="phone" placeholder="08xx" />
      </div>
      <Textarea label="Alamat" name="address" rows={2} required />
      <div className="grid gap-3 sm:grid-cols-3">
        <Select label="Wilayah" name="areaId" options={areas} placeholder="— pilih —" />
        <Select label="Kategori" name="categoryId" options={categories} placeholder="— pilih —" />
        <Select label="Paket tarif" name="tariffPlanId" options={tariffs} placeholder="— pilih —" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Nomor meter" name="meterSerial" placeholder="opsional" />
        <Field label="Ukuran meter" name="meterSize" placeholder="1/2 inch" />
        <Field
          label="Angka meter awal"
          name="initialReading"
          type="number"
          min={0}
          defaultValue={0}
          hint="Pembacaan pada saat pemasangan."
        />
      </div>
      <Textarea label="Catatan" name="notes" rows={2} />
      <div className="flex gap-2">
        <SubmitButton>Simpan pelanggan</SubmitButton>
      </div>
    </form>
  );
}

export function EditCustomerForm({
  id,
  defaults,
  areas,
  categories,
  tariffs,
}: {
  id: string;
  defaults: {
    name: string;
    phone: string;
    address: string;
    areaId: string;
    categoryId: string;
    tariffPlanId: string;
    status: string;
    notes: string;
  };
  areas: Option[];
  categories: Option[];
  tariffs: Option[];
}) {
  const [state, action] = useActionState(updateCustomerAction, emptyAction);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <FormMessage error={state.error} success={state.success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nama pelanggan" name="name" defaultValue={defaults.name} required />
        <Field label="Nomor telepon" name="phone" defaultValue={defaults.phone} />
      </div>
      <Textarea label="Alamat" name="address" rows={2} defaultValue={defaults.address} required />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Wilayah" name="areaId" options={areas} defaultValue={defaults.areaId} placeholder="— tidak ada —" />
        <Select label="Kategori" name="categoryId" options={categories} defaultValue={defaults.categoryId} placeholder="— tidak ada —" />
        <Select label="Paket tarif" name="tariffPlanId" options={tariffs} defaultValue={defaults.tariffPlanId} placeholder="— tidak ada —" />
        <Select
          label="Status"
          name="status"
          defaultValue={defaults.status}
          options={[
            { value: "ACTIVE", label: "Aktif" },
            { value: "INACTIVE", label: "Nonaktif" },
            { value: "SUSPENDED", label: "Diputus sementara" },
            { value: "ARCHIVED", label: "Diarsipkan" },
          ]}
        />
      </div>
      <Textarea label="Catatan" name="notes" rows={2} defaultValue={defaults.notes} />
      <SubmitButton>Simpan perubahan</SubmitButton>
    </form>
  );
}
