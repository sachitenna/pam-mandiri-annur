"use client";

import { useActionState } from "react";
import {
  createAreaAction,
  createCategoryAction,
  createPaymentMethodAction,
  createUserAction,
  toggleUserStatusAction,
  updateOrgSettingsAction,
} from "@/app/actions/settings";
import { emptyAction } from "@/lib/action-state";
import { Field, FormMessage, Select, SubmitButton, Textarea } from "@/components/form";

export function OrgSettingsForm({
  settings,
}: {
  settings: { orgName: string | null; orgAddress: string | null; orgPhone: string | null; dueDay: number | null; invoiceFooter: string | null };
}) {
  const [state, action] = useActionState(updateOrgSettingsAction, emptyAction);
  return (
    <form action={action} className="space-y-3">
      <FormMessage error={state.error} success={state.success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nama organisasi" name="orgName" defaultValue={settings.orgName ?? ""} required />
        <Field label="Telepon" name="orgPhone" defaultValue={settings.orgPhone ?? ""} />
        <Field
          label="Tanggal jatuh tempo"
          name="dueDay"
          type="number"
          min={1}
          max={28}
          defaultValue={settings.dueDay ?? ""}
          required
          hint="Tanggal (1-28) jatuh tempo setiap tagihan."
        />
        <Field label="Catatan kaki kuitansi" name="invoiceFooter" defaultValue={settings.invoiceFooter ?? ""} />
      </div>
      <Textarea label="Alamat" name="orgAddress" rows={2} defaultValue={settings.orgAddress ?? ""} />
      <SubmitButton pendingText="Menyimpan…">Simpan pengaturan</SubmitButton>
    </form>
  );
}

export function PaymentMethodForm() {
  const [state, action] = useActionState(createPaymentMethodAction, emptyAction);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <Field label="Metode pembayaran" name="name" placeholder="mis. Tunai / Transfer" required />
      <SubmitButton pendingText="…">Tambah</SubmitButton>
      {(state.error || state.success) && (
        <span className={state.error ? "text-[11px] text-bad-600" : "text-[11px] text-ok-600"}>{state.error ?? state.success}</span>
      )}
    </form>
  );
}

export function AreaForm() {
  const [state, action] = useActionState(createAreaAction, emptyAction);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Kode" name="code" placeholder="mis. W01" required />
        <Field label="Wilayah" name="name" placeholder="mis. Dusun Krajan" required />
        <SubmitButton pendingText="…">Tambah</SubmitButton>
      </div>
      {(state.error || state.success) && (
        <p className={state.error ? "text-[11px] text-bad-600" : "text-[11px] text-ok-600"}>{state.error ?? state.success}</p>
      )}
    </form>
  );
}

export function CategoryForm() {
  const [state, action] = useActionState(createCategoryAction, emptyAction);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Kode" name="code" placeholder="mis. RT" required />
        <Field label="Kategori" name="name" placeholder="mis. Rumah Tangga" required />
        <SubmitButton pendingText="…">Tambah</SubmitButton>
      </div>
      {(state.error || state.success) && (
        <p className={state.error ? "text-[11px] text-bad-600" : "text-[11px] text-ok-600"}>{state.error ?? state.success}</p>
      )}
    </form>
  );
}

const ROLES = [
  { value: "ADMIN", label: "Administrator" },
  { value: "SUPERVISOR", label: "Supervisor" },
  { value: "CASHIER", label: "Kasir" },
  { value: "METER_READER", label: "Petugas Pencatat Meter" },
  { value: "TECHNICIAN", label: "Teknisi" },
  { value: "SUPER_ADMIN", label: "Super Administrator" },
];

export function UserForm() {
  const [state, action] = useActionState(createUserAction, emptyAction);
  return (
    <form action={action} className="space-y-3">
      <FormMessage error={state.error} success={state.success} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nama" name="name" required />
        <Field label="Email" name="email" type="email" required />
        <Select label="Peran" name="role" options={ROLES} required placeholder="— pilih peran —" />
        <Field label="Kata sandi awal" name="password" type="password" required hint="Minimal 10 karakter, kombinasi huruf dan angka." />
      </div>
      <SubmitButton pendingText="Membuat…">Buat pengguna</SubmitButton>
    </form>
  );
}

export function ToggleUserForm({ id, active }: { id: string; active: boolean }) {
  const [state, action] = useActionState(toggleUserStatusAction, emptyAction);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="text-xs text-[var(--muted)] underline-offset-2 transition-colors hover:text-ink-800 hover:underline">
        {active ? "Nonaktifkan" : "Aktifkan"}
      </button>
      {state.error && <span className="ml-1 text-[11px] text-bad-600">{state.error}</span>}
    </form>
  );
}
