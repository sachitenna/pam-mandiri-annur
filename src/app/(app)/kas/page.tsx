import type { Metadata } from "next";
import Link from "next/link";
import { requirePagePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { formatRupiah, formatTanggal } from "@/lib/money";
import { Card, Empty, PageHeader, Table, Td, Th } from "@/components/ui";
import { CashAccountForm, CategoryForm, ExpenseForm } from "./forms";

export const metadata: Metadata = { title: "Kas dan Pengeluaran" };

function monthRange(offset = 0) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
  return { start, end };
}

export default async function CashPage({
  searchParams,
}: {
  searchParams: Promise<{ bulan?: string }>;
}) {
  const user = await requirePagePermission("cash.read");
  const sp = await searchParams;
  const offset = sp.bulan === "lalu" ? -1 : 0;
  const { start, end } = monthRange(offset);

  const [income, expenseSum, expenses, categories, cashAccounts, byAccount] = await Promise.all([
    prisma.payment.aggregate({
      where: { status: "POSTED", paidAt: { gte: start, lt: end } },
      _sum: { amount: true },
      _count: true,
    }),
    prisma.expense.aggregate({ where: { date: { gte: start, lt: end } }, _sum: { amount: true }, _count: true }),
    prisma.expense.findMany({
      where: { date: { gte: start, lt: end } },
      orderBy: { date: "desc" },
      take: 100,
      include: {
        category: { select: { name: true } },
        cashAccount: { select: { name: true } },
        createdBy: { select: { name: true } },
      },
    }),
    prisma.expenseCategory.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.cashAccount.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    prisma.payment.groupBy({
      by: ["cashAccountId"],
      where: { status: "POSTED", paidAt: { gte: start, lt: end } },
      _sum: { amount: true },
    }),
  ]);

  const totalIn = income._sum.amount ?? 0;
  const totalOut = expenseSum._sum.amount ?? 0;
  const net = totalIn - totalOut;
  const monthLabel = start.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  const canWrite = hasPermission(user.role, "cash.write");
  const accountName = new Map(cashAccounts.map((a) => [a.id, a.name]));

  return (
    <>
      <PageHeader
        title="Kas dan Pengeluaran"
        description={`Arus kas ${monthLabel}.`}
        action={canWrite ? <ExpenseForm categories={categories.map((c) => ({ value: c.id, label: c.name }))} cashAccounts={cashAccounts.map((c) => ({ value: c.id, label: c.name }))} /> : null}
      />

      <div className="mb-4 flex gap-2 text-xs">
        <Link
          href="/kas"
          className={offset === 0 ? "tap rounded-lg border bg-ink-900 px-3 py-1.5 text-white" : "tap rounded-lg border bg-white px-3 py-1.5 hover:bg-ink-50"}
        >
          Bulan ini
        </Link>
        <Link
          href="/kas?bulan=lalu"
          className={offset === -1 ? "tap rounded-lg border bg-ink-900 px-3 py-1.5 text-white" : "tap rounded-lg border bg-white px-3 py-1.5 hover:bg-ink-50"}
        >
          Bulan lalu
        </Link>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
          <p className="text-xs text-[var(--muted)]">Penerimaan</p>
          <p className="mt-1 text-lg font-semibold text-ok-600">{formatRupiah(totalIn)}</p>
          <p className="text-[11px] text-[var(--muted)]">{income._count} transaksi</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
          <p className="text-xs text-[var(--muted)]">Pengeluaran</p>
          <p className="mt-1 text-lg font-semibold text-bad-600">{formatRupiah(totalOut)}</p>
          <p className="text-[11px] text-[var(--muted)]">{expenseSum._count} transaksi</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-soft)]">
          <p className="text-xs text-[var(--muted)]">Arus kas bersih</p>
          <p className={`mt-1 text-lg font-semibold ${net >= 0 ? "text-ink-900" : "text-bad-600"}`}>{formatRupiah(net)}</p>
          <p className="text-[11px] text-[var(--muted)]">Penerimaan − pengeluaran</p>
        </div>
      </div>

      {byAccount.length > 0 && (
        <Card title="Penerimaan per akun kas" className="mb-4">
          <ul className="space-y-1.5 text-sm">
            {byAccount.map((row) => (
              <li key={row.cashAccountId ?? "none"} className="flex justify-between">
                <span>{row.cashAccountId ? accountName.get(row.cashAccountId) ?? "Akun tidak dikenal" : "Tanpa akun"}</span>
                <span className="font-medium">{formatRupiah(row._sum.amount ?? 0)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Pengeluaran">
        {expenses.length === 0 ? (
          <Empty title="Belum ada pengeluaran bulan ini" hint="Catat pengeluaran operasional agar laporan kas akurat." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Tanggal</Th>
                <Th>Kategori</Th>
                <Th>Keterangan</Th>
                <Th>Akun</Th>
                <Th className="text-right">Nominal</Th>
                <Th>Dicatat oleh</Th>
              </tr>
            </thead>
            <tbody>
              {expenses.map((e) => (
                <tr key={e.id}>
                  <Td className="text-xs">{formatTanggal(e.date)}</Td>
                  <Td className="text-sm">{e.category.name}</Td>
                  <Td className="text-sm">{e.description}</Td>
                  <Td className="text-xs">{e.cashAccount?.name ?? "—"}</Td>
                  <Td className="text-right text-sm font-medium">{formatRupiah(e.amount)}</Td>
                  <Td className="text-xs">{e.createdBy.name}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {canWrite && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card title="Kategori pengeluaran">
            {categories.length === 0 ? (
              <p className="mb-3 text-xs text-[var(--muted)]">Belum ada kategori.</p>
            ) : (
              <ul className="mb-3 flex flex-wrap gap-1.5">
                {categories.map((c) => (
                  <li key={c.id} className="rounded-full border border-[var(--border-strong)] bg-white px-2.5 py-1 text-xs font-medium text-ink-700">
                    {c.name}
                  </li>
                ))}
              </ul>
            )}
            <CategoryForm />
          </Card>
          <Card title="Akun kas">
            {cashAccounts.length === 0 ? (
              <p className="mb-3 text-xs text-[var(--muted)]">Belum ada akun kas.</p>
            ) : (
              <ul className="mb-3 flex flex-wrap gap-1.5">
                {cashAccounts.map((c) => (
                  <li key={c.id} className="rounded-full border border-[var(--border-strong)] bg-white px-2.5 py-1 text-xs font-medium text-ink-700">
                    {c.name}
                  </li>
                ))}
              </ul>
            )}
            <CashAccountForm />
          </Card>
        </div>
      )}
    </>
  );
}
