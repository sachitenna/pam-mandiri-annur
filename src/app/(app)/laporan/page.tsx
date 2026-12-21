import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatRupiah } from "@/lib/money";
import { invoiceBalance, sumAllocations } from "@/lib/receivable";
import { Card, Empty, PageHeader, Table, Td, Th } from "@/components/ui";

export const metadata: Metadata = { title: "Laporan" };

export default async function ReportPage({
  searchParams,
}: {
  searchParams: Promise<{ tahun?: string }>;
}) {
  await requirePagePermission("report.read");
  const sp = await searchParams;
  const year = Number.parseInt(sp.tahun ?? String(new Date().getFullYear()), 10) || new Date().getFullYear();
  const start = new Date(year, 0, 1);
  const end = new Date(year + 1, 0, 1);

  const [payments, expenses, invoices, readings, customers, arrears, years] = await Promise.all([
    prisma.payment.findMany({
      where: { status: "POSTED", paidAt: { gte: start, lt: end } },
      select: { paidAt: true, amount: true, method: { select: { name: true } } },
    }),
    prisma.expense.findMany({
      where: { date: { gte: start, lt: end } },
      select: { date: true, amount: true, category: { select: { name: true } } },
    }),
    prisma.invoice.findMany({
      where: { issuedAt: { gte: start, lt: end }, status: { not: "CANCELLED" } },
      select: { total: true, status: true, allocations: { select: { amount: true } } },
    }),
    prisma.meterReading.aggregate({
      where: { status: "APPROVED", createdAt: { gte: start, lt: end } },
      _sum: { usage: true },
      _count: true,
    }),
    prisma.customer.count({ where: { status: "ACTIVE" } }),
    prisma.invoice.findMany({
      where: { status: { in: ["UNPAID", "PARTIAL", "OVERDUE"] } },
      select: { total: true, allocations: { select: { amount: true } }, customerId: true },
    }),
    prisma.payment.findMany({ select: { paidAt: true }, distinct: ["paidAt"], take: 2000 }),
  ]);

  const monthNames = Array.from({ length: 12 }, (_, m) =>
    new Date(year, m, 1).toLocaleDateString("id-ID", { month: "long" }),
  );

  const incomeByMonth = monthNames.map((_, m) => payments.filter((p) => p.paidAt.getMonth() === m).reduce((s, p) => s + p.amount, 0));
  const expenseByMonth = monthNames.map((_, m) => expenses.filter((e) => e.date.getMonth() === m).reduce((s, e) => s + e.amount, 0));

  const totalIncome = incomeByMonth.reduce((a, b) => a + b, 0);
  const totalExpense = expenseByMonth.reduce((a, b) => a + b, 0);
  const billed = invoices.reduce((s, i) => s + i.total, 0);
  const collected = invoices.reduce((s, i) => s + sumAllocations(i.allocations), 0);

  const arrearsTotal = arrears.reduce((s, i) => {
    return s + invoiceBalance(i.total, i.allocations);
  }, 0);
  const arrearsCustomers = new Set(arrears.map((i) => i.customerId)).size;

  const byMethod = new Map<string, number>();
  for (const p of payments) byMethod.set(p.method.name, (byMethod.get(p.method.name) ?? 0) + p.amount);

  const byCategory = new Map<string, number>();
  for (const e of expenses) byCategory.set(e.category.name, (byCategory.get(e.category.name) ?? 0) + e.amount);

  const availableYears = Array.from(
    new Set([
      ...years.map((y) => y.paidAt.getFullYear()),
      new Date().getFullYear(),
      year,
    ]),
  ).sort((a, b) => b - a);

  return (
    <>
      <PageHeader
        title="Laporan"
        description={`Rekap tahun ${year}.`}
        action={
          <div className="flex flex-wrap gap-2">
            {availableYears.slice(0, 6).map((y) => (
              <Link
                key={y}
                href={`/laporan?tahun=${y}`}
                className={
                  y === year
                    ? "inline-flex min-h-10 items-center rounded-lg border bg-ink-900 px-3 py-1.5 text-xs text-white"
                    : "inline-flex min-h-10 items-center rounded-lg border bg-white px-3 py-1.5 text-xs hover:bg-ink-50"
                }
              >
                {y}
              </Link>
            ))}
          </div>
        }
      />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
          <p className="text-xs text-[var(--muted)]">Penerimaan {year}</p>
          <p className="mt-1 text-lg font-semibold text-ok-600">{formatRupiah(totalIncome)}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
          <p className="text-xs text-[var(--muted)]">Pengeluaran {year}</p>
          <p className="mt-1 text-lg font-semibold text-bad-600">{formatRupiah(totalExpense)}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
          <p className="text-xs text-[var(--muted)]">Piutang berjalan</p>
          <p className="mt-1 text-lg font-semibold">{formatRupiah(arrearsTotal)}</p>
          <p className="text-[11px] text-[var(--muted)]">{arrearsCustomers} pelanggan</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
          <p className="text-xs text-[var(--muted)]">Pemakaian air disetujui</p>
          <p className="mt-1 text-lg font-semibold">{readings._sum.usage ?? 0} m³</p>
          <p className="text-[11px] text-[var(--muted)]">{readings._count} pencatatan</p>
        </div>
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card title="Arus kas bulanan">
          <Table>
            <thead>
              <tr>
                <Th>Bulan</Th>
                <Th className="text-right">Penerimaan</Th>
                <Th className="text-right">Pengeluaran</Th>
                <Th className="text-right">Bersih</Th>
              </tr>
            </thead>
            <tbody>
              {monthNames.map((name, m) => {
                const net = incomeByMonth[m] - expenseByMonth[m];
                return (
                  <tr key={name}>
                    <Td className="text-sm">{name}</Td>
                    <Td className="text-right text-sm">{formatRupiah(incomeByMonth[m])}</Td>
                    <Td className="text-right text-sm">{formatRupiah(expenseByMonth[m])}</Td>
                    <Td className={`text-right text-sm ${net < 0 ? "text-bad-600" : ""}`}>{formatRupiah(net)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          <a href={`/laporan/export?type=kas&year=${year}`} className="tap mt-3 text-xs font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
            Unduh CSV arus kas
          </a>
        </Card>

        <div className="space-y-4">
          <Card title="Rekap penagihan">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-[var(--muted)]">Tagihan diterbitkan</dt>
                <dd className="font-medium">{formatRupiah(billed)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--muted)]">Tertagih</dt>
                <dd className="font-medium text-ok-600">{formatRupiah(collected)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--muted)]">Rasio penagihan</dt>
                <dd className="font-medium">{billed > 0 ? `${Math.round((collected / billed) * 100)}%` : "—"}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[var(--muted)]">Pelanggan aktif</dt>
                <dd className="font-medium">{customers}</dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <a href={`/laporan/export?type=pendapatan&year=${year}`} className="tap font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                CSV penerimaan
              </a>
              <a href="/laporan/export?type=tunggakan" className="tap font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                CSV tunggakan
              </a>
              <a href={`/laporan/export?type=pemakaian&year=${year}`} className="tap font-medium text-aqua-600 underline-offset-2 transition-colors hover:text-aqua-700 hover:underline">
                CSV pemakaian
              </a>
            </div>
          </Card>

          <Card title="Penerimaan per metode">
            {byMethod.size === 0 ? (
              <Empty title="Belum ada penerimaan tahun ini" />
            ) : (
              <ul className="space-y-1.5 text-sm">
                {[...byMethod.entries()].map(([name, amount]) => (
                  <li key={name} className="flex justify-between">
                    <span>{name}</span>
                    <span className="font-medium">{formatRupiah(amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Pengeluaran per kategori">
            {byCategory.size === 0 ? (
              <Empty title="Belum ada pengeluaran tahun ini" />
            ) : (
              <ul className="space-y-1.5 text-sm">
                {[...byCategory.entries()].map(([name, amount]) => (
                  <li key={name} className="flex justify-between">
                    <span>{name}</span>
                    <span className="font-medium">{formatRupiah(amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
