"use client";

import { useActionState } from "react";
import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { sendBillingWhatsappAction } from "@/app/actions/whatsapp";
import { emptyAction } from "@/lib/action-state";
import { formatRupiah } from "@/lib/money";
import { SubmitButton } from "@/components/form";
import { Badge, Empty, Table, Td, Th, cx } from "@/components/ui";

export type BillingTarget = {
  id: string;
  customerNo: string;
  name: string;
  phone: string | null;
  phoneNormalized: string | null;
  optIn: boolean;
  remainingTotal: number;
  invoiceCount: number;
  lastStatus: string | null;
  lastSentAt: string | null;
  disabledReason: string | null;
  idempotencyKey: string;
};

const LAST_STATUS_LABEL: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "info" | "neutral" }> = {
  QUEUED: { label: "Antrean", tone: "neutral" },
  SENDING: { label: "Mengirim", tone: "info" },
  SENT: { label: "Terkirim", tone: "ok" },
  DELIVERED: { label: "Sampai", tone: "ok" },
  READ: { label: "Dibaca", tone: "ok" },
  FAILED: { label: "Gagal", tone: "bad" },
  UNKNOWN: { label: "Tidak pasti", tone: "warn" },
};

function formatWhen(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("id-ID", { dateStyle: "short", timeStyle: "short" });
}

function BillingRow({ target }: { target: BillingTarget }) {
  const [state, action] = useActionState(sendBillingWhatsappAction, emptyAction);
  const last = target.lastStatus ? LAST_STATUS_LABEL[target.lastStatus] : null;
  const blocked = target.disabledReason !== null;

  return (
    <tr className="align-top hover:bg-ink-50/60">
      <Td>
        <span className="block text-sm font-medium">{target.name}</span>
        <span className="text-[11px] text-[var(--muted)]">{target.customerNo}</span>
      </Td>
      <Td className="text-xs">
        {target.phone ? (
          <>
            <span className="block font-mono">{target.phone}</span>
            <span className="text-[11px] text-[var(--muted)]">
              {target.phoneNormalized ? `WA: ${target.phoneNormalized}` : "nomor belum valid"}
            </span>
          </>
        ) : (
          <span className="text-[var(--muted)]">Belum ada nomor</span>
        )}
      </Td>
      <Td className="text-right text-sm">
        <span className="block font-medium">{formatRupiah(target.remainingTotal)}</span>
        <span className="text-[11px] text-[var(--muted)]">{target.invoiceCount} tagihan</span>
      </Td>
      <Td>
        <div className="flex flex-col gap-1">
          {target.optIn ? (
            <Badge tone="ok">Opt-in</Badge>
          ) : (
            <Badge tone="bad">Belum opt-in</Badge>
          )}
          {last && <Badge tone={last.tone}>{last.label}</Badge>}
          <span className="text-[11px] text-[var(--muted)]">{formatWhen(target.lastSentAt)}</span>
        </div>
      </Td>
      <Td className="min-w-56">
        <form action={action} className="space-y-1.5">
          <input type="hidden" name="customerId" value={target.id} />
          <input type="hidden" name="idempotencyKey" value={target.idempotencyKey} />
          <SubmitButton
            pendingText="Mengirim…"
            disabled={blocked}
            className={cx(
              "w-full justify-center bg-[#128c7e] text-white hover:bg-[#0f7a6d]",
              blocked && "cursor-not-allowed opacity-55"
            )}
          >
            <MessageCircle size={15} aria-hidden /> Tagih via WhatsApp
          </SubmitButton>
          {blocked ? (
            <p className="text-[11px] leading-snug text-[var(--muted)]">{target.disabledReason}</p>
          ) : (
            <p className="text-[11px] leading-snug text-[var(--muted)]">
              Kirim rincian {target.invoiceCount} tagihan ke nomor pelanggan.
            </p>
          )}
          {state.error && <p className="text-[11px] leading-snug text-bad-600">{state.error}</p>}
          {state.success && <p className="text-[11px] leading-snug text-ok-600">{state.success}</p>}
        </form>
      </Td>
    </tr>
  );
}

export function WhatsappBillingList({ targets }: { targets: BillingTarget[] }) {
  if (targets.length === 0) {
    return (
      <Empty
        title="Tidak ada tagihan belum lunas"
        hint="Tagih via WhatsApp hanya tersedia untuk pelanggan dengan tagihan belum lunas."
      />
    );
  }

  return (
    <Table>
      <thead>
        <tr>
          <Th>Pelanggan</Th>
          <Th>Nomor</Th>
          <Th className="text-right">Total belum lunas</Th>
          <Th>Status WhatsApp</Th>
          <Th>Kirim tagihan</Th>
        </tr>
      </thead>
      <tbody>
        {targets.map((t) => (
          <BillingRow key={t.id} target={t} />
        ))}
      </tbody>
    </Table>
  );
}

export function ConsentBadgeHint({ href }: { href: string }) {
  return (
    <Link href={href} className="text-[11px] font-medium text-aqua-600 underline-offset-2 hover:underline">
      Catat persetujuan di halaman pelanggan
    </Link>
  );
}
