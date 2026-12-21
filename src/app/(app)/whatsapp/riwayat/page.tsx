import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { formatRupiah, formatTanggalWaktu } from "@/lib/money";
import { listMessageLogs } from "@/lib/whatsapp/service";
import { Badge, Card, Empty, PageHeader, Table, Td, Th, inputClass } from "@/components/ui";

export const metadata: Metadata = { title: "Riwayat WhatsApp" };
export const dynamic = "force-dynamic";

const STATUS_LABEL = {
  QUEUED: "Antrean", SENDING: "Mengirim", SENT: "Terkirim",
  DELIVERED: "Sampai", READ: "Dibaca", FAILED: "Gagal", UNKNOWN: "Tidak pasti",
} as const;

const STATUS_TONE = {
  QUEUED: "neutral", SENDING: "info", SENT: "ok",
  DELIVERED: "ok", READ: "ok", FAILED: "bad", UNKNOWN: "warn",
} as const;

export default async function WhatsappHistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; userId?: string; from?: string; to?: string; page?: string }>;
}) {
  const user = await requirePagePermission("whatsapp.read");
  const sp = await searchParams;
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const canSend = hasPermission(user.role, "whatsapp.send");

  const data = await listMessageLogs({
    q: sp.q,
    status: sp.status,
    userId: sp.userId,
    from: sp.from,
    to: sp.to,
    page,
    pageSize: 25,
  });

  const query = (extra: Record<string, string | number | undefined>) => ({
    pathname: "/whatsapp/riwayat",
    query: {
      ...(sp.q ? { q: sp.q } : {}),
      ...(sp.status ? { status: sp.status } : {}),
      ...(sp.userId ? { userId: sp.userId } : {}),
      ...(sp.from ? { from: sp.from } : {}),
      ...(sp.to ? { to: sp.to } : {}),
      ...extra,
    },
  });

  return (
    <>
      <PageHeader
        title="Riwayat WhatsApp"
        description="Catatan setiap percobaan pengiriman tagihan lewat WhatsApp."
        action={
          <Link
            href="/pengaturan/whatsapp"
            className="tap text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline"
          >
            Integrasi WhatsApp →
          </Link>
        }
      />

      <Card>
        <form className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
          <input
            name="q"
            defaultValue={sp.q ?? ""}
            placeholder="Cari pelanggan, nomor, atau tagihan…"
            className={`${inputClass} lg:col-span-2`}
          />
          <select name="status" defaultValue={sp.status ?? ""} className={inputClass}>
            <option value="">Semua status</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select name="userId" defaultValue={sp.userId ?? ""} className={inputClass}>
            <option value="">Semua petugas</option>
            {data.officers.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <input type="date" name="from" defaultValue={sp.from ?? ""} className={inputClass} aria-label="Dari tanggal" />
          <input type="date" name="to" defaultValue={sp.to ?? ""} className={inputClass} aria-label="Sampai tanggal" />
          <button
            type="submit"
            className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-[var(--border-strong)] bg-white px-3 py-2 text-sm font-medium whitespace-nowrap text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50"
          >
            Cari
          </button>
        </form>

        {data.rows.length === 0 ? (
          <Empty title="Belum ada riwayat" hint="Riwayat muncul setelah tagihan dikirim lewat WhatsApp." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Waktu</Th>
                <Th>Pelanggan</Th>
                <Th>Nomor</Th>
                <Th className="text-right">Total tagihan</Th>
                <Th>Status</Th>
                <Th>Petugas</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {data.rows.map((log) => (
                <tr key={log.id} className="hover:bg-ink-50/60">
                  <Td className="text-xs whitespace-nowrap">{formatTanggalWaktu(log.createdAt)}</Td>
                  <Td>
                    <span className="block text-sm font-medium">{log.customerName}</span>
                    <span className="text-[11px] text-[var(--muted)]">
                      {log.invoiceNos.length} tagihan
                    </span>
                  </Td>
                  <Td className="font-mono text-xs">{log.recipientPhone}</Td>
                  <Td className="text-right text-sm">{formatRupiah(log.totalDue)}</Td>
                  <Td>
                    <div className="flex flex-col items-start gap-1">
                      <Badge tone={STATUS_TONE[log.status]}>{STATUS_LABEL[log.status]}</Badge>
                      {log.attemptCount > 1 && (
                        <span className="text-[11px] text-[var(--muted)]">{log.attemptCount} percobaan</span>
                      )}
                    </div>
                  </Td>
                  <Td className="text-xs">{log.initiatedBy?.name ?? "—"}</Td>
                  <Td className="text-right whitespace-nowrap">
                    <Link
                      href={`/whatsapp/riwayat/${log.id}`}
                      className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline"
                    >
                      Detail
                    </Link>
                    {canSend && (log.status === "FAILED" || log.status === "UNKNOWN") && (
                      <span className="ml-3 text-xs text-[var(--muted)]">bisa kirim ulang</span>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}

        <nav className="mt-4 flex items-center justify-between text-xs text-[var(--muted)]">
          <span>
            {data.total} catatan · halaman {data.page} dari {data.totalPages}
          </span>
          <div className="flex gap-2">
            {data.page > 1 && (
              <Link
                href={query({ page: data.page - 1 })}
                className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50"
              >
                Sebelumnya
              </Link>
            )}
            {data.page < data.totalPages && (
              <Link
                href={query({ page: data.page + 1 })}
                className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50"
              >
                Berikutnya
              </Link>
            )}
          </div>
        </nav>
      </Card>
    </>
  );
}
