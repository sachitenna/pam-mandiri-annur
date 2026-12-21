"use client";

import { useActionState } from "react";
import { setWhatsappConsentAction } from "@/app/actions/whatsapp";
import { emptyAction } from "@/lib/action-state";
import { FormMessage, SubmitButton } from "@/components/form";

export function WhatsappConsentForm({
  customerId,
  optIn,
  canWrite,
}: {
  customerId: string;
  optIn: boolean;
  canWrite: boolean;
}) {
  const [state, action] = useActionState(setWhatsappConsentAction, emptyAction);

  if (!canWrite) {
    return (
      <p className="text-sm text-[var(--muted)]">
        {optIn ? "Pelanggan sudah menyetujui pengingat WhatsApp." : "Pelanggan belum menyetujui pengingat WhatsApp."}
      </p>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed text-ink-700">
        {optIn
          ? "Pelanggan sudah menyetujui menerima informasi tagihan lewat WhatsApp."
          : "Pelanggan belum menyetujui pengingat WhatsApp. Catat persetujuan hanya setelah pelanggan benar-benar setuju."}
      </p>
      <form action={action} className="space-y-2">
        <input type="hidden" name="customerId" value={customerId} />
        <input type="hidden" name="optIn" value={optIn ? "0" : "1"} />
        <SubmitButton
          pendingText="Menyimpan…"
          variant={optIn ? "danger" : "primary"}
          confirm={
            optIn
              ? "Cabut persetujuan WhatsApp pelanggan ini? Pesan tagihan tidak akan dikirim lagi."
              : "Catat bahwa pelanggan sudah menyetujui menerima tagihan lewat WhatsApp?"
          }
        >
          {optIn ? "Cabut persetujuan" : "Catat persetujuan (opt-in)"}
        </SubmitButton>
        <FormMessage error={state.error} success={state.success} />
      </form>
      <p className="text-[11px] leading-snug text-[var(--muted)]">
        Pelanggan juga dapat mengirim STOP untuk berhenti atau MULAI untuk berlangganan kembali lewat WhatsApp.
      </p>
    </div>
  );
}
