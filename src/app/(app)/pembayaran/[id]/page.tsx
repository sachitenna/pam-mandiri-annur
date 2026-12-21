import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatRupiah, formatTanggalWaktu } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { Badge, Card, PageHeader, Table, Td, Th } from "@/components/ui";
import { PrintButton } from "../../tagihan/[id]/print-button";

export const metadata: Metadata = { title: "Kuitansi Pembayaran" };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePagePermission("payment.read");
  const { id } = await params;

  const [payment, settings] = await Promise.all([
    prisma.payment.findUnique({
      where: { id },
      include: {
        customer: { select: { customerNo: true, name: true, address: true, phone: true } },
        method: { select: { name: true } },
        cashAccount: { select: { name: true } },
        receivedBy: { select: { name: true } },
        voidedBy: { select: { name: true } },
        allocations: {
          include: { invoice: { select: { invoiceNo: true, total: true, period: { select: { name: true } } } } },
        },
      },
    }),
    getSettings(),
  ]);

  if (!payment) notFound();

  const allocated = payment.allocations.reduce((s, a) => s + a.amount, 0);
  const unallocated = Math.max(0, payment.amount - allocated);

  return (
    <>
      <PageHeader
        title={`Kuitansi ${payment.paymentNo}`}
        description={formatTanggalWaktu(payment.paidAt)}
        action={
          <div className="flex items-center gap-3 no-print">
            <PrintButton label="Cetak kuitansi" />
            <Link href="/pembayaran" className="text-sm font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
              ← Daftar pembayaran
            </Link>
          </div>
        }
      />

      <Card className="max-w-2xl">
        <div className="mb-5 flex items-start justify-between gap-4 border-b pb-4">
          <div>
            <p className="text-sm font-semibold">{settings.orgName ?? "PAM Mandiri Annur"}</p>
            {settings.orgAddress && <p className="text-xs text-[var(--muted)]">{settings.orgAddress}</p>}
            {settings.orgPhone && <p className="text-xs text-[var(--muted)]">{settings.orgPhone}</p>}
          </div>
          <div className="text-right">
            <p className="text-xs text-[var(--muted)]">Nomor</p>
            <p className="font-mono text-sm">{payment.paymentNo}</p>
            <Badge tone={payment.status === "POSTED" ? "ok" : "bad"}>
              {payment.status === "POSTED" ? "Sah" : "Dibatalkan"}
            </Badge>
          </div>
        </div>

        <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-[var(--muted)]">Diterima dari</dt>
            <dd className="font-medium">{payment.customer.name}</dd>
            <dd className="text-xs text-[var(--muted)]">{payment.customer.customerNo}</dd>
          </div>
          <div>
            <dt className="text-[var(--muted)]">Metode</dt>
            <dd>{payment.method.name}</dd>
            {payment.cashAccount && <dd className="text-xs text-[var(--muted)]">Kas: {payment.cashAccount.name}</dd>}
          </div>
          <div>
            <dt className="text-[var(--muted)]">Petugas</dt>
            <dd>{payment.receivedBy.name}</dd>
          </div>
          <div>
            <dt className="text-[var(--muted)]">Waktu</dt>
            <dd>{formatTanggalWaktu(payment.paidAt)}</dd>
          </div>
        </dl>

        <Table>
          <thead>
            <tr>
              <Th>Tagihan</Th>
              <Th>Periode</Th>
              <Th className="text-right">Dialokasikan</Th>
            </tr>
          </thead>
          <tbody>
            {payment.allocations.map((a) => (
              <tr key={a.id}>
                <Td className="font-mono text-xs">{a.invoice.invoiceNo}</Td>
                <Td className="text-sm">{a.invoice.period.name}</Td>
                <Td className="text-right text-sm">{formatRupiah(a.amount)}</Td>
              </tr>
            ))}
            {payment.allocations.length === 0 && (
              <tr>
                <Td className="text-sm text-[var(--muted)]" />
                <Td className="text-sm text-[var(--muted)]">Tanpa alokasi tagihan</Td>
                <Td />
              </tr>
            )}
          </tbody>
        </Table>

        <dl className="mt-4 space-y-1.5 border-t pt-3 text-sm">
          <div className="flex justify-between">
            <dt>Jumlah diterima</dt>
            <dd className="font-semibold">{formatRupiah(payment.amount)}</dd>
          </div>
          <div className="flex justify-between text-xs text-[var(--muted)]">
            <dt>Teralokasi ke tagihan</dt>
            <dd>{formatRupiah(allocated)}</dd>
          </div>
          {unallocated > 0 && (
            <div className="flex justify-between text-xs text-warn-600">
              <dt>Belum teralokasi (kelebihan bayar)</dt>
              <dd>{formatRupiah(unallocated)}</dd>
            </div>
          )}
        </dl>

        {payment.notes && <p className="mt-3 text-xs text-[var(--muted)]">Catatan: {payment.notes}</p>}
        {payment.status === "VOID" && (
          <p className="mt-3 rounded-lg border border-bad-600/30 bg-bad-100 px-3 py-2 text-xs text-bad-600">
            Dibatalkan oleh {payment.voidedBy?.name ?? "—"}. Alasan: {payment.voidReason ?? "—"}
          </p>
        )}
        {settings.invoiceFooter && (
          <p className="mt-4 border-t pt-3 text-[11px] text-[var(--muted)]">{settings.invoiceFooter}</p>
        )}
      </Card>
    </>
  );
}
