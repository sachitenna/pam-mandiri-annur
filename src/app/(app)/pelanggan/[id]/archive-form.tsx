"use client";

import { useActionState } from "react";
import { archiveCustomerAction } from "@/app/actions/customers";
import { emptyAction } from "@/lib/action-state";
import { FormMessage, SubmitButton, Textarea } from "@/components/form";

export function ArchiveCustomerForm({ id }: { id: string }) {
  const [state, action] = useActionState(archiveCustomerAction, emptyAction);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <FormMessage error={state.error} success={state.success} />
      <Textarea label="Alasan pengarsipan" name="reason" rows={2} required hint="Data tidak dihapus permanen; riwayat tagihan tetap tersimpan." />
      <SubmitButton
        variant="danger"
        confirm="Arsipkan pelanggan ini? Pelanggan tidak akan muncul pada daftar aktif."
      >
        Arsipkan pelanggan
      </SubmitButton>
    </form>
  );
}
