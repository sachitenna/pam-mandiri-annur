import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah, formatTanggal } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { Badge, Card, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { CancelInvoiceForm } from "../forms";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Detail Tagihan" };

const STATUS_LABEL = {
  DRAFT: "Draf", PENDING_APPROVAL: "Menunggu persetujuan", UNPAID: "Belum bayar",
  PARTIAL: "Sebagian", PAID: "Lunas", OVERDUE: "Lewat jatuh tempo", CANCELLED: "Dibatalkan",
} as const;
const STATUS_TONE = {
  DRAFT: "neutral", PENDING_APPROVAL: "warn", UNPAID: "warn",
  PARTIAL: "info", PAID: "ok", OVERDUE: "bad", CANCELLED: "neutral",
} as const;

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("invoice.read");
  const { id } = await params;

  const [invoice, settings] = await Promise.all([
    prisma.invoice.findUnique({
      where: { id },
      include: {
        customer: { select: { id: true, customerNo: true, name: true, address: true, phone: true } },
        period: { select: { name: true } },
        items: { orderBy: { kind: "asc" } },
        reading: { select: { prevReading: true, reading: true, usage: true } },
        tariffPlan: { select: { name: true } },
        allocations: {
          include: { payment: { select: { paymentNo: true, paidAt: true, status: true, method: { select: { name: true } } } } },
        },
      },
    }),
    getSettings(),
  ]);

  if (!invoice) notFound();

  const paid = invoice.allocations.filter((a) => a.payment.status === "POSTED").reduce((s, a) => s + a.amount, 0);
  const outstanding = Math.max(0, invoice.total - paid);
  const canCancel = hasPermission(user.role, "invoice.cancel") && invoice.status !== "CANCELLED" && paid === 0;
  const canPay = hasPermission(user.role, "payment.write") && outstanding > 0 && invoice.status !== "CANCELLED";

  return (
    <>
      <PageHeader
        title={`Tagihan ${invoice.invoiceNo}`}
        description={`${invoice.customer.name} · ${invoice.period.name}`}
        action={
          <div className="flex items-center gap-3 no-print">
            <PrintButton />
            <Link href="/tagihan" className="tap text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
              ← Daftar tagihan
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Rincian tagihan">
          <div className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <p className="text-[var(--muted)]">Pelanggan</p>
              <p className="font-medium">
                <Link href={`/pelanggan/${invoice.customer.id}`} className="tap font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                  {invoice.customer.name}
                </Link>
              </p>
              <p className="text-xs text-[var(--muted)]">{invoice.customer.customerNo}</p>
            </div>
            <div>
              <p className="text-[var(--muted)]">Alamat</p>
              <p>{invoice.customer.address}</p>
            </div>
            <div>
              <p className="text-[var(--muted)]">Periode</p>
              <p>{invoice.period.name}</p>
            </div>
            <div>
              <p className="text-[var(--muted)]">Jatuh tempo</p>
              <p>{formatTanggal(invoice.dueDate)}</p>
            </div>
            <div>
              <p className="text-[var(--muted)]">Paket tarif</p>
              <p>{invoice.tariffPlan?.name ?? "—"}</p>
            </div>
            <div>
              <p className="text-[var(--muted)]">Status</p>
              <Badge tone={STATUS_TONE[invoice.status]}>{STATUS_LABEL[invoice.status]}</Badge>
            </div>
          </div>

          <Table>
            <thead>
              <tr>
                <Th>Uraian</Th>
                <Th className="text-right">Jumlah</Th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <Td className="text-sm">
                  Meter: {invoice.reading.prevReading} → {invoice.reading.reading} ({invoice.reading.usage} m3)
                </Td>
                <Td />
              </tr>
              {invoice.items.map((item) => (
                <tr key={item.id}>
                  <Td className="text-sm">{item.label}</Td>
                  <Td className="text-right text-sm">{formatRupiah(item.amount)}</Td>
                </tr>
              ))}
              <tr>
                <Td className="text-sm font-semibold">Total tagihan</Td>
                <Td className="text-right text-sm font-semibold">{formatRupiah(invoice.total)}</Td>
              </tr>
              {paid > 0 && (
                <tr>
                  <Td className="text-sm text-ok-600">Sudah dibayar</Td>
                  <Td className="text-right text-sm text-ok-600">−{formatRupiah(paid)}</Td>
                </tr>
              )}
              <tr>
                <Td className="text-sm font-semibold">Sisa</Td>
                <Td className="text-right text-sm font-semibold">{formatRupiah(outstanding)}</Td>
              </tr>
            </tbody>
          </Table>

          {invoice.cancelReason && (
            <p className="mt-3 rounded-lg border border-bad-600/30 bg-bad-100 px-3 py-2 text-xs text-bad-600">
              Dibatalkan: {invoice.cancelReason}
            </p>
          )}
        </Card>

        <div className="space-y-4">
          <Card title="Pembayaran">
            {invoice.allocations.length === 0 ? (
              <Empty title="Belum ada pembayaran" hint={canPay ? "Catat pembayaran dari halaman Pembayaran." : undefined} />
            ) : (
              <ul className="space-y-2 text-sm">
                {invoice.allocations.map((a) => (
                  <li key={a.id} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-white px-2.5 py-2 text-sm font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs">{a.payment.paymentNo}</span>
                      <span className={a.payment.status === "VOID" ? "text-xs text-bad-600 line-through" : "text-xs font-medium"}>
                        {formatRupiah(a.amount)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--muted)]">
                      {formatTanggal(a.payment.paidAt)} · {a.payment.method.name}
                      {a.payment.status === "VOID" && " · dibatalkan"}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {canPay && (
              <Link
                href={`/pembayaran?customer=${invoice.customer.id}`}
                className="tap no-print mt-3 text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline"
              >
                Catat pembayaran untuk tagihan ini →
              </Link>
            )}
          </Card>

          <Card title="Informasi penerbitan">
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--muted)]">Diterbitkan</dt>
                <dd>{formatTanggal(invoice.issuedAt)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--muted)]">Organisasi</dt>
                <dd className="text-right">{settings.orgName ?? "—"}</dd>
              </div>
            </dl>
          </Card>

          {canCancel && (
            <div className="no-print">
              <Card title="Zona berbahaya">
                <CancelInvoiceForm id={invoice.id} />
              </Card>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
