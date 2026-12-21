import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah, formatTanggalWaktu } from "@/lib/money";
import { Badge, Card, Empty, PageHeader, Table, Td, Th, inputClass } from "@/components/ui";
import { RecordPaymentForm, VoidPaymentForm } from "./forms";

export const metadata: Metadata = { title: "Pembayaran" };

export default async function PaymentPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; customer?: string }>;
}) {
  const user = await requirePagePermission("payment.read");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const pageSize = 25;

  const where = q
    ? {
        OR: [
          { paymentNo: { contains: q, mode: "insensitive" as const } },
          { customer: { name: { contains: q, mode: "insensitive" as const } } },
          { customer: { customerNo: { contains: q, mode: "insensitive" as const } } },
        ],
      }
    : {};

  const [rows, total, customers, methods, cashAccounts, monthSum] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: { paidAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        customer: { select: { customerNo: true, name: true } },
        method: { select: { name: true } },
        receivedBy: { select: { name: true } },
        _count: { select: { allocations: true } },
      },
    }),
    prisma.payment.count({ where }),
    prisma.customer.findMany({
      where: { status: "ACTIVE" },
      orderBy: { name: "asc" },
      take: 500,
      select: { id: true, name: true, customerNo: true },
    }),
    prisma.paymentMethod.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.cashAccount.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.payment.aggregate({
      where: {
        status: "POSTED",
        paidAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) },
      },
      _sum: { amount: true },
      _count: true,
    }),
  ]);

  const canWrite = hasPermission(user.role, "payment.write");
  const canVoid = hasPermission(user.role, "payment.void");
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      <PageHeader
        title="Pembayaran"
        description={`Penerimaan bulan ini: ${formatRupiah(monthSum._sum.amount ?? 0)} dari ${monthSum._count} transaksi.`}
        action={
          canWrite ? (
            <RecordPaymentForm
              customers={customers.map((c) => ({ value: c.id, label: `${c.name} · ${c.customerNo}` }))}
              methods={methods.map((m) => ({ value: m.id, label: m.name }))}
              cashAccounts={cashAccounts.map((c) => ({ value: c.id, label: c.name }))}
              defaultCustomerId={sp.customer}
            />
          ) : null
        }
      />

      <Card>
        <form className="mb-3 flex flex-wrap gap-2">
          <input
            name="q"
            defaultValue={q}
            placeholder="Cari nomor pembayaran atau pelanggan…"
            className={`${inputClass} max-w-sm flex-1`}
          />
          <button type="submit" className="inline-flex items-center justify-center gap-2 inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium whitespace-nowrap text-ink-800 shadow-[0_1px_2px_rgba(18,59,80,0.05)] transition hover:border-ink-300 hover:bg-ink-50 disabled:opacity-55">
            Cari
          </button>
        </form>

        {rows.length === 0 ? (
          <Empty
            title="Belum ada pembayaran"
            hint={methods.length === 0 ? "Tambahkan metode pembayaran di Pengaturan terlebih dahulu." : "Pembayaran yang dicatat akan tampil di sini."}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Nomor</Th>
                <Th>Pelanggan</Th>
                <Th className="text-right">Nominal</Th>
                <Th>Metode</Th>
                <Th>Waktu</Th>
                <Th>Kasir</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id} className="hover:bg-ink-50/60">
                  <Td className="font-mono text-xs">{p.paymentNo}</Td>
                  <Td>
                    <span className="block text-sm font-medium">{p.customer.name}</span>
                    <span className="text-[11px] text-[var(--muted)]">{p.customer.customerNo}</span>
                  </Td>
                  <Td className={p.status === "VOID" ? "text-right text-sm text-bad-600 line-through" : "text-right text-sm font-medium"}>
                    {formatRupiah(p.amount)}
                  </Td>
                  <Td className="text-sm">{p.method.name}</Td>
                  <Td className="text-xs">{formatTanggalWaktu(p.paidAt)}</Td>
                  <Td className="text-xs">{p.receivedBy.name}</Td>
                  <Td>
                    <Badge tone={p.status === "POSTED" ? "ok" : "bad"}>
                      {p.status === "POSTED" ? "Sah" : "Dibatalkan"}
                    </Badge>
                    <span className="mt-0.5 block text-[11px] text-[var(--muted)]">{p._count.allocations} tagihan</span>
                  </Td>
                  <Td className="space-x-3 text-right whitespace-nowrap">
                    <Link href={`/pembayaran/${p.id}`} className="text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                      Kuitansi
                    </Link>
                    {canVoid && p.status === "POSTED" && <VoidPaymentForm id={p.id} />}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}

        {totalPages > 1 && (
          <nav className="mt-4 flex items-center justify-between text-xs text-[var(--muted)]">
            <span>
              Halaman {page} dari {totalPages}
            </span>
            <div className="flex gap-2">
              {page > 1 && (
                <Link
                  href={{ pathname: "/pembayaran", query: { ...(q ? { q } : {}), page: page - 1 } }}
                  className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50"
                >
                  Sebelumnya
                </Link>
              )}
              {page < totalPages && (
                <Link
                  href={{ pathname: "/pembayaran", query: { ...(q ? { q } : {}), page: page + 1 } }}
                  className="inline-flex min-h-10 items-center rounded-lg border border-[var(--border-strong)] bg-white px-2.5 py-1.5 font-medium text-ink-700 transition hover:border-ink-300 hover:bg-ink-50"
                >
                  Berikutnya
                </Link>
              )}
            </div>
          </nav>
        )}
      </Card>
    </>
  );
}
