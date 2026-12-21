"use client";

import { useActionState } from "react";
import { RotateCcw } from "lucide-react";
import { retryWhatsappAction } from "@/app/actions/whatsapp";
import { emptyAction } from "@/lib/action-state";
import { FormMessage, SubmitButton } from "@/components/form";

export function RetryWhatsappForm({ logId }: { logId: string }) {
  const [state, action] = useActionState(retryWhatsappAction, emptyAction);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="logId" value={logId} />
      <SubmitButton
        pendingText="Mengirim ulang…"
        variant="ghost"
        confirm="Kirim ulang tagihan ini? Pesan akan dikirim lagi ke pelanggan (bisa terjadi pesan ganda bila pesan sebelumnya ternyata sudah sampai)."
      >
        <RotateCcw size={15} aria-hidden /> Kirim ulang
      </SubmitButton>
      <FormMessage error={state.error} success={state.success} />
    </form>
  );
}
