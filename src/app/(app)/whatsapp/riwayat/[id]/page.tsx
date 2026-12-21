import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { formatRupiah, formatTanggalWaktu } from "@/lib/money";
import { getMessageLog } from "@/lib/whatsapp/service";
import { Badge, Card, PageHeader } from "@/components/ui";
import { RetryWhatsappForm } from "../retry-form";

export const metadata: Metadata = { title: "Detail Pengiriman WhatsApp" };
export const dynamic = "force-dynamic";

const STATUS_LABEL = {
  QUEUED: "Antrean", SENDING: "Mengirim", SENT: "Terkirim",
  DELIVERED: "Sampai", READ: "Dibaca", FAILED: "Gagal", UNKNOWN: "Tidak pasti",
} as const;

const STATUS_TONE = {
  QUEUED: "neutral", SENDING: "info", SENT: "ok",
  DELIVERED: "ok", READ: "ok", FAILED: "bad", UNKNOWN: "warn",
} as const;

export default async function WhatsappMessageDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("whatsapp.read");
  const { id } = await params;
  const log = await getMessageLog(id);
  if (!log) notFound();

  const canSend = hasPermission(user.role, "whatsapp.send");
  const retryable = log.status === "FAILED" || log.status === "UNKNOWN";

  return (
    <>
      <PageHeader
        title="Detail pengiriman"
        description={`${log.customerName} · ${formatTanggalWaktu(log.createdAt)}`}
        action={
          <Link
            href="/whatsapp/riwayat"
            className="text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline"
          >
            ← Kembali ke riwayat
          </Link>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Card title="Isi pesan yang dikirim">
            <div className="rounded-2xl bg-[#e5ddd5] p-3">
              <div className="ml-auto max-w-[92%] rounded-xl rounded-tr-sm bg-[#dcf8c6] px-3 py-2.5 text-[13px] leading-relaxed whitespace-pre-wrap text-ink-900 shadow-sm">
                {log.messageSnapshot}
              </div>
            </div>
          </Card>

          <Card title="Tagihan yang tercakup">
            <ul className="flex flex-wrap gap-2">
              {log.invoiceNos.map((no) => (
                <li key={no} className="rounded-lg bg-ink-50 px-2 py-1 font-mono text-xs text-ink-700">
                  {no}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm">
              Total sisa tagihan saat dikirim: <span className="font-semibold">{formatRupiah(log.totalDue)}</span>
            </p>
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <Card title="Status">
            <dl className="space-y-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[var(--muted)]">Status</dt>
                <dd>
                  <Badge tone={STATUS_TONE[log.status]}>{STATUS_LABEL[log.status]}</Badge>
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--muted)]">Nomor tujuan</dt>
                <dd className="font-mono text-xs">{log.recipientPhone}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--muted)]">Petugas</dt>
                <dd>{log.initiatedBy?.name ?? "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--muted)]">Percobaan</dt>
                <dd>{log.attemptCount}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--muted)]">Dibuat</dt>
                <dd className="text-xs">{formatTanggalWaktu(log.createdAt)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--muted)]">Terkirim</dt>
                <dd className="text-xs">{log.sentAt ? formatTanggalWaktu(log.sentAt) : "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--muted)]">Sampai</dt>
                <dd className="text-xs">{log.deliveredAt ? formatTanggalWaktu(log.deliveredAt) : "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--muted)]">Dibaca</dt>
                <dd className="text-xs">{log.readAt ? formatTanggalWaktu(log.readAt) : "—"}</dd>
              </div>
            </dl>

            {log.error && (
              <div className="mt-3 rounded-xl border border-bad-500/25 bg-bad-100/60 px-3 py-2 text-xs break-words text-bad-600">
                {log.error}
              </div>
            )}

            {canSend && retryable && (
              <div className="mt-4 border-t border-[var(--border)] pt-3">
                <p className="mb-2 text-xs text-[var(--muted)]">
                  Tombol ini mengirim ulang dengan tagihan terbaru milik pelanggan. Periksa WhatsApp terlebih
                  dahulu bila status tidak pasti untuk menghindari pesan ganda.
                </p>
                <RetryWhatsappForm logId={log.id} />
              </div>
            )}

            {log.retryOf && (
              <p className="mt-3 text-[11px] text-[var(--muted)]">
                Kirim ulang dari{" "}
                <Link href={`/whatsapp/riwayat/${log.retryOf.id}`} className="font-medium text-aqua-600 hover:underline">
                  pengiriman sebelumnya
                </Link>
                .
              </p>
            )}
            {log.retries.length > 0 && (
              <div className="mt-3 space-y-1 text-[11px] text-[var(--muted)]">
                <p className="font-medium">Percobaan ulang:</p>
                {log.retries.map((r) => (
                  <Link
                    key={r.id}
                    href={`/whatsapp/riwayat/${r.id}`}
                    className="block text-aqua-600 hover:underline"
                  >
                    {formatTanggalWaktu(r.createdAt)} — {STATUS_LABEL[r.status]}
                  </Link>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
